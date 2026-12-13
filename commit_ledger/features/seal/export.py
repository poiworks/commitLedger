"""
features/seal/export.py – the seal's part of public.json:

  * one row per commit, in seal (leaf) order, with what's needed to recompute
    the Merkle root: salt + hash. Without hashes, each row carries its leaf
    hash instead, so the tree still checks out but commit ids stay private.
  * the root, how leaves and nodes are built, and the timestamp proof's name
  * findings for the leak check: no seal / outdated seal (errors), no timestamp (warning)
"""

import json

from commit_ledger.features.seal import merkle
from commit_ledger.features.seal.seal import seal_state
from commit_ledger.features.seal.timestamp import timestamp_state


def commit_rows(db, cfg, include_hashes):
    rows = db.finished_commits()
    rows.sort(key=merkle.sort_key)
    repo_names = sorted({r["repo"] for r in rows})
    # Real names drop the provider prefix ("github:acme/web" → "acme/web").
    alias = {name: (name.split(":", 1)[-1] if cfg.export_repo_names else "repo-%d" % (i + 1))
             for i, name in enumerate(repo_names)}
    out = []
    for r in rows:
        done = r["status"] == "done"
        item = {
            "date": r["date"],
            "source": r["repo"].split(":", 1)[0],      # "bitbucket", "github", …
            "repo": alias[r["repo"]],
            "merge": bool(r["is_merge"]),
            # Skipped merges have no stats: null, not 0, so charts can tell them apart.
            "files": r["files_changed"] if done else None,
            "added": r["lines_added"] if done else None,
            "removed": r["lines_removed"] if done else None,
            "extensions": json.loads(r["extensions"]) if r["extensions"] else None,
        }
        if include_hashes:
            item["hash"] = r["hash"]
            item["salt"] = r["salt"]
        else:
            item["leaf"] = merkle.leaf_hash(r, r["salt"]).hex() if r["salt"] else None
        out.append(item)
    return out


def public_seal(db, cfg):
    """Returns (seal_block, findings)."""
    findings = []
    seal = seal_state(db)
    stamp = timestamp_state(db, cfg)
    if not seal:
        findings.append({"level": "error", "why": "not sealed", "term": "", "where": "seal",
                         "excerpt": "Run step 4 (seal) before publishing."})
    elif not seal["current"]:
        findings.append({"level": "error", "why": "seal out of date", "term": "", "where": "seal",
                         "excerpt": "Your data changed after sealing. Run step 4 and 5 again."})
    elif not stamp or not stamp["matchesSeal"]:
        findings.append({"level": "warn", "why": "no timestamp", "term": "", "where": "seal",
                         "excerpt": "Step 5 hasn't timestamped this seal. The export will lack the Timestamped badge."})
    block = {
        "root": seal["root"] if seal else None,
        "commits": seal["count"] if seal else 0,
        "createdAt": seal["createdAt"] if seal else None,
        "leaf": merkle.LEAF_FORMAT,
        "node": merkle.NODE_FORMAT,
        "rowsInLeafOrder": True,
        "timestamp": ({"file": "root.ots", "createdAt": stamp["createdAt"], "standard": "OpenTimestamps"}
                      if stamp and stamp["matchesSeal"] else None),
    }
    return block, findings
