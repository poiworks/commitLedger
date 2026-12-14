"""
config.py – settings, in two files in the folder you run from:

  .env           global settings + one token per source (git-ignored, chmod 600)
  sources.json   the list of code hosts to collect from – no secrets

    sources.json
    [
      {"id": "bitbucket-1", "provider": "bitbucket", "label": "Client A",
       "email": "me@corp.com", "workspace": "acme", "repos": ["web-app", "api"]},
      {"id": "github-1", "provider": "github", "label": "Open source",
       "owner": "me", "repos": ["dotfiles", "someorg/tool"]}
    ]

    .env
    MY_EMAILS=me@corp.com,me@laptop.local
    TOKEN_BITBUCKET_1=…
    TOKEN_GITHUB_1=…

Both are written by the web page (step 2), or edit them by hand. Values set in
the real environment win over .env. Everything is validated up front, so a bad
setting fails in the first second with a clear message.
"""

import json
import os
import re
import stat
from datetime import datetime, timezone

from commit_ledger.core.util import parse_date

from commit_ledger.features.sources.providers import PROVIDERS, provider_class

# Global settings: key → (default, help). Order = order written to .env.
GLOBAL_FIELDS = [
    ("MY_EMAILS", "", "Every email you have committed with, on any platform (comma-separated)"),
    ("TICKET_PATTERN", r"[A-Z][A-Z0-9]{1,9}-\d+", "Default regex for ticket ids in commit messages"),
    ("SKIP_MERGE_COMMITS", "true", "Merges would count others' work as yours"),
    ("MAX_RETRIES", "6", "Retries for network errors and 5xx responses"),
    ("REQUEST_TIMEOUT_SECONDS", "30", "Give up on one HTTP request after this long"),
    ("EXPORT_REPO_NAMES", "false", "false → repos appear as repo-1, repo-2… in exports"),
    ("UI_PORT", "4321", "The local web page runs at http://127.0.0.1:<port>"),
]
GLOBAL_KEYS = {k for k, _, _ in GLOBAL_FIELDS}
DEFAULTS = {k: d for k, d, _ in GLOBAL_FIELDS}


class ConfigError(Exception):
    """A setting is missing or invalid. The message says how to fix it."""


# ─── .env reading / writing ───────────────────────────────────────────────

def read_env_file(path):
    """Parse KEY=VALUE lines. Ignores comments and blank lines; strips quotes."""
    values = {}
    if not os.path.exists(path):
        return values
    with open(path, encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            values[key.strip()] = value
    return values


def write_env_file(path, updates, remove=()):
    """
    Update keys in .env, keeping every other line (and your comments) as is.
    New keys are appended; keys in `remove` are deleted. The file is made
    readable by you only (chmod 600) because it holds tokens.
    """
    lines = []
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            lines = f.read().splitlines()

    remaining = dict(updates)
    out = []
    for raw in lines:
        key = raw.split("=", 1)[0].strip()
        is_setting = not raw.lstrip().startswith("#") and "=" in raw
        if is_setting and key in remove:
            continue
        if is_setting and key in remaining:
            out.append("%s=%s" % (key, remaining.pop(key)))
        else:
            out.append(raw)
    for key, value in remaining.items():
        out.append("%s=%s" % (key, value))

    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
    try:
        os.chmod(path, stat.S_IRUSR | stat.S_IWUSR)
    except OSError:
        pass  # e.g. Windows – not fatal


def token_env_key(source_id):
    """'github-1' → 'TOKEN_GITHUB_1' (the .env key holding that source's token)."""
    return "TOKEN_" + re.sub(r"[^A-Z0-9]", "_", source_id.upper())


# ─── helpers ──────────────────────────────────────────────────────────────

def _list(value):
    if isinstance(value, list):
        return [str(s).strip() for s in value if str(s).strip()]
    return [s.strip() for s in (value or "").split(",") if s.strip()]


def _bool(value):
    return str(value).strip().lower() in ("1", "true", "yes", "y")


def _positive_int(name, value):
    try:
        n = int(value)
    except (TypeError, ValueError):
        raise ConfigError("%s must be a whole number (got %r)" % (name, value))
    if n <= 0:
        raise ConfigError("%s must be greater than 0 (got %r)" % (name, value))
    return n


def _check_regex(name, pattern):
    try:
        re.compile(pattern)
    except re.error as e:
        raise ConfigError("%s is not a valid regular expression: %s" % (name, e))


# ─── one source ───────────────────────────────────────────────────────────

def _date(label, value):
    """'YYYY-MM-DD' (from the web form's date picker) → the same string, or None if empty."""
    value = str(value or "").strip()
    if not value:
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d").date().isoformat()
    except ValueError:
        raise ConfigError("%s must be a date like 2022-03-01 (got %r)" % (label, value))


class Source:
    """One code host to collect from: provider + its settings + its token."""

    def __init__(self, data, token, default_ticket_pattern):
        self.id = str(data.get("id") or "").strip()
        self.provider = str(data.get("provider") or "").strip()
        self.data = data
        self.token = (token or "").strip()
        self.label = (data.get("label") or "").strip() or "%s (%s)" % (provider_class(self.provider).label, self.id)
        self.repos = _list(data.get("repos"))
        cls = provider_class(self.provider)
        self.requests_per_hour = _positive_int(
            "requests per hour for %s" % self.label, data.get("requests_per_hour") or cls.default_requests_per_hour)
        self.ticket_pattern = (data.get("ticket_pattern") or "").strip() or default_ticket_pattern
        _check_regex("Ticket pattern for %s" % self.label, self.ticket_pattern)
        # When you worked there: only commits in this window are listed, stored
        # and fetched. "since" is required (see missing()); "until" defaults to today.
        self.since = _date("Worked from (%s)" % self.label, data.get("since"))
        self.until = _date("Worked until (%s)" % self.label, data.get("until"))
        if self.since and self.until and self.until < self.since:
            raise ConfigError("%s: 'Worked until' (%s) is before 'Worked from' (%s)" % (self.label, self.until, self.since))

    def day_of(self, iso):
        """A commit's date as a UTC day, 'YYYY-MM-DD'."""
        return parse_date(iso).astimezone(timezone.utc).date().isoformat()

    def in_window(self, iso):
        """Was this commit made between 'Worked from' and 'Worked until' (inclusive)?"""
        day = self.day_of(iso)
        return (not self.since or day >= self.since) and (not self.until or day <= self.until)

    def before_window(self, iso):
        return bool(self.since) and self.day_of(iso) < self.since

    def get(self, key):
        """A provider field's value, falling back to the field's default."""
        value = self.data.get(key)
        if value in (None, "", []):
            for f in provider_class(self.provider).fields:
                if f["key"] == key:
                    return f.get("default", value)
        return value

    def missing(self):
        out = list(provider_class(self.provider).missing(self))
        if not self.repos and "Repos" not in out:
            out.append("Repos")
        if not self.since:
            out.append("Worked from")
        return out

    def public(self):
        """For the web page: everything except the token."""
        out = dict(self.data)
        out.update({"id": self.id, "provider": self.provider, "label": self.data.get("label", ""),
                    "repos": self.repos, "tokenSet": bool(self.token), "missing": self.missing()})
        return out


# ─── all settings ─────────────────────────────────────────────────────────

class Config:
    """Global settings, the sources, and the path of every file the tool writes."""

    def __init__(self, root):
        self.root = os.path.abspath(root)
        self.env_path = os.path.join(self.root, ".env")
        self.sources_path = os.path.join(self.root, "sources.json")
        self.data_dir = os.path.join(self.root, "data")
        self.db_path = os.path.join(self.data_dir, "progress.db")
        self.log_dir = os.path.join(self.root, "logs")
        self.review_dir = os.path.join(self.root, "review")
        self.analysis_path = os.path.join(self.review_dir, "analysis.json")
        self.review_path = os.path.join(self.review_dir, "review.json")
        self.export_dir = os.path.join(self.root, "export")
        self.public_path = os.path.join(self.export_dir, "public.json")
        self.seal_dir = os.path.join(self.root, "seal")
        self.ots_path = os.path.join(self.seal_dir, "root.ots")
        self.reload()

    def reload(self):
        """(Re)read .env, sources.json and the environment. Called after the web form saves."""
        env_file = read_env_file(self.env_path)
        self.raw = {k: os.environ.get(k, env_file.get(k, d)) for k, d, _ in GLOBAL_FIELDS}
        r = self.raw
        self.my_emails = [e.lower() for e in _list(r["MY_EMAILS"])]
        self.ticket_pattern = r["TICKET_PATTERN"].strip() or DEFAULTS["TICKET_PATTERN"]
        _check_regex("TICKET_PATTERN", self.ticket_pattern)
        self.skip_merges = _bool(r["SKIP_MERGE_COMMITS"])
        self.max_retries = _positive_int("MAX_RETRIES", r["MAX_RETRIES"])
        self.timeout = _positive_int("REQUEST_TIMEOUT_SECONDS", r["REQUEST_TIMEOUT_SECONDS"])
        self.export_repo_names = _bool(r["EXPORT_REPO_NAMES"])
        self.ui_port = _positive_int("UI_PORT", r["UI_PORT"])

        self.sources = []
        for data in self.read_sources_file():
            key = token_env_key(str(data.get("id", "")))
            token = os.environ.get(key, env_file.get(key, ""))
            self.sources.append(Source(data, token, self.ticket_pattern))
        return self

    # ── sources.json ────────────────────────────────────────────────────

    def read_sources_file(self):
        if not os.path.exists(self.sources_path):
            return []
        with open(self.sources_path, encoding="utf-8") as f:
            try:
                data = json.load(f)
            except ValueError as e:
                raise ConfigError("sources.json is not valid JSON: %s" % e)
        if not isinstance(data, list):
            raise ConfigError("sources.json must be a list of sources")
        for s in data:
            if not isinstance(s, dict) or s.get("provider") not in PROVIDERS or not s.get("id"):
                raise ConfigError("Every source in sources.json needs an \"id\" and a known \"provider\" (%s)"
                                  % ", ".join(PROVIDERS))
        return data

    def save(self, global_values=None, sources=None, tokens=None):
        """
        Write settings from the web page.
          global_values  {"MY_EMAILS": "…", …}  (only known global keys are kept)
          sources        full list of source dicts (replaces sources.json); ids are assigned if missing
          tokens         {source_id: token}; an empty value keeps the saved token
        Tokens of removed sources are deleted from .env.
        """
        env_updates = {k: str(v).replace("\n", " ").strip() for k, v in (global_values or {}).items()
                       if k in GLOBAL_KEYS}
        removed_keys = []

        if sources is not None:
            old_ids = {str(s.get("id")) for s in self.read_sources_file()}
            cleaned, used = [], set()
            for s in sources:
                cls = provider_class(s.get("provider"))
                sid = str(s.get("id") or "").strip()
                if not sid or sid in used:
                    n = 1
                    while "%s-%d" % (cls.name, n) in used or "%s-%d" % (cls.name, n) in old_ids - {sid}:
                        n += 1
                    sid = "%s-%d" % (cls.name, n)
                used.add(sid)
                keep = {"id": sid, "provider": cls.name, "label": str(s.get("label") or "").strip()}
                for f in cls.fields:
                    v = s.get(f["key"])
                    keep[f["key"]] = _list(v) if f.get("type") == "list" else str(v or "").strip()
                for opt in ("ticket_pattern", "requests_per_hour", "since", "until"):
                    if str(s.get(opt) or "").strip():
                        keep[opt] = str(s[opt]).strip()
                # A brand-new source has no id yet; the page sends its token
                # under a temporary "tempId". Move it to the real id.
                temp = str(s.get("tempId") or "")
                if tokens and temp and tokens.get(temp):
                    tokens[sid] = tokens.pop(temp)
                cleaned.append(keep)
            removed_keys = [token_env_key(i) for i in old_ids - used]
            with open(self.sources_path, "w", encoding="utf-8") as f:
                json.dump(cleaned, f, indent=2)

        for sid, token in (tokens or {}).items():
            token = str(token or "").strip()
            if token:
                env_updates[token_env_key(sid)] = token

        if env_updates or removed_keys:
            write_env_file(self.env_path, env_updates, remove=removed_keys)
        self.reload()

    # ── checks ──────────────────────────────────────────────────────────

    def source(self, source_id):
        for s in self.sources:
            if s.id == source_id:
                return s
        return None

    def missing_for_api(self):
        """Human-readable list of what's still needed before collecting ([] = ready)."""
        if not self.sources:
            return ["at least one source (step 2)"]
        return ["%s: %s" % (s.label, ", ".join(s.missing())) for s in self.sources if s.missing()]

    def require_api(self):
        missing = self.missing_for_api()
        if missing:
            raise ConfigError("Missing settings – %s. Fill them in on the web page (step 2)." % "; ".join(missing))

    def public_settings(self):
        """Global settings for the web page (no secrets live here)."""
        return dict(self.raw)
