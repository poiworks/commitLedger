"""
db.py – the SQLite progress file (data/progress.db). This makes everything resumable.

Uses Python's built-in sqlite3, so there's nothing to install. The whole state
of a run lives in ONE file: delete it to start over, copy it to back it up.

Tables
──────
  meta          key/value pairs: your account id, the seal root, …
  repos         one row per repo ("github:acme/web-app"), which source it
                belongs to, totals, and whether listing is finished
  passes        listing progress: one row per repo per "pass". Bitbucket has
                one pass ("all"); GitHub one per author filter ("author:jane",
                "author:jane@corp.com"). next_url is where a pass resumes.
  commits       one row per commit that is YOURS. Starts 'pending'; phase 2
                fills in stats and sets 'done' / 'failed' / 'skipped'.
  commit_files  the files each of your commits touched (path + line counts)

Privacy: commit messages and file paths are stored here for the word/ticket
analysis. This file never leaves your computer; only what you approve on the
review page goes into the export. No code is ever downloaded.

Repos from different platforms never collide: their keys start with the
provider ("bitbucket:…", "github:…").

Threads: SQLite connections shouldn't be shared between threads, so each
thread (the web server, the background job) opens its own Database().
"""

import json
import os
import sqlite3
from contextlib import contextmanager

from commit_ledger.core.util import now_iso

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT
);

CREATE TABLE IF NOT EXISTS repos (
    full_name     TEXT PRIMARY KEY,           -- "<provider>:<owner>/<repo>", e.g. "github:acme/web-app"
    source_id     TEXT NOT NULL,              -- which entry of sources.json
    repo_path     TEXT NOT NULL,              -- "<owner>/<repo>", as the provider's API wants it
    listing_done  INTEGER NOT NULL DEFAULT 0, -- 1 = every pass finished
    pages_fetched INTEGER NOT NULL DEFAULT 0, -- progress display only
    commits_seen  INTEGER NOT NULL DEFAULT 0, -- everyone's commits scanned (display only)
    commits_mine  INTEGER NOT NULL DEFAULT 0, -- of those, yours (display only)
    error         TEXT,                       -- set when the repo can't be listed (403/404)
    updated_at    TEXT
);

CREATE TABLE IF NOT EXISTS passes (
    full_name     TEXT NOT NULL,              -- repo key
    pass_id       TEXT NOT NULL,              -- "all", "author:jane", …
    next_url      TEXT,                       -- page to fetch next (NULL = start / finished)
    done          INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (full_name, pass_id)
);

CREATE TABLE IF NOT EXISTS commits (
    repo          TEXT NOT NULL,              -- repo key, e.g. "bitbucket:acme/web-app"
    hash          TEXT NOT NULL,
    date          TEXT NOT NULL,              -- ISO 8601, when the commit was authored
    parent_count  INTEGER NOT NULL,
    is_merge      INTEGER NOT NULL,
    matched_by    TEXT,                       -- "account" or "email"
    message       TEXT,                       -- full commit message (local only)
    status        TEXT NOT NULL DEFAULT 'pending',  -- pending | done | failed | skipped | outside (of the working window)
    attempts      INTEGER NOT NULL DEFAULT 0,
    last_error    TEXT,
    files_changed INTEGER,
    lines_added   INTEGER,
    lines_removed INTEGER,
    extensions    TEXT,                       -- JSON: {"js": 3, "md": 1}
    fetched_at    TEXT,
    salt          TEXT,                       -- random hex, set by the seal step (step 4)
    PRIMARY KEY (repo, hash)
);

CREATE TABLE IF NOT EXISTS commit_files (
    repo          TEXT NOT NULL,
    hash          TEXT NOT NULL,
    path          TEXT NOT NULL,
    change        TEXT,                       -- added | modified | removed | renamed …
    lines_added   INTEGER,
    lines_removed INTEGER,
    PRIMARY KEY (repo, hash, path)
);

CREATE INDEX IF NOT EXISTS idx_commits_status ON commits(status);
CREATE INDEX IF NOT EXISTS idx_commits_date   ON commits(date);

-- Seals (step 4), one or more per repo. Each "batch" is a Merkle tree over
-- some of a repo's commits: the first seal takes all of them, a later seal
-- (after a refresh brought new commits) takes only the new ones, so older
-- commits keep their earlier timestamp. Added in v4.1: new tables only, so
-- older databases gain them without any change to existing data.
CREATE TABLE IF NOT EXISTS seal_batches (
    repo            TEXT NOT NULL,
    batch           INTEGER NOT NULL,              -- 1, 2, … per repo
    root            TEXT NOT NULL,                 -- hex Merkle root
    count           INTEGER NOT NULL,
    first_date      TEXT,
    last_date       TEXT,
    created_at      TEXT NOT NULL,
    ots_file        TEXT,                          -- seal/<repo>/batch-N.ots once timestamped
    ots_created_at  TEXT,
    ots_calendars   INTEGER,
    PRIMARY KEY (repo, batch)
);

CREATE TABLE IF NOT EXISTS seal_members (
    repo   TEXT NOT NULL,
    hash   TEXT NOT NULL,
    batch  INTEGER NOT NULL,
    PRIMARY KEY (repo, hash)
);
"""


class OldDatabaseError(Exception):
    pass


class Database:
    def __init__(self, path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        self.path = path
        # timeout: wait up to 10 s if another thread is writing.
        self.conn = sqlite3.connect(path, timeout=10, isolation_level=None)
        self.conn.row_factory = sqlite3.Row
        # WAL = safe if the process is killed mid-write, and lets the web page
        # read while a job writes.
        self.conn.execute("PRAGMA journal_mode = WAL")
        self.conn.execute("PRAGMA busy_timeout = 10000")
        self.conn.executescript(SCHEMA)
        # A database from the single-source version (before GitHub support) has
        # no source_id column. Its data can't be matched to sources, so say so.
        columns = [r["name"] for r in self.conn.execute("PRAGMA table_info(repos)")]
        if "source_id" not in columns:
            self.conn.close()
            raise OldDatabaseError(
                "%s was made by an older version of commit-ledger. Move or delete the data/ folder "
                "and collect again (sources are now set up in step 2)." % path)

    def close(self):
        self.conn.close()

    @contextmanager
    def transaction(self):
        """Everything inside is saved together, or not at all."""
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            yield
            self.conn.execute("COMMIT")
        except BaseException:
            self.conn.execute("ROLLBACK")
            raise

    def _one(self, sql, args=()):
        return self.conn.execute(sql, args).fetchone()

    def _all(self, sql, args=()):
        return [dict(r) for r in self.conn.execute(sql, args).fetchall()]

    # ── meta ────────────────────────────────────────────────────────────

    def get_meta(self, key):
        row = self._one("SELECT value FROM meta WHERE key = ?", (key,))
        return row["value"] if row else None

    def set_meta(self, key, value):
        self.conn.execute(
            "INSERT INTO meta (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value", (key, value))

    # ── repos (phase 1 progress) ────────────────────────────────────────

    def ensure_repo(self, full_name, source_id, repo_path):
        self.conn.execute(
            "INSERT OR IGNORE INTO repos (full_name, source_id, repo_path, updated_at) VALUES (?, ?, ?, ?)",
            (full_name, source_id, repo_path, now_iso()))

    def get_repo(self, full_name):
        row = self._one("SELECT * FROM repos WHERE full_name = ?", (full_name,))
        return dict(row) if row else None

    def all_repos(self):
        return self._all("SELECT * FROM repos ORDER BY full_name")

    def get_pass(self, full_name, pass_id):
        """Listing progress of one pass: {"next_url", "done"} (created on first use)."""
        self.conn.execute("INSERT OR IGNORE INTO passes (full_name, pass_id) VALUES (?, ?)", (full_name, pass_id))
        return dict(self._one("SELECT * FROM passes WHERE full_name = ? AND pass_id = ?", (full_name, pass_id)))

    def reset_pass(self, full_name, pass_id):
        """Start one pass again from page 1 (used when a saved link expires)."""
        self.conn.execute("UPDATE passes SET next_url = NULL, done = 0 WHERE full_name = ? AND pass_id = ?",
                          (full_name, pass_id))

    def relist(self, full_name):
        """List this repo again from page 1 (the working window got wider). Already-saved commits stay."""
        with self.transaction():
            self.conn.execute("UPDATE repos SET listing_done = 0, pages_fetched = 0, commits_seen = 0, updated_at = ? "
                              "WHERE full_name = ?", (now_iso(), full_name))
            self.conn.execute("DELETE FROM passes WHERE full_name = ?", (full_name,))

    def clear_passes(self, full_name, prefix):
        """Forget the passes whose id starts with `prefix` (a finished top-up: "new:…")."""
        self.conn.execute("DELETE FROM passes WHERE full_name = ? AND pass_id LIKE ?", (full_name, prefix + "%"))

    def del_meta(self, key):
        self.conn.execute("DELETE FROM meta WHERE key = ?", (key,))

    def set_listing_done(self, full_name, done=True):
        self.conn.execute("UPDATE repos SET listing_done = ?, updated_at = ? WHERE full_name = ?",
                          (1 if done else 0, now_iso(), full_name))

    def set_repo_error(self, full_name, message):
        """Remember why a repo couldn't be listed (shown in status); NULL clears it."""
        self.conn.execute("UPDATE repos SET error = ?, updated_at = ? WHERE full_name = ?",
                          (message, now_iso(), full_name))

    def save_page(self, full_name, pass_id, mine, seen, next_url):
        """
        Save one page of the listing atomically: your commits from it AND the
        link to the next page (for this pass). If the process dies before this commits, the
        page is simply fetched again on resume; INSERT OR IGNORE means a
        re-fetched page never creates duplicates.
        Returns how many new commits were added.
        """
        with self.transaction():
            inserted = 0
            for c in mine:
                cur = self.conn.execute(
                    "INSERT OR IGNORE INTO commits "
                    "(repo, hash, date, parent_count, is_merge, matched_by, message) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (full_name, c["hash"], c["date"], c["parent_count"],
                     1 if c["parent_count"] > 1 else 0, c["matched_by"], c.get("message")))
                inserted += cur.rowcount
            self.conn.execute("UPDATE passes SET next_url = ?, done = ? WHERE full_name = ? AND pass_id = ?",
                              (next_url, 0 if next_url else 1, full_name, pass_id))
            self.conn.execute(
                "UPDATE repos SET pages_fetched = pages_fetched + 1, commits_seen = commits_seen + ?, "
                "commits_mine = commits_mine + ?, error = NULL, updated_at = ? WHERE full_name = ?",
                (seen, inserted, now_iso(), full_name))
        return inserted

    # ── commits (phase 2 progress) ──────────────────────────────────────

    def next_pending(self, source_id):
        """Oldest pending commit of one source, with its repo_path, or None."""
        row = self._one(
            "SELECT c.*, r.repo_path FROM commits c JOIN repos r ON r.full_name = c.repo "
            "WHERE c.status = 'pending' AND r.source_id = ? ORDER BY c.date ASC LIMIT 1", (source_id,))
        return dict(row) if row else None

    def count_pending(self, source_id):
        return self._one(
            "SELECT COUNT(*) AS n FROM commits c JOIN repos r ON r.full_name = c.repo "
            "WHERE c.status = 'pending' AND r.source_id = ?", (source_id,))["n"]

    def mark_done(self, commit, stats):
        """Save a commit's totals AND its file list in one transaction."""
        with self.transaction():
            self.conn.execute("DELETE FROM commit_files WHERE repo = ? AND hash = ?",
                              (commit["repo"], commit["hash"]))
            for f in stats["files"]:
                self.conn.execute(
                    "INSERT OR REPLACE INTO commit_files "
                    "(repo, hash, path, change, lines_added, lines_removed) VALUES (?, ?, ?, ?, ?, ?)",
                    (commit["repo"], commit["hash"], f["path"], f["change"],
                     f["lines_added"], f["lines_removed"]))
            self.conn.execute(
                "UPDATE commits SET status = 'done', attempts = attempts + 1, last_error = NULL, "
                "files_changed = ?, lines_added = ?, lines_removed = ?, extensions = ?, fetched_at = ? "
                "WHERE repo = ? AND hash = ?",
                (stats["files_changed"], stats["lines_added"], stats["lines_removed"],
                 json.dumps(stats["extensions"], sort_keys=True), now_iso(),
                 commit["repo"], commit["hash"]))

    def mark_failed(self, commit, message):
        self.conn.execute(
            "UPDATE commits SET status = 'failed', attempts = attempts + 1, last_error = ?, fetched_at = ? "
            "WHERE repo = ? AND hash = ?",
            (str(message)[:500], now_iso(), commit["repo"], commit["hash"]))

    def mark_outside(self, commit):
        """Outside the source's working window: never fetched, sealed or analysed."""
        self.conn.execute("UPDATE commits SET status = 'outside', last_error = NULL WHERE repo = ? AND hash = ?",
                          (commit["repo"], commit["hash"]))

    def requeue_inside(self, source_id, in_window):
        """Commits marked 'outside' that are inside the window again (it was widened) → pending.
        in_window(date_iso) → bool is the source's own test. Returns how many came back."""
        rows = self._all(
            "SELECT c.repo, c.hash, c.date FROM commits c JOIN repos r ON r.full_name = c.repo "
            "WHERE c.status = 'outside' AND r.source_id = ?", (source_id,))
        back = [r for r in rows if in_window(r["date"])]
        with self.transaction():
            for r in back:
                self.conn.execute("UPDATE commits SET status = 'pending' WHERE repo = ? AND hash = ?", (r["repo"], r["hash"]))
        return len(back)

    def mark_skipped(self, commit, reason):
        self.conn.execute(
            "UPDATE commits SET status = 'skipped', last_error = ?, fetched_at = ? WHERE repo = ? AND hash = ?",
            (reason, now_iso(), commit["repo"], commit["hash"]))

    def reset_failed(self):
        return self.conn.execute("UPDATE commits SET status = 'pending' WHERE status = 'failed'").rowcount

    def unskip_merges(self):
        return self.conn.execute(
            "UPDATE commits SET status = 'pending' WHERE status = 'skipped' AND is_merge = 1").rowcount

    def count_by_status(self):
        out = {"pending": 0, "done": 0, "failed": 0, "skipped": 0, "outside": 0}
        for r in self.conn.execute("SELECT status, COUNT(*) AS n FROM commits GROUP BY status"):
            out[r["status"]] = r["n"]
        return out

    def counts_by_source(self):
        """{source_id: {"pending": n, "done": n, "failed": n, "skipped": n}}"""
        out = {}
        for r in self.conn.execute(
                "SELECT r.source_id AS sid, c.status AS status, COUNT(*) AS n FROM commits c "
                "JOIN repos r ON r.full_name = c.repo GROUP BY r.source_id, c.status"):
            out.setdefault(r["sid"], {"pending": 0, "done": 0, "failed": 0, "skipped": 0, "outside": 0})[r["status"]] = r["n"]
        return out

    def counts_by_repo(self):
        """{repo: {"pending": n, "done": n, "failed": n, "skipped": n, "outside": n}} – step 3's Details column."""
        out = {}
        for r in self.conn.execute("SELECT repo, status, COUNT(*) AS n FROM commits GROUP BY repo, status"):
            out.setdefault(r["repo"], {"pending": 0, "done": 0, "failed": 0, "skipped": 0, "outside": 0})[r["status"]] = r["n"]
        return out

    def recent_fetched(self, limit=6):
        """The last commits whose details were fetched (or failed), newest first. No messages."""
        return self._all(
            "SELECT repo, hash, date, status, files_changed, lines_added, lines_removed, last_error, fetched_at "
            "FROM commits WHERE fetched_at IS NOT NULL AND status IN ('done', 'failed') "
            "ORDER BY fetched_at DESC LIMIT ?", (limit,))

    def failed_sample(self, limit=10):
        return self._all(
            "SELECT repo, hash, last_error FROM commits WHERE status = 'failed' ORDER BY date LIMIT ?", (limit,))

    # ── reads for seal / export / analysis ─────────────────────────────

    def finished_commits(self):
        """Every commit with final stats (done) or deliberately skipped (merges), oldest first,
        with its source_id from the repos table."""
        return self._all(
            "SELECT c.*, r.source_id FROM commits c LEFT JOIN repos r ON r.full_name = c.repo "
            "WHERE c.status IN ('done', 'skipped') ORDER BY c.date ASC, c.hash ASC")

    def set_salts(self, salts):
        """salts: {(repo, hash): hex} – only fills rows that don't have one yet."""
        with self.transaction():
            for (repo, h), salt in salts.items():
                self.conn.execute(
                    "UPDATE commits SET salt = ? WHERE repo = ? AND hash = ? AND salt IS NULL",
                    (salt, repo, h))

    # ── seal batches (features/seal/seal.py) ───────────────────────────

    def seal_batches(self):
        """Every seal batch, oldest repo/batch first."""
        return self._all("SELECT * FROM seal_batches ORDER BY repo, batch")

    def batch_rows(self, repo, batch):
        """The commit rows of one batch (any order; callers sort by merkle.sort_key)."""
        return self._all(
            "SELECT c.*, r.source_id FROM seal_members m JOIN commits c ON c.repo = m.repo AND c.hash = m.hash "
            "LEFT JOIN repos r ON r.full_name = c.repo WHERE m.repo = ? AND m.batch = ?", (repo, batch))

    def unsealed_finished(self):
        """Finished commits that are in no seal batch yet, oldest first."""
        return self._all(
            "SELECT c.*, r.source_id FROM commits c LEFT JOIN repos r ON r.full_name = c.repo "
            "LEFT JOIN seal_members m ON m.repo = c.repo AND m.hash = c.hash "
            "WHERE c.status IN ('done', 'skipped') AND m.hash IS NULL ORDER BY c.date ASC, c.hash ASC")

    def pending_by_repo(self):
        """{repo: commits still waiting for details}."""
        return {r["repo"]: r["n"] for r in self._all(
            "SELECT repo, COUNT(*) AS n FROM commits WHERE status = 'pending' GROUP BY repo")}

    def add_batch(self, repo, root, rows, created_at):
        """Store a new batch for `repo` (rows already salted and sorted). Returns its number."""
        with self.transaction():
            # Numbers are never reused, even after a batch is dropped: an older
            # export may still name "batch 1" and its .ots file.
            last = self.conn.execute("SELECT MAX(batch) AS b FROM seal_batches WHERE repo = ?", (repo,)).fetchone()
            used = self.conn.execute("SELECT value FROM meta WHERE key = ?", ("last_batch:" + repo,)).fetchone()
            batch = max(last["b"] or 0, int(used["value"]) if used and used["value"] else 0) + 1
            self.conn.execute("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                              ("last_batch:" + repo, str(batch)))
            self.conn.execute(
                "INSERT INTO seal_batches (repo, batch, root, count, first_date, last_date, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (repo, batch, root, len(rows), rows[0]["date"], rows[-1]["date"], created_at))
            self.conn.executemany("INSERT INTO seal_members (repo, hash, batch) VALUES (?, ?, ?)",
                                  [(repo, r["hash"], batch) for r in rows])
        return batch

    def drop_batch(self, repo, batch):
        """Forget a batch whose data changed: its commits become unsealed again."""
        with self.transaction():
            self.conn.execute("DELETE FROM seal_members WHERE repo = ? AND batch = ?", (repo, batch))
            self.conn.execute("DELETE FROM seal_batches WHERE repo = ? AND batch = ?", (repo, batch))

    def set_batch_ots(self, repo, batch, path, created_at, calendars):
        self.conn.execute(
            "UPDATE seal_batches SET ots_file = ?, ots_created_at = ?, ots_calendars = ? WHERE repo = ? AND batch = ?",
            (path, created_at, calendars, repo, batch))

    def all_files(self):
        return self._all("SELECT repo, hash, path FROM commit_files")

    def commits_between(self, start, end):
        """Finished, non-merge commits dated start…end (YYYY-MM-DD, inclusive), oldest first.
        Read-only: used by the timeline drawer on the review page."""
        return self._all(
            "SELECT c.repo, c.hash, c.date, c.message, c.lines_added, c.lines_removed, r.source_id "
            "FROM commits c LEFT JOIN repos r ON r.full_name = c.repo "
            "WHERE c.status IN ('done', 'skipped') AND c.is_merge = 0 AND substr(c.date, 1, 10) BETWEEN ? AND ? "
            "ORDER BY c.date ASC, c.hash ASC", (start, end))

    def files_between(self, start, end):
        """The changed files of the commits above."""
        return self._all(
            "SELECT f.repo, f.hash, f.path, f.lines_added, f.lines_removed FROM commit_files f "
            "JOIN commits c ON c.repo = f.repo AND c.hash = f.hash "
            "WHERE c.is_merge = 0 AND substr(c.date, 1, 10) BETWEEN ? AND ? ORDER BY f.path", (start, end))
