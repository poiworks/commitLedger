"""
seal.py – step 4: seal each repo's commits with a salted Merkle tree.

Seals are PER REPO, in BATCHES:

  * The first seal of a repo takes all its finished commits → batch 1.
  * Later, after a refresh brings new commits, sealing again takes only the
    commits that aren't sealed yet → batch 2, 3… Older commits keep their batch
    and its (earlier) timestamp: that early date is what makes the proof useful.
  * A repo with commits still waiting for details is skipped until they're done,
    so a batch never changes after it's made.
  * If a sealed commit's data changes later (e.g. a skipped merge is fetched
    after all), its batch no longer matches: sealing again drops that batch and
    seals those commits afresh in a new one.

Projects (features/projects/) are groups of repos, so a project's proof is
simply the batches of its repos. Regrouping never touches a seal.

Stored in the database (tables seal_batches, seal_members; see core/db.py).
The leaf and node formats are in merkle.py and haven't changed.

Older versions made ONE seal over everything (meta seal_root, seal/root.json,
seal/root.ots). The first per-repo seal moves those files to seal/legacy/.
"""

import os
import shutil

from commit_ledger.core import log
from commit_ledger.core.util import now_iso
from commit_ledger.features.seal import merkle


class SealError(Exception):
    pass


def repo_slug(repo):
    """'github:jane/web-app' → 'github-jane-web-app' (folder name for its .ots files)."""
    return "".join(ch if ch.isalnum() or ch in "-_." else "-" for ch in repo)


def _salted(db, rows):
    """Give rows without a salt a new one (salts are kept, so a re-seal gives the same root)."""
    missing = {(r["repo"], r["hash"]): merkle.new_salt() for r in rows if not r["salt"]}
    if missing:
        db.set_salts(missing)
        for r in rows:
            r["salt"] = r["salt"] or missing[(r["repo"], r["hash"])]
    return rows


def root_of(rows):
    """Merkle root (hex) of these rows, in leaf order."""
    rows = sorted(rows, key=merkle.sort_key)
    return merkle.build_levels([merkle.leaf_hash(r, r["salt"]) for r in rows])[-1][0].hex()


def batch_current(db, b):
    """Does a stored batch still match the commits in the database?"""
    rows = db.batch_rows(b["repo"], b["batch"])
    if len(rows) != b["count"] or any(not r["salt"] for r in rows):
        return False
    return root_of(rows) == b["root"]


def _retire_legacy(db, cfg):
    """Move the old single seal's files aside, once, and say so."""
    root = db.get_meta("seal_root")
    if not root:
        return
    legacy = os.path.join(cfg.seal_dir, "legacy")
    os.makedirs(legacy, exist_ok=True)
    for name in ("root.json", "root.ots"):
        path = os.path.join(cfg.seal_dir, name)
        if os.path.exists(path):
            shutil.move(path, os.path.join(legacy, name))
    db.set_meta("legacy_seal_root", root)
    for key in ("seal_root", "seal_count", "seal_created_at", "ots_root", "ots_created_at", "ots_calendars"):
        db.set_meta(key, "")
    log.info("Your earlier single seal (root %s…) is replaced by per-repo seals. Its files are kept in %s."
             % (root[:16], legacy))


def seal(db, cfg):
    """
    Seal every repo that has unsealed finished commits (and none still waiting).
    Returns {"batches": [{"repo", "batch", "root", "count"}], "skipped": {repo: pending}}.
    """
    _retire_legacy(db, cfg)

    # Batches whose commits changed since: drop them, their commits are sealed again below.
    for b in db.seal_batches():
        if not batch_current(db, b):
            log.warn("%s batch %d no longer matches its commits; sealing them again in a new batch."
                     % (b["repo"], b["batch"]))
            db.drop_batch(b["repo"], b["batch"])

    pending = db.pending_by_repo()
    by_repo = {}
    for r in db.unsealed_finished():
        by_repo.setdefault(r["repo"], []).append(r)

    made, skipped = [], {}
    for repo in sorted(set(by_repo) | set(pending)):
        if pending.get(repo):
            skipped[repo] = pending[repo]
            log.info("  … %s: %d commit(s) still waiting for details; not sealed yet" % (repo, pending[repo]))
            continue
        rows = sorted(_salted(db, by_repo.get(repo, [])), key=merkle.sort_key)
        if not rows:
            continue
        root = root_of(rows)
        batch = db.add_batch(repo, root, rows, now_iso())
        made.append({"repo": repo, "batch": batch, "root": root, "count": len(rows)})
        log.info("  ✓ %s: batch %d, %d commits, root %s…" % (repo, batch, len(rows), root[:16]))

    if not made and not skipped:
        if not db.seal_batches():
            raise SealError("Nothing to seal yet: collect commits and their details first (step 3).")
        log.info("Everything is already sealed.")
    else:
        log.info("Sealed %d new batch(es)." % len(made))
    failed = db.count_by_status().get("failed", 0)
    if failed:
        log.warn("%d failed commit(s) are not sealed. Retry them first if you want them in." % failed)
    return {"batches": made, "skipped": skipped}


def seal_state(db):
    """
    For the status display and the steps page:
        {"repos": [{"repo", "batches": [...], "unsealed", "pending"}],
         "batches", "unsealed", "stale", "unstamped", "legacy"}
    Each batch: {"batch", "root", "count", "firstDate", "lastDate", "createdAt",
                 "current", "stamped", "stampedAt"}.
    """
    pending = db.pending_by_repo()
    unsealed = {}
    for r in db.unsealed_finished():
        unsealed[r["repo"]] = unsealed.get(r["repo"], 0) + 1
    repos = {}
    for b in db.seal_batches():
        repos.setdefault(b["repo"], []).append({
            "batch": b["batch"], "root": b["root"], "count": b["count"],
            "firstDate": b["first_date"], "lastDate": b["last_date"], "createdAt": b["created_at"],
            "current": batch_current(db, b),
            "stamped": bool(b["ots_file"]), "stampedAt": b["ots_created_at"], "calendars": b["ots_calendars"],
            "otsFile": b["ots_file"],
        })
    names = sorted(set(repos) | set(unsealed) | set(pending))
    out = [{"repo": n, "batches": repos.get(n, []), "unsealed": unsealed.get(n, 0), "pending": pending.get(n, 0)}
           for n in names]
    all_batches = [b for r in out for b in r["batches"]]
    return {
        "repos": out,
        "batches": len(all_batches),
        "unsealed": sum(unsealed.values()),
        "stale": sum(1 for b in all_batches if not b["current"]),
        "unstamped": sum(1 for b in all_batches if b["current"] and not b["stamped"]),
        "legacy": bool(db.get_meta("seal_root")),
    }
