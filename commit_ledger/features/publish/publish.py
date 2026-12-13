"""
features/publish/publish.py – step 7: build export/public.json, the ONLY file
meant for the site.

It's assembled from scratch, one part per feature, never by copying
analysis.json and deleting things – so example messages, file paths, hidden
terms and hidden tickets can't slip through by accident:

    profile, highlights   features/profile/profile.py
    phrases, words, cloud features/terms/rules.py
    timeline              features/timeline/timeline.py
    commits, seal         features/seal/export.py

Then features/publish/leak_check.py scans every string. Any error → nothing
is written.

Also here: loading and saving your review choices (review/review.json).
"""

import json
import os
import shutil
from datetime import datetime, timezone

from commit_ledger.core import log
from commit_ledger.core.util import now_iso
from commit_ledger.features.block.block import make_blocked
from commit_ledger.features.profile.profile import public_highlights, public_profile
from commit_ledger.features.publish.leak_check import leak_check
from commit_ledger.features.seal.export import commit_rows, public_seal
from commit_ledger.features.terms.rules import public_terms
from commit_ledger.features.timeline.timeline import public_periods


# ─── Review choices (review/review.json) ─────────────────────────────────

def default_review():
    return {
        "version": 2,
        "minCommits": 2,          # a phrase/word must appear in ≥ this many commits (unless featured)
        "maxCloud": 80,           # items in the public cloud (featured ones always added)
        "hiddenPhrases": [], "featuredPhrases": [],
        "hiddenWords": [], "featuredWords": [],     # words = from file names
        "blockTerms": [],         # client name, codenames… removed everywhere
        "periodSize": "quarter",  # timeline: "quarter" or "half"
        "periodNotes": {},        # {"2023-Q3": "Rebuilt invoicing…", "2023-H2": "…"} – kept for both sizes
        "includeTickets": True,   # ticket counts in the timeline + summary
        "includeHashes": True,
        "profile": {"name": "", "headline": "", "about": ""},
        "highlights": [],         # [{"title", "from", "to", "description"}]
    }


def load_review(cfg):
    review = default_review()
    if os.path.exists(cfg.review_path):
        with open(cfg.review_path, encoding="utf-8") as f:
            saved = json.load(f)
        profile = dict(review["profile"], **(saved.get("profile") or {}))
        review.update(saved)
        review["profile"] = profile
        if "maxCloud" not in saved and saved.get("maxWords"):   # review.json from v3
            review["maxCloud"] = saved["maxWords"]
    return review


def save_review(cfg, review):
    os.makedirs(cfg.review_dir, exist_ok=True)
    with open(cfg.review_path, "w", encoding="utf-8") as f:
        json.dump(review, f, indent=2)


def load_analysis(cfg):
    if not os.path.exists(cfg.analysis_path):
        raise ValueError("No analysis yet: open the review page (step 6), which analyses first.")
    with open(cfg.analysis_path, encoding="utf-8") as f:
        return json.load(f)


# ─── Build + check ───────────────────────────────────────────────────────

def build_public(db, cfg, analysis, review):
    """
    Assemble public.json in memory and run the leak check. Writes nothing.
    Returns (output_or_None, findings); each finding: {level, why, term, where, excerpt}.
    """
    r = dict(default_review(), **(review or {}))
    blocked = make_blocked(r)

    commits = commit_rows(db, cfg, r["includeHashes"])
    if not commits:
        return None, [{"level": "error", "why": "no data", "term": "", "where": "commits",
                       "excerpt": "No finished commits in the database yet."}]
    seal, findings = public_seal(db, cfg)
    terms = public_terms(analysis, r, blocked)
    if not (analysis.get("periods") or {}).get("quarter"):
        return None, [{"level": "error", "why": "old analysis", "term": "", "where": "timeline",
                       "excerpt": "Re-open the review page so the analysis is rebuilt with the timeline."}]
    period_size, periods = public_periods(analysis, r)
    with_stats = [c for c in commits if c["files"] is not None]

    output = {
        "schema": "commit-ledger-public/v4",
        "generatedAt": now_iso(),
        "profile": public_profile(r),
        "summary": {
            "commits": len(commits),
            "commitsWithStats": len(with_stats),
            "repos": len({c["repo"] for c in commits}),
            "sources": sorted({c["source"] for c in commits}),
            "filesChanged": sum(c["files"] for c in with_stats),
            "linesAdded": sum(c["added"] for c in with_stats),
            "linesRemoved": sum(c["removed"] for c in with_stats),
            "firstCommit": commits[0]["date"],
            "lastCommit": commits[-1]["date"],
            "tickets": analysis["summary"]["tickets"] if r["includeTickets"] else None,
        },
        "seal": seal,
        "highlights": public_highlights(r),
        "cloud": terms["cloud"],          # what the word cloud shows: phrases + file-name words
        "phrases": terms["phrases"],      # every public phrase (from commit messages)
        "words": terms["words"],          # every public word (from file and folder names)
        "periodSize": period_size,        # "quarter" or "half"
        "timeline": periods,              # per period: totals + your note
        "commits": commits,
    }

    patterns = sorted({cfg.ticket_pattern} | {s.ticket_pattern for s in cfg.sources})
    return output, findings + leak_check(output, r, patterns)


def export_info(cfg, output=None):
    """
    What's already in export/public.json, so the page can say "this will
    replace the file you wrote on 12 Dec". With `output` (a fresh build) it
    also says whether writing would change anything (generatedAt ignored).
        {"exists": False, "path"} or
        {"exists": True, "path", "modified", "bytes", "generatedAt", "commits", "unchanged"}
    """
    info = {"exists": os.path.exists(cfg.public_path), "path": cfg.public_path}
    if not info["exists"]:
        return info
    stat = os.stat(cfg.public_path)
    info["bytes"] = stat.st_size
    info["modified"] = datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat()
    try:
        with open(cfg.public_path, encoding="utf-8") as f:
            old = json.load(f)
    except (OSError, ValueError):
        old = {}
    info["generatedAt"] = old.get("generatedAt")
    info["commits"] = len(old.get("commits") or [])
    if output is not None:
        strip = lambda d: {k: v for k, v in d.items() if k != "generatedAt"}
        info["unchanged"] = strip(old) == json.loads(json.dumps(strip(output)))
    return info


def publish(db, cfg, review=None):
    """Build, check, and write export/public.json (+ root.ots) if there are no errors."""
    output, findings = build_public(db, cfg, load_analysis(cfg), review or load_review(cfg))
    previous = export_info(cfg)
    if output is None or any(f["level"] == "error" for f in findings):
        return {"written": False, "findings": findings, "existing": previous}

    os.makedirs(cfg.export_dir, exist_ok=True)
    with open(cfg.public_path, "w", encoding="utf-8") as f:
        json.dump(output, f, indent=2)
    if output["seal"]["timestamp"]:
        shutil.copyfile(cfg.ots_path, os.path.join(cfg.export_dir, "root.ots"))

    log.info("Wrote %s (%d cloud items: %d phrases + %d words; %d periods, %d with a note; %d commits)%s"
             % (cfg.public_path, len(output["cloud"]), len(output["phrases"]), len(output["words"]),
                len(output["timeline"]), sum(1 for p in output["timeline"] if p["note"]), len(output["commits"]), " + root.ots" if output["seal"]["timestamp"] else ""))
    return {"written": True, "findings": findings, "path": cfg.public_path,
            "replaced": previous["exists"], "existing": export_info(cfg),
            "ots": bool(output["seal"]["timestamp"])}
