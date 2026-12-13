"""
http_client.py – the ONLY place that talks to a code host's API.

One HttpClient per source (each with its own pace). Every request goes through
get_json(), which handles:

  1. Pacing     – requests are spaced out to stay under the source's
                  requests-per-hour (e.g. Bitbucket ~1000/h, GitHub ~5000/h).
  2. Timeouts   – each request is cut off after REQUEST_TIMEOUT_SECONDS.
  3. Retries    – network errors, timeouts, bad JSON and 5xx responses are
                  retried with exponential backoff + jitter, up to MAX_RETRIES.
  4. Rate limits – the PROVIDER decides which responses mean "slow down"
                  (Bitbucket: 429; GitHub: 403/429 with rate-limit headers)
                  and for how long. These waits don't use up MAX_RETRIES.
  5. Other errors (400, 401, 403, 404…) are raised as HttpError, not retried,
                  so the caller decides (skip a repo, mark a commit failed, stop).

The token only ever goes into the auth header, and the provider's secrets are
registered with the logger so they can't appear in any log line.
"""

import json
import random
import socket
import time
import urllib.error
import urllib.request

from commit_ledger import __version__
from commit_ledger.core import log
from commit_ledger.core.util import sleep

MAX_RATE_LIMIT_WAITS = 12          # ≈ a few hours of waiting in total, then stop
MAX_BACKOFF_SECONDS = 5 * 60
MAX_SINGLE_WAIT = 65 * 60          # never sleep more than ~an hour in one go


class HttpError(Exception):
    """A response we won't retry. `.status` is the HTTP status code."""

    def __init__(self, status, url, detail=""):
        super().__init__("HTTP %s for %s%s" % (status, url, (" – " + detail) if detail else ""))
        self.status = status
        self.url = url
        self.detail = detail

    def short(self):
        """'HTTP 404 – Not Found' (no URL), for status displays."""
        return "HTTP %s%s" % (self.status, (" – " + self.detail) if self.detail else "")


class RateLimitExhausted(Exception):
    """Still rate-limited after many waits – better to stop and resume later."""


class NetworkError(Exception):
    """The network kept failing after all retries."""


def _error_detail(body_bytes):
    """Pull a human message out of an error body: {"error": {"message"}} (Bitbucket) or {"message"} (GitHub)."""
    text = body_bytes.decode("utf-8", "replace")
    try:
        data = json.loads(text)
        err = data.get("error")
        if isinstance(err, dict) and err.get("message"):
            return err["message"]
        return data.get("message") or text[:200]
    except (ValueError, AttributeError):
        return text[:200]


class HttpClient:
    def __init__(self, provider, requests_per_hour, max_retries, timeout):
        self.provider = provider
        self.max_retries = max_retries
        self.timeout = timeout
        for secret in provider.secrets():
            log.add_secret(secret)

        self.interval = 3600.0 / requests_per_hour   # e.g. 900/h → one request every 4 s
        self._next_slot = 0.0                        # earliest time.monotonic() for the next request
        self.request_count = 0

    def _pace(self):
        """Wait for our turn so requests are evenly spaced."""
        now = time.monotonic()
        if self._next_slot > now:
            sleep(self._next_slot - now)
        self._next_slot = max(time.monotonic(), self._next_slot) + self.interval

    @staticmethod
    def _backoff(attempt):
        """~2 s, 4 s, 8 s … capped at 5 min, ±25 % jitter so retries don't line up."""
        return min(MAX_BACKOFF_SECONDS, 2 * 2 ** attempt) * random.uniform(0.75, 1.25)

    def get_json(self, url):
        """
        GET an absolute URL. Returns (parsed_json, response_headers).
        Raises HttpError, RateLimitExhausted, NetworkError or StopRequested.
        """
        attempt = 0           # network / 5xx failures so far
        rate_limit_waits = 0  # rate-limit waits so far

        while True:
            self._pace()
            self.request_count += 1
            headers = dict(self.provider.auth_headers())
            headers.setdefault("User-Agent", "commit-ledger/%s" % __version__)
            request = urllib.request.Request(url, headers=headers)

            try:
                with urllib.request.urlopen(request, timeout=self.timeout) as response:
                    body = response.read()
                    resp_headers = response.headers
                try:
                    return json.loads(body.decode("utf-8")), resp_headers
                except ValueError as e:
                    reason = "non-JSON response (%s)" % e   # e.g. a maintenance page: transient

            except urllib.error.HTTPError as e:
                body = e.read() if hasattr(e, "read") else b""
                resp_headers = e.headers or {}

                wait = self.provider.rate_limit_wait(e.code, resp_headers) if e.code < 500 else None
                if wait is not None:
                    if rate_limit_waits >= MAX_RATE_LIMIT_WAITS:
                        raise RateLimitExhausted("Still rate-limited after many waits. Run again later to resume.")
                    if wait <= 0:   # provider didn't say how long: 1m, 2m, 4m … 15m
                        wait = min(15 * 60, 60 * 2 ** rate_limit_waits)
                    wait = min(wait, MAX_SINGLE_WAIT)
                    rate_limit_waits += 1
                    log.warn("Rate limited by %s (%d). Waiting %ds… (stopping is safe)"
                             % (self.provider.label, e.code, wait))
                    sleep(wait)
                    continue
                if e.code >= 500:
                    reason = "server error %s" % e.code
                    if attempt >= self.max_retries:
                        raise HttpError(e.code, url, _error_detail(body))
                else:
                    raise HttpError(e.code, url, _error_detail(body))   # 400/401/403/404…: don't retry

            except (urllib.error.URLError, socket.timeout, ConnectionError, OSError) as e:
                reason = "network problem (%s)" % getattr(e, "reason", e)

            # Shared retry path: network errors, bad JSON, 5xx.
            if attempt >= self.max_retries:
                raise NetworkError("Gave up after %d attempts: %s (%s)" % (attempt + 1, reason, url))
            wait = self._backoff(attempt)
            attempt += 1
            log.warn("%s. Retry %d/%d in %ds" % (reason.capitalize(), attempt, self.max_retries, wait))
            sleep(wait)
