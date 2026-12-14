"""
features/analysis/analyze.py – step 6, part 1: one pass over your commits
that feeds each feature's collector, then writes review/analysis.json.

    for each commit (oldest first):
        merge commit?  → counts toward monthly activity only
        ticket ids     ← the source's ticket pattern
        cleaned text   ← text.scrub()   (ids, URLs, emails, hashes removed)
        phrases, words ← terms.TermCollector.add()      features/terms/
        tickets        ← tickets.TicketCollector.add()  features/tickets/
        periods        ← timeline.PeriodCollector.add() features/timeline/   (merges too)

This pass runs once over all your commits, then once per project
(features/projects/: repos grouped by you, or one project per repo), so
each project has its own phrases, words, tickets and periods.

review/analysis.json contains example commit messages and file paths so the
review page can show you context. It is LOCAL ONLY: the public export is
rebuilt from scratch in features/publish/ and never copies those examples.
"""

import json
import os
import re

from commit_ledger.core import log
from commit_ledger.core.util import now_iso
from commit_ledger.features.projects.projects import grouping_key, repo_label, resolve_projects
from commit_ledger.features.terms.terms import TermCollector
from commit_ledger.features.terms.text import scrub
from commit_ledger.features.tickets.tickets import TicketCollector
from commit_ledger.features.timeline.timeline import PeriodCollector

MIN_COMMITS_KEPT = 2   # terms in a single commit are dropped here: too likely to be one-off names
GENERIC_SHARE = 0.4    # a keyword of more than 40 % of tickets is too generic to name one


def mark_generic(found, ticket_list):
    """
    Flag phrases/words that are keywords of a big share of all tickets
    ("edge cases", "mapper"): fine in the cloud, useless as a ticket's name.
    Auto-names (tickets.py / tickets.js) skip them.
    """
    if len(ticket_list) < 10:
        return
    share = {}
    for t in ticket_list:
        for k in set(t["phrases"]) | set(t["words"]):
            share[k] = share.get(k, 0) + 1
    limit = GENERIC_SHARE * len(ticket_list)
    for item in found["phrases"] + found["words"]:
        item["generic"] = share.get(item["text"], 0) > limit


def _analyse(commits, files_by_commit, ticket_re_for):
    """
    One pass over these commits (all of them, or one project's) → the parts of
    analysis.json that describe them: summary, monthly, phrases, words,
    tickets, periods.
    """
    terms, tickets, periods = TermCollector(), TicketCollector(), PeriodCollector()
    monthly = {}
    merges = 0

    for c in commits:
        monthly[c["date"][:7]] = monthly.get(c["date"][:7], 0) + 1
        # Merge commits mostly bring in other people's work: they count as
        # commits (monthly activity), but add no phrases, words or tickets.
        paths = files_by_commit.get((c["repo"], c["hash"]), [])
        if c["is_merge"]:
            merges += 1
            periods.add(c, paths=paths)
            continue

        message = c["message"] or ""
        ticket_re = ticket_re_for(c)
        ids = {m.group(0) for m in ticket_re.finditer(message)}   # group(0): works even with (groups) in the pattern
        phrases, words, folders = terms.add(c, scrub(message, ticket_re), paths)
        tickets.add(c, ids, phrases, words, folders)
        periods.add(c, ids, phrases, words, folders, paths)

    found = terms.result(MIN_COMMITS_KEPT)
    ticket_list = tickets.result(found["folded"],
                                 known_phrases={p["text"] for p in found["phrases"]},
                                 known_words={w["text"] for w in found["words"]})
    mark_generic(found, ticket_list)
    known_words = {w["text"] for w in found["words"]}
    period_rows = periods.result(found["folded"], {p["text"] for p in found["phrases"]}, known_words)
    return {
        "coverage": {"commits": len(commits), "merges": merges,
                     "withMessage": sum(1 for c in commits if c["message"])},
        "summary": {
            "commits": len(commits),
            "firstCommit": commits[0]["date"],
            "lastCommit": commits[-1]["date"],
            "tickets": len(ticket_list),
            "linesAdded": sum(c["lines_added"] or 0 for c in commits),
            "linesRemoved": sum(c["lines_removed"] or 0 for c in commits),
        },
        "monthly": [{"month": m, "commits": n} for m, n in sorted(monthly.items())],
        "phrases": found["phrases"],
        "words": found["words"],
        "tickets": ticket_list,
        "periods": period_rows,    # {"quarter": [...], "half": [...]}
    }


def analyze(db, cfg, review=None):
    """
    Build review/analysis.json from the database: once for all your work, then
    once per project (features/projects/). Returns the analysis dict.
    `review` gives the project grouping; by default the saved review.json.
    """
    commits = db.finished_commits()
    if not commits:
        raise ValueError("No finished commits yet: run step 3 (collect) first.")
    if review is None:
        from commit_ledger.features.publish.publish import load_review   # here, to keep imports one-way
        review = load_review(cfg)

    files_by_commit = {}   # (repo, hash) → [path, …]
    for f in db.all_files():
        files_by_commit.setdefault((f["repo"], f["hash"]), []).append(f["path"])

    # Each source can have its own ticket pattern (Jira ENC-123, GitHub #123…).
    default_re = re.compile(cfg.ticket_pattern)
    source_res = {s.id: re.compile(s.ticket_pattern) for s in cfg.sources}
    ticket_re_for = lambda c: source_res.get(c.get("source_id"), default_re)

    result = {
        "schema": "commit-ledger-analysis/v4",
        "generatedAt": now_iso(),
        "localOnly": "Contains commit message excerpts and file paths. Never publish this file.",
        "ticketPatterns": sorted({cfg.ticket_pattern} | {s.ticket_pattern for s in cfg.sources}),
    }
    result.update(_analyse(commits, files_by_commit, ticket_re_for))

    # Repos and projects (local names: this file is never published).
    by_repo = {}
    for c in commits:
        by_repo.setdefault(c["repo"], []).append(c)
    repos = sorted(({"repo": r, "label": repo_label(r), "source": r.split(":", 1)[0], "commits": len(cs),
                     "first": cs[0]["date"], "last": cs[-1]["date"]} for r, cs in by_repo.items()),
                   key=lambda x: x["first"])
    projects = resolve_projects(repos, review)
    for p in projects:
        mine = [c for r in p["repos"] for c in by_repo[r]]
        mine.sort(key=lambda c: c["date"])
        p.update(_analyse(mine, files_by_commit, ticket_re_for))
    result["repos"] = repos
    result["projects"] = projects
    result["groupingKey"] = grouping_key(review)
    result["exportRepoNames"] = bool(cfg.export_repo_names)   # for default project names on the review page

    os.makedirs(cfg.review_dir, exist_ok=True)
    with open(cfg.analysis_path, "w", encoding="utf-8") as f:
        json.dump(result, f, indent=2)
    log.info("Analysed %d commits in %d repo(s), %d project(s): %d phrases, %d file-name words, %d tickets."
             % (len(commits), len(repos), len(projects), len(result["phrases"]), len(result["words"]),
                len(result["tickets"])))
    return result
