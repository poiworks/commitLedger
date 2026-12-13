"""
seal.py – step 4: build the salted Merkle tree over your finished commits and
store its root.

Writes:
  * meta: seal_root, seal_count, seal_created_at
  * seal/root.json – the root and how it was built (safe to share)

Sealing needs phase 2 to be finished (no 'pending' commits), otherwise the
root would change as soon as more stats arrive. 'failed' commits are left out
of the tree, with a warning.
"""

import json
import os

from commit_ledger.core import log
from commit_ledger.features.seal import merkle
from commit_ledger.core.util import now_iso


class SealError(Exception):
    pass


def compute(db):
    """
    Build the tree from the current DB rows. Creates salts for rows that have
    none, so the same data always gives the same root.
    Returns (root_hex, rows_sorted, levels).
    """
    rows = db.finished_commits()
    if not rows:
        raise SealError("Nothing to seal yet: collect commits and their details first (step 3).")

    missing = {(r["repo"], r["hash"]): merkle.new_salt() for r in rows if not r["salt"]}
    if missing:
        db.set_salts(missing)
        rows = db.finished_commits()

    rows.sort(key=merkle.sort_key)
    levels = merkle.build_levels([merkle.leaf_hash(r, r["salt"]) for r in rows])
    return levels[-1][0].hex(), rows, levels


def seal(db, cfg):
    counts = db.count_by_status()
    if counts["pending"]:
        raise SealError("%d commit(s) still waiting for details. Finish step 3 first." % counts["pending"])
    if counts["failed"]:
        log.warn("%d failed commit(s) will be left out of the seal. Retry them first if you want them in."
                 % counts["failed"])

    root, rows, _ = compute(db)
    created = now_iso()
    db.set_meta("seal_root", root)
    db.set_meta("seal_count", str(len(rows)))
    db.set_meta("seal_created_at", created)

    os.makedirs(cfg.seal_dir, exist_ok=True)
    with open(os.path.join(cfg.seal_dir, "root.json"), "w", encoding="utf-8") as f:
        json.dump({
            "root": root,
            "commits": len(rows),
            "createdAt": created,
            "leaf": merkle.LEAF_FORMAT,
            "node": merkle.NODE_FORMAT,
        }, f, indent=2)

    log.info("Sealed %d commits. Root: %s" % (len(rows), root))
    return {"root": root, "count": len(rows), "createdAt": created}


def seal_state(db):
    """
    For the status display: is there a seal, and does it still match the data?
    Returns {"root", "count", "createdAt", "current": bool} or None.
    """
    root = db.get_meta("seal_root")
    if not root:
        return None
    try:
        now_root, rows, _ = compute(db)
    except SealError:
        now_root, rows = None, []
    return {
        "root": root,
        "count": int(db.get_meta("seal_count") or 0),
        "createdAt": db.get_meta("seal_created_at"),
        "current": now_root == root,
    }
