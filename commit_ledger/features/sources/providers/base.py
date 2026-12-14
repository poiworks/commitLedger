"""
providers/base.py – the interface every code host (Bitbucket, GitHub, …) implements.

The rest of commit-ledger never talks to a platform directly. It asks a
Provider for:

    current_user()            who owns the token          → Identity dict
    listing_passes(repo, …)   where to start listing      → [(pass_id, first_url)]
    commits_page(url)         one page of commits         → {"commits": [Commit], "next": url | None}
    commit_stats(repo, sha)   files + lines of one commit → Stats dict

and gets back the SAME shapes from every platform (below). That's why
collect.py, details.py, the seal, the analysis and the export don't know or
care which platform a commit came from.

Adding a platform = one new file in this folder that subclasses Provider, plus
one line in providers/__init__.py.

Normalized shapes
─────────────────
Identity  {"ids": ["…", …],     every id that can appear on a commit's author
           "name": "Jane Doe",
           "login": "jane"}     (optional)

Commit    {"hash": "9f2c…",
           "date": "2023-04-02T10:22:01+00:00",   when it was authored
           "message": "ENC-123 Add invoice export",
           "author_email": "jane@corp.com",
           "author_ids": ["…"],                    account ids linked to the author, if any
           "parent_count": 1}

Stats     {"files_changed": 5, "lines_added": 120, "lines_removed": 30,
           "extensions": {"py": 3, "md": 2},
           "files": [{"path", "change", "lines_added", "lines_removed"}]}
"""

import re


class Provider:
    #: Short id used in repo keys ("github:owner/repo") and sources.json.
    name = "base"
    #: Shown in the web page.
    label = "Base"
    #: A friendly default pace, under the platform's limit.
    default_requests_per_hour = 900
    #: Settings shown in the step-2 form, besides "label" and "token".
    #: Each: {"key", "label", "help", "required", "default", "type": text|list|number|password}
    fields = []
    #: Help text for the token field (scopes etc.).
    token_help = ""

    def __init__(self, source, http=None):
        self.source = source      # a config.Source
        self.http = http          # an http_client.HttpClient (set by make_client())

    # ── settings ────────────────────────────────────────────────────────

    @classmethod
    def schema(cls):
        """Form description for the web page (GET /api/providers)."""
        return {
            "name": cls.name, "label": cls.label, "tokenHelp": cls.token_help,
            "defaultRequestsPerHour": cls.default_requests_per_hour, "fields": cls.fields,
        }

    @classmethod
    def missing(cls, source):
        """Labels of required settings that are empty ([] = ready)."""
        out = [f["label"] for f in cls.fields if f.get("required") and not source.get(f["key"])]
        if not source.token:
            out.append("API token")
        return out

    # ── HTTP details ────────────────────────────────────────────────────

    def auth_headers(self):
        """Headers that authenticate a request. Must include the token."""
        raise NotImplementedError

    def secrets(self):
        """Strings to scrub from logs (the token, and anything derived from it)."""
        return [self.source.token]

    def rate_limit_wait(self, status, headers):
        """
        Called for every 4xx response. Return seconds to wait if this response
        means "rate limited, try again later", or None if it's a real error.
        Default: only 429 counts, honouring Retry-After; 0 = use the standard backoff.
        """
        if status == 429:
            try:
                return float(headers.get("Retry-After"))
            except (TypeError, ValueError):
                return 0
        return None

    # ── repos ───────────────────────────────────────────────────────────

    def owner_field(self):
        """Name of the setting that holds the default owner (workspace / org / user)."""
        return "owner"

    def repo_path(self, repo):
        """'web-app' → 'acme/web-app' using the source's owner; 'other/web-app' stays as is."""
        repo = repo.strip().strip("/")
        if "/" in repo:
            return repo
        return "%s/%s" % (self.source.get(self.owner_field()), repo)

    def repo_key(self, repo_path):
        """Unique, readable key used in the database: 'github:acme/web-app'."""
        return "%s:%s" % (self.name, repo_path)

    # ── the four calls ──────────────────────────────────────────────────

    def current_user(self):
        raise NotImplementedError

    def listing_passes(self, repo_path, identity, emails, newer_than=None):
        """
        Where listing starts for one repo. Most platforms need ONE pass over
        every commit; platforms with an author filter can return one pass per
        identity (your login, each of your emails) and skip everyone else's
        commits. Duplicates across passes are ignored by the database.

        newer_than ('YYYY-MM-DD', optional): a top-up of a repo listed before.
        Platforms that filter by date can ask only for commits from that day
        on; the others list newest first and collect.py stops by itself.
        """
        raise NotImplementedError

    def commits_page(self, url):
        raise NotImplementedError

    def commit_stats(self, repo_path, sha):
        raise NotImplementedError


# ─── shared helpers ───────────────────────────────────────────────────────

def extension_of(path):
    """'src/app/Main.test.JS' → 'js';  'Dockerfile' or '.gitignore' → '(none)'."""
    if not path:
        return "(none)"
    name = path.rsplit("/", 1)[-1]
    dot = name.rfind(".")
    if dot <= 0:
        return "(none)"
    return name[dot + 1:].lower()


def new_stats():
    return {"files_changed": 0, "lines_added": 0, "lines_removed": 0, "extensions": {}, "files": []}


def add_file(stats, path, change, added, removed, seen):
    """Add one changed file to a Stats dict (shared by all providers)."""
    stats["files_changed"] += 1
    stats["lines_added"] += added or 0
    stats["lines_removed"] += removed or 0
    ext = extension_of(path)
    stats["extensions"][ext] = stats["extensions"].get(ext, 0) + 1
    if path and path not in seen:
        seen.add(path)
        stats["files"].append({"path": path, "change": change, "lines_added": added, "lines_removed": removed})


_EMAIL_IN_RAW = re.compile(r"<([^>]+)>")


def email_from_raw(raw):
    """'Jane Doe <jane@corp.com>' → 'jane@corp.com' (or '')."""
    m = _EMAIL_IN_RAW.search(raw or "")
    return m.group(1).strip() if m else ""


def make_author_matcher(identity, emails):
    """
    Returns commit → "account" | "email" | None: is this normalized commit
    yours, and how do we know?

      account  the platform linked the commit to an account id you own
      email    the commit's author email is one of yours (catches commits made
               from an email that was never linked to your account)
    """
    ids = {str(i) for i in (identity.get("ids") or []) if i}
    email_set = {e.lower() for e in emails}

    def match(commit):
        if ids and ids.intersection(str(i) for i in commit.get("author_ids") or []):
            return "account"
        if (commit.get("author_email") or "").lower() in email_set:
            return "email"
        return None

    return match


_LINK_NEXT = re.compile(r'<([^>]+)>\s*;\s*rel="next"')


def next_from_link_header(headers):
    """RFC 8288 Link header → the rel="next" URL, or None. Used by GitHub and GitLab."""
    m = _LINK_NEXT.search(headers.get("Link") or "")
    return m.group(1) if m else None
