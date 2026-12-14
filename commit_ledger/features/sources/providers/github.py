"""
providers/github.py – GitHub (REST API v3), github.com or GitHub Enterprise.

Endpoints (read-only):
    GET /user                                   → your login + numeric id
    GET /repos/{owner}/{repo}/commits?author=…  → commit list, `Link` header for the next page
    GET /repos/{owner}/{repo}/commits/{sha}     → stats + changed files, `Link` header for more files

Auth: `Authorization: Bearer <token>`. A fine-grained token with read access
to "Contents" (and "Metadata", added automatically) on the repos, or a classic
token with the `repo` scope for private repos. Org repos with SAML SSO need
the token authorised for that org.

Faster than Bitbucket because GitHub can filter by author: listing returns only
YOUR commits. One pass for your login, plus one per email in "Your commit
emails" (catches commits from emails never linked to your account).
Duplicates between passes are ignored.

Limits: ~5,000 requests/hour per token. When it runs out GitHub answers 403
(or 429) with X-RateLimit-Remaining: 0 and X-RateLimit-Reset (a Unix time);
"secondary" limits answer with Retry-After. Both are handled in
rate_limit_wait() below.
"""

import time
from datetime import date, timedelta
from urllib.parse import quote, urlencode

from .base import Provider, add_file, new_stats, next_from_link_header


def _q(value):
    return quote(value, safe="")


class GitHubProvider(Provider):
    name = "github"
    label = "GitHub"
    default_requests_per_hour = 4500
    token_help = "Fine-grained token with read access to Contents, or a classic token with the repo scope"
    fields = [
        {"key": "owner", "label": "Owner", "required": True, "type": "text",
         "help": "The user or organisation: the “acme” in github.com/acme/web-app"},
        {"key": "repos", "label": "Repos", "required": True, "type": "list",
         "help": "Comma-separated names; use other-owner/repo for repos owned by someone else"},
        {"key": "api_url", "label": "API URL", "required": False, "type": "text",
         "default": "https://api.github.com", "advanced": True,
         "help": "GitHub Enterprise: https://your-host/api/v3"},
    ]

    def _api(self):
        return (self.source.get("api_url") or "https://api.github.com").rstrip("/")

    def auth_headers(self):
        return {
            "Authorization": "Bearer " + self.source.token,
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        }

    def rate_limit_wait(self, status, headers):
        """403/429 can mean "rate limited" (wait) or "forbidden" (real error): the headers tell which."""
        if status not in (403, 429):
            return None
        retry_after = headers.get("Retry-After")
        if retry_after:
            try:
                return float(retry_after)
            except ValueError:
                pass
        if headers.get("X-RateLimit-Remaining") == "0":
            try:
                return max(1.0, float(headers.get("X-RateLimit-Reset")) - time.time() + 2)
            except (TypeError, ValueError):
                return 60.0
        return 0 if status == 429 else None   # a plain 403 is a real "no access"

    # ── the four calls ──────────────────────────────────────────────────

    def current_user(self):
        me, _ = self.http.get_json(self._api() + "/user")
        return {"ids": [str(me.get("id")) if me.get("id") is not None else None, me.get("login")],
                "name": me.get("name") or me.get("login"),
                "login": me.get("login")}

    def listing_passes(self, repo_path, identity, emails, newer_than=None):
        owner, repo = repo_path.split("/", 1)
        base = "%s/repos/%s/%s/commits" % (self._api(), _q(owner), _q(repo))
        authors = []
        if identity.get("login"):
            authors.append(identity["login"])
        authors += [e for e in emails if e]
        # Only your working window: GitHub filters by date itself (a day's margin
        # each side for time zones; collect.py keeps exactly the window).
        window = {}
        since = max(d for d in (self.source.since, newer_than, "") if d is not None)   # the later one
        if since:
            window["since"] = (date.fromisoformat(since) - timedelta(days=1)).isoformat() + "T00:00:00Z"
        if self.source.until:
            window["until"] = (date.fromisoformat(self.source.until) + timedelta(days=1)).isoformat() + "T23:59:59Z"
        # pass id = what we filtered on; each is listed and resumed separately.
        return [("author:%s" % a, "%s?%s" % (base, urlencode(dict({"author": a, "per_page": 100}, **window))))
                for a in dict.fromkeys(authors)]

    def commits_page(self, url):
        data, headers = self.http.get_json(url)
        commits = []
        for c in data or []:
            git = c.get("commit") or {}
            git_author = git.get("author") or {}
            account = c.get("author") or {}            # null when the email isn't linked to an account
            commits.append({
                "hash": c["sha"],
                "date": git_author.get("date") or (git.get("committer") or {}).get("date"),
                "message": git.get("message"),
                "author_email": git_author.get("email") or "",
                "author_ids": [i for i in (str(account["id"]) if account.get("id") is not None else None,
                                           account.get("login")) if i],
                "parent_count": len(c.get("parents") or []),
            })
        return {"commits": commits, "next": next_from_link_header(headers)}

    def commit_stats(self, repo_path, sha):
        owner, repo = repo_path.split("/", 1)
        url = "%s/repos/%s/%s/commits/%s?per_page=100" % (self._api(), _q(owner), _q(repo), _q(sha))
        stats, seen = new_stats(), set()
        totals = None
        while url:
            data, headers = self.http.get_json(url)
            if totals is None:
                totals = data.get("stats") or {}
            for f in data.get("files") or []:
                add_file(stats, f.get("filename"), f.get("status"), f.get("additions"), f.get("deletions"), seen)
            url = next_from_link_header(headers)
        # GitHub's own totals are exact even for huge commits whose file list is truncated.
        if totals:
            stats["lines_added"] = totals.get("additions", stats["lines_added"])
            stats["lines_removed"] = totals.get("deletions", stats["lines_removed"])
        return stats
