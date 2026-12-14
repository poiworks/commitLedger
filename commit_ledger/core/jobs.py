"""
jobs.py – runs one long task at a time (collect, details, seal, …) in a
background thread, so the web page stays responsive and you can watch the
live log, close the tab, or press Stop.

The same functions are used by the terminal commands (cli.py), which simply
call run_job() in the main thread.

Every job:
  * works through the sources in sources.json one after another
  * opens its own database connection (SQLite connections aren't shared
    between threads)
  * re-reads .env, so settings saved from the web page apply immediately
  * catches its own errors and logs them, so a failure never kills the server
"""

import threading
import time

from commit_ledger.core import log
from commit_ledger.features.collect.collect import collect
from commit_ledger.core.config import ConfigError
from commit_ledger.core.db import Database, OldDatabaseError
from commit_ledger.features.collect.details import details
from commit_ledger.core.http_client import HttpClient, HttpError, NetworkError, RateLimitExhausted
from commit_ledger.features.sources.identity import resolve_identity
from commit_ledger.features.sources.providers import provider_class
from commit_ledger.features.seal.seal import SealError, seal
from commit_ledger.features.seal.timestamp import TimestampError, timestamp_batches
from commit_ledger.core.util import StopRequested, check_stop, reset_stop

def make_provider(source, cfg):
    """A provider for one source, with its own paced HTTP client."""
    provider = provider_class(source.provider)(source)
    provider.http = HttpClient(provider, source.requests_per_hour, cfg.max_retries, cfg.timeout)
    return provider


# Job name → (label, needs the code hosts?)
JOBS = {
    "whoami": ("Test connections", True),
    "collect": ("List commits", True),
    "details": ("Fetch commit details", True),
    "run": ("Collect everything", True),
    "retry_failed": ("Retry failed commits", False),
    "seal": ("Seal (Merkle root)", False),
    "timestamp": ("Timestamp the seals", False),
}


def run_job(name, cfg):
    """
    Run one job to completion in the current thread.
    Returns (ok: bool, message: str). Never raises for expected problems.
    """
    if name not in JOBS:
        return False, "Unknown job: %s" % name
    reset_stop()
    try:
        db = Database(cfg.db_path)
    except OldDatabaseError as e:
        log.error(str(e))
        return False, str(e)
    started = time.monotonic()
    try:
        cfg.reload()
        label, needs_api = JOBS[name]
        log.info("▶ %s" % label)

        if name == "retry_failed":
            n = db.reset_failed()
            log.info("Re-queued %d failed commit(s)." % n)
            return True, "Re-queued %d" % n
        if name == "seal":
            result = seal(db, cfg)
            n = len(result["batches"])
            return True, ("%d new seal batch%s" % (n, "" if n == 1 else "es")) if n else "Nothing new to seal"
        if name == "timestamp":
            timestamp_batches(db, cfg)
            return True, "Timestamped"

        # Jobs below talk to the code hosts: one source after another. A
        # source that fails (bad token, no access) is reported and skipped,
        # so the others still run.
        cfg.require_api()
        if name in ("details", "run") and not cfg.skip_merges:
            n = db.unskip_merges()
            if n:
                log.info("Skip merge commits is off: re-queued %d merge commit(s)." % n)

        failures, requests = [], 0
        for source in cfg.sources:
            check_stop()
            provider = make_provider(source, cfg)
            try:
                identity = resolve_identity(db, provider, cfg.my_emails, refresh=(name == "whoami"))
                if name == "whoami":
                    log.info("✓ %s: connected as %s%s" % (
                        source.label, identity.get("name") or identity.get("login") or "(name hidden)",
                        (" (%s)" % identity["login"]) if identity.get("login") else ""))
                if name in ("collect", "run"):
                    collect(db, provider, identity)
                if name in ("details", "run"):
                    back = db.requeue_inside(source.id, source.in_window)
                    if back:
                        log.info("%s: %d commit(s) are inside your working window again; queued for details." % (source.label, back))
                    details(db, provider, cfg.skip_merges)
            except (ConfigError, HttpError, NetworkError) as e:
                msg = e.short() if isinstance(e, HttpError) else str(e)
                log.error("%s: %s" % (source.label, msg))
                failures.append(source.label)
            finally:
                requests += provider.http.request_count

        log.info("■ %s finished: %d API request(s) in %ds%s."
                 % (label, requests, time.monotonic() - started,
                    ("; problems with " + ", ".join(failures)) if failures else ""))
        if failures:
            return False, "Problems with " + ", ".join(failures)
        return True, "Finished"

    except StopRequested:
        log.info("■ Stopped. Progress is saved; start again to resume.")
        return False, "Stopped"
    except (ConfigError, SealError, TimestampError, RateLimitExhausted, NetworkError) as e:
        log.error(str(e))
        return False, str(e)
    except HttpError as e:
        log.error(e.short())
        return False, e.short()
    except Exception as e:  # unexpected: log it, keep the server alive
        log.error("Unexpected error: %r. Progress up to this point is saved." % e)
        return False, "Unexpected error: %s" % e
    finally:
        db.close()


class JobRunner:
    """Holds the one background job and its state for the web page."""

    def __init__(self, cfg):
        self.cfg = cfg
        self._lock = threading.Lock()
        self._thread = None
        self.state = {"running": None, "last": None}

    def start(self, name):
        with self._lock:
            if self._thread and self._thread.is_alive():
                return False, "Another job is running: %s" % JOBS[self.state["running"]][0]
            if name not in JOBS:
                return False, "Unknown job"
            self.state["running"] = name
            self._thread = threading.Thread(target=self._run, args=(name,), daemon=True)
            self._thread.start()
            return True, "Started"

    def _run(self, name):
        started = time.time()
        ok, message = run_job(name, self.cfg)
        with self._lock:
            self.state["running"] = None
            self.state["last"] = {"job": name, "label": JOBS[name][0], "ok": ok,
                                  "message": message, "seconds": int(time.time() - started)}

    def is_running(self):
        return bool(self._thread and self._thread.is_alive())

    def wait(self, timeout=None):
        if self._thread:
            self._thread.join(timeout)
