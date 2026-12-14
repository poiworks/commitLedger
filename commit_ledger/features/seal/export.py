"""
features/seal/export.py – the seal's part of a project's public.json.

A project is one or more repos; each repo has one or more seal batches
(seal.py). A project's export carries, for each of its batches:

  * the batch's rows in leaf order, each tagged with its repo (as published)
    and batch number, with what's needed to recompute that batch's root:
    salt + hash, or (without hashes) the leaf hash itself;
  * the root, its commit count and dates, and the name of its .ots proof,
    which is copied next to public.json.

Anyone can then recompute every batch's root from the rows and check each
against its OpenTimestamps proof. No other project's commits are included.

    project_seal(db, cfg, repos, include_hashes)
        → (rows, seal_block, repo_alias, ots_files, findings)
"""

import json
import os

from commit_ledger.features.seal import merkle
from commit_ledger.features.seal.seal import batch_current


def repo_aliases(repo_names, cfg):
    """
    {full repo name: published name}, within ONE project, so the numbering
    reveals nothing about other repos. Real names drop the provider prefix
    ("github:acme/web" → "acme/web"); otherwise "repo-1", "repo-2"… in name order.
    """
    return {name: (name.split(":", 1)[-1] if cfg.export_repo_names else "repo-%d" % (i + 1))
            for i, name in enumerate(sorted(set(repo_names)))}


def _row(r, alias, batch, include_hashes):
    done = r["status"] == "done"
    item = {
        "date": r["date"],
        "source": r["repo"].split(":", 1)[0],      # "bitbucket", "github", …
        "repo": alias,
        "batch": batch,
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
        item["leaf"] = merkle.leaf_hash(r, r["salt"]).hex()
    return item


def project_seal(db, cfg, repos, include_hashes):
    """
    The commit rows and seal block for one project (its full repo names).
    Rows: repo by repo (alias order), batch by batch, leaf order inside a batch.
    Findings: unsealed commits or a changed batch → error; no timestamp → warning.
    """
    repos = set(repos)
    alias = repo_aliases(repos, cfg)
    findings = []

    pending = {r: n for r, n in db.pending_by_repo().items() if r in repos}
    unsealed = {}
    for r in db.unsealed_finished():
        if r["repo"] in repos:
            unsealed[r["repo"]] = unsealed.get(r["repo"], 0) + 1
    for repo, n in sorted(unsealed.items()):
        findings.append({"level": "error", "why": "not sealed", "term": "", "where": "seal",
                         "excerpt": "%d commit(s) of %s aren't sealed yet. Run step 4 (seal) and 5 (timestamp)." % (n, alias[repo])})
    for repo, n in sorted(pending.items()):
        findings.append({"level": "warn", "why": "still collecting", "term": "", "where": "seal",
                         "excerpt": "%d commit(s) of %s are still waiting for details; they're not in this export." % (n, alias[repo])})

    rows, batches, ots_files = [], [], []
    for b in sorted((b for b in db.seal_batches() if b["repo"] in repos), key=lambda b: (alias[b["repo"]], b["batch"])):
        name = alias[b["repo"]]
        if not batch_current(db, b):
            findings.append({"level": "error", "why": "seal out of date", "term": "", "where": "seal",
                             "excerpt": "%s batch %d changed after sealing. Run step 4 and 5 again." % (name, b["batch"])})
            continue
        members = sorted(db.batch_rows(b["repo"], b["batch"]), key=merkle.sort_key)
        rows.extend(_row(r, name, b["batch"], include_hashes) for r in members)
        stamp = None
        if b["ots_file"] and os.path.exists(os.path.join(cfg.root, b["ots_file"])):
            file_name = "seals/%s-batch-%d.ots" % (name.replace("/", "-"), b["batch"])
            ots_files.append((os.path.join(cfg.root, b["ots_file"]), file_name))
            stamp = {"file": file_name, "createdAt": b["ots_created_at"], "standard": "OpenTimestamps"}
        else:
            findings.append({"level": "warn", "why": "no timestamp", "term": "", "where": "seal",
                             "excerpt": "%s batch %d has no timestamp yet (step 5): it won't get the Timestamped badge." % (name, b["batch"])})
        batches.append({"repo": name, "batch": b["batch"], "root": b["root"], "commits": b["count"],
                        "firstCommit": b["first_date"], "lastCommit": b["last_date"],
                        "createdAt": b["created_at"], "timestamp": stamp})
    if not batches and not findings:
        findings.append({"level": "error", "why": "not sealed", "term": "", "where": "seal",
                         "excerpt": "Nothing sealed in this project yet. Run step 4 (seal) first."})

    block = {
        "perRepo": True,
        "leaf": merkle.LEAF_FORMAT,
        "node": merkle.NODE_FORMAT,
        "rowsInLeafOrder": "within each (repo, batch)",
        "batches": batches,
    }
    return rows, block, alias, ots_files, findings
