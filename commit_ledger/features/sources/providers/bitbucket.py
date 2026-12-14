"""
providers/bitbucket.py – Bitbucket Cloud (REST API 2.0).

Endpoints (read-only):
    GET /user                                      → your account ids
    GET /repositories/{ws}/{repo}/commits          → commit list, `next` link in the body
    GET /repositories/{ws}/{repo}/diffstat/{sha}   → per-file line counts, `next` link in the body

Auth: HTTP Basic with your Atlassian account EMAIL + an API token with scopes
read:repository:bitbucket and read:user:bitbucket.

No author filter exists, so listing pages through every commit and keeps
yours (one pass per repo). Limit: ~1000 requests per rolling hour per user.
"""

import base64
from urllib.parse import quote

from .base import Provider, add_file, email_from_raw, new_stats

COMMIT_FIELDS = ",".join([
    "next", "values.hash", "values.date", "values.message", "values.author.raw",
    "values.author.user.uuid", "values.author.user.account_id", "values.parents.hash",
])
DIFFSTAT_FIELDS = ",".join([
    "next", "values.status", "values.lines_added", "values.lines_removed",
    "values.old.path", "values.new.path",
])


def _q(value):
    return quote(value, safe="")


class BitbucketProvider(Provider):
    name = "bitbucket"
    label = "Bitbucket Cloud"
    default_requests_per_hour = 900
    token_help = "Atlassian API token with scopes read:repository:bitbucket and read:user:bitbucket"
    fields = [
        {"key": "email", "label": "Atlassian account email", "required": True, "type": "text",
         "help": "Your login email, not your username"},
        {"key": "workspace", "label": "Workspace", "required": True, "type": "text",
         "help": "The “acme” in bitbucket.org/acme/web-app"},
        {"key": "repos", "label": "Repos", "required": True, "type": "list",
         "help": "Comma-separated slugs; use other-workspace/repo for another workspace"},
        {"key": "api_url", "label": "API URL", "required": False, "type": "text",
         "default": "https://api.bitbucket.org/2.0", "advanced": True},
    ]

    def owner_field(self):
        return "workspace"

    def _api(self):
        return (self.source.get("api_url") or "https://api.bitbucket.org/2.0").rstrip("/")

    def _basic(self):
        creds = "%s:%s" % (self.source.get("email"), self.source.token)
        return base64.b64encode(creds.encode("utf-8")).decode("ascii")

    def auth_headers(self):
        return {"Authorization": "Basic " + self._basic(), "Accept": "application/json"}

    def secrets(self):
        return [self.source.token, self._basic()]

    @classmethod
    def missing(cls, source):
        out = super().missing(source)
        email = source.get("email") or ""
        if email and "@" not in email:
            out.append("Atlassian account email (must be an email, not a username)")
        return out

    # ── the four calls ──────────────────────────────────────────────────

    def current_user(self):
        me, _ = self.http.get_json(self._api() + "/user")
        return {"ids": [me.get("uuid"), me.get("account_id")],
                "name": me.get("display_name") or me.get("nickname"),
                "login": me.get("nickname")}

    def listing_passes(self, repo_path, identity, emails, newer_than=None):
        # No date filter on Bitbucket: newest first, collect.py stops at newer_than.
        ws, repo = repo_path.split("/", 1)
        url = "%s/repositories/%s/%s/commits?pagelen=100&fields=%s" % (
            self._api(), _q(ws), _q(repo), _q(COMMIT_FIELDS))
        return [("all", url)]

    def commits_page(self, url):
        data, _ = self.http.get_json(url)
        commits = []
        for c in data.get("values") or []:
            author = c.get("author") or {}
            user = author.get("user") or {}
            commits.append({
                "hash": c["hash"],
                "date": c["date"],
                "message": c.get("message") if isinstance(c.get("message"), str) else None,
                "author_email": email_from_raw(author.get("raw")),
                "author_ids": [i for i in (user.get("uuid"), user.get("account_id")) if i],
                "parent_count": len(c.get("parents") or []),
            })
        return {"commits": commits, "next": data.get("next")}

    def commit_stats(self, repo_path, sha):
        ws, repo = repo_path.split("/", 1)
        url = "%s/repositories/%s/%s/diffstat/%s?fields=%s" % (
            self._api(), _q(ws), _q(repo), _q(sha), _q(DIFFSTAT_FIELDS))
        stats, seen = new_stats(), set()
        while url:
            data, _ = self.http.get_json(url)
            for e in data.get("values") or []:
                path = (e.get("new") or {}).get("path") or (e.get("old") or {}).get("path")
                add_file(stats, path, e.get("status"), e.get("lines_added"), e.get("lines_removed"), seen)
            url = data.get("next")
        return stats
