"""
status.py – one summary of where everything stands, used by both the
terminal (`status` command) and the web page (the step cards).

Reads only the local database and files – no API calls – so it's safe to call
while a job is running.
"""

import os

from commit_ledger.features.sources.providers import provider_class
from commit_ledger.features.seal.seal import seal_state
from commit_ledger.features.seal.timestamp import timestamp_state
from commit_ledger.core.util import format_duration


def summary(db, cfg):
    """Everything the UI needs to draw steps 1–7. Returns a plain dict (JSON-ready)."""
    counts = db.count_by_status()
    total = sum(counts.values())
    repos = {r["full_name"]: r for r in db.all_repos()}
    per_source_counts = db.counts_by_source()

    # Every repo configured in step 2, grouped by source, with its progress.
    sources, configured = [], []
    for source in cfg.sources:
        provider = provider_class(source.provider)(source)
        rows = []
        for repo in source.repos:
            key = provider.repo_key(provider.repo_path(repo))
            configured.append(key)
            rows.append(dict(repos.get(key) or {"full_name": key, "listing_done": 0, "pages_fetched": 0,
                                                "commits_seen": 0, "commits_mine": 0, "error": None},
                             started=key in repos))
        c = per_source_counts.get(source.id, {"pending": 0, "done": 0, "failed": 0, "skipped": 0})
        sources.append({"id": source.id, "label": source.label, "provider": source.provider,
                        "providerLabel": provider.label, "missing": source.missing(), "repos": rows,
                        "counts": c, "etaSeconds": c["pending"] * 3600.0 / source.requests_per_hour})

    # A repo counts as finished when fully listed, or when it failed with an
    # error (shown to you) – otherwise one bad name would block step 3 forever.
    listing_done = bool(configured) and all(
        key in repos and (repos[key]["listing_done"] or repos[key]["error"]) for key in configured)
    eta = sum(s["etaSeconds"] for s in sources)
    seal = seal_state(db)
    stamp = timestamp_state(db, cfg)
    missing = cfg.missing_for_api()

    steps = {
        "install": "done",
        "connect": "todo" if missing else ("done" if repos or any(db.get_meta("identity:%s" % s.id) for s in cfg.sources) else "ready"),
        "collect": ("done" if listing_done and total and counts["pending"] == 0
                    else "partial" if total or repos else "todo"),
        "seal": ("done" if seal and seal["current"] else "stale" if seal else "todo"),
        "timestamp": ("done" if stamp and stamp["matchesSeal"] else "stale" if stamp else "todo"),
        "review": "done" if os.path.exists(cfg.review_path) else "todo",
        "export": "done" if os.path.exists(cfg.public_path) else "todo",
    }

    return {
        "steps": steps,
        "missingSettings": missing,
        "sources": sources,
        "listingDone": listing_done,
        "counts": counts,
        "total": total,
        "etaSeconds": eta,
        "failedSample": db.failed_sample(5),
        "seal": seal,
        "timestamp": stamp,
        "paths": {
            "db": cfg.db_path, "logs": cfg.log_dir, "ots": cfg.ots_path,
            "public": cfg.public_path,
        },
    }


def print_summary(db, cfg):
    s = summary(db, cfg)
    c = s["counts"]
    print("\nDatabase: %s" % cfg.db_path)
    if s["missingSettings"]:
        print("Missing settings: %s" % "; ".join(s["missingSettings"]))

    print("\nStep 3a – listing commits")
    if not s["sources"]:
        print("  (no sources yet – add one in step 2 or sources.json)")
    for src in s["sources"]:
        sc = src["counts"]
        print("  %s (%s): %d done, %d pending, %d skipped, %d failed"
              % (src["label"], src["providerLabel"], sc["done"], sc["pending"], sc["skipped"], sc["failed"]))
        for r in src["repos"]:
            state = ("done       " if r["listing_done"] else "ERROR      " if r["error"]
                     else "in progress" if r["started"] else "not started")
            print("    %s  %s – %d pages, %d yours / %d scanned%s"
                  % (state, r["full_name"], r["pages_fetched"], r["commits_mine"], r["commits_seen"],
                     ("  (%s)" % r["error"]) if r["error"] else ""))

    print("\nStep 3b – commit details")
    print("  %d of your commits: %d done, %d pending, %d skipped (merges), %d failed"
          % (s["total"], c["done"], c["pending"], c["skipped"], c["failed"]))
    if c["pending"]:
        print("  ≈ %s left" % format_duration(s["etaSeconds"]))
    for f in s["failedSample"]:
        print("  failed: %s %s  %s" % (f["repo"], f["hash"][:10], f["last_error"]))

    seal, stamp = s["seal"], s["timestamp"]
    print("\nStep 4 – seal:      %s" % (
        "not yet" if not seal else "%s (%d commits)%s" % (seal["root"][:16] + "…", seal["count"],
                                                         "" if seal["current"] else "  ⚠ data changed, re-seal")))
    print("Step 5 – timestamp: %s" % (
        "not yet" if not stamp else "%s%s" % (stamp["createdAt"], "" if stamp["matchesSeal"] else "  ⚠ for an older seal")))
    print("")
