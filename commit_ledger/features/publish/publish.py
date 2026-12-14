"""
features/publish/publish.py – step 7: build one project's public.json, the
ONLY kind of file meant for the site or an employer.

One export per project, in export/<project>/: public.json + seals/*.ots.
Nothing from other projects goes in, so a file can be handed to one client.

It's assembled from scratch, one part per feature, never by copying
analysis.json and deleting things, so example messages, file paths and hidden
terms can't slip through by accident:

    profile, highlights   features/profile/profile.py
    cloud                 features/terms/rules.py
    timeline              features/timeline/timeline.py
    commits, seal         features/seal/export.py      (per-repo seal batches)

Every choice is PER PROJECT (review.json "projectSettings"; see
project_settings()). Then features/publish/leak_check.py scans every string.
Any error → nothing is written.

Also here: loading and saving your review choices (review/review.json).
"""

import copy
import json
import os
import re
import shutil
from datetime import datetime, timezone

from commit_ledger.core import log
from commit_ledger.core.util import now_iso
from commit_ledger.features.block.block import make_blocked
from commit_ledger.features.profile.profile import public_highlights, public_profile
from commit_ledger.features.projects.projects import display_name, grouping_key
from commit_ledger.features.publish.leak_check import leak_check
from commit_ledger.features.seal.export import project_seal
from commit_ledger.features.terms.rules import public_terms
from commit_ledger.features.timeline.timeline import public_periods


# ─── Review choices (review/review.json) ─────────────────────────────────

# Every one of these is set per project (review.json "projectSettings").
PROJECT_KEYS = ("minCommits", "maxCloud", "hiddenPhrases", "featuredPhrases", "hiddenWords", "featuredWords",
                "blockTerms", "periodSize", "periodNotes", "includeTickets", "includeHashes", "profile", "highlights")


def default_review():
    return {
        "version": 3,
        # Project grouping (features/projects/): [{"id", "name", "description", "repos": [...], "hidden"}]
        "projects": [],
        # {project id: {…PROJECT_KEYS…}} – everything below, per project
        "projectSettings": {},
        # The values a project starts with before you change anything (older
        # review.json files kept these at the top level for all work):
        "minCommits": 2,          # a phrase/word must appear in ≥ this many commits (unless featured)
        "maxCloud": 80,           # items in the public cloud (featured ones always added)
        "hiddenPhrases": [], "featuredPhrases": [],
        "hiddenWords": [], "featuredWords": [],     # words = from file names
        "blockTerms": [],         # client name, codenames… removed everywhere in that project's export
        "periodSize": "quarter",  # timeline: "quarter" or "half"
        "periodNotes": {},        # {"2023-Q3": "…"}
        "includeTickets": True,   # ticket counts in the timeline + summary
        "includeHashes": True,
        "profile": {"name": "", "headline": "", "about": ""},
        "highlights": [],         # [{"title", "from", "to", "description"}]
    }


def project_settings(review, project_id):
    """
    One project's choices: what you set for it, on top of the starting values
    (the top-level keys above). A project you never touched starts from those,
    except for two things that are always the project's own from the start:
    notes (older versions kept them in "projectNotes", picked up here) and
    ★ featured terms. Hidden terms and block terms are copied because they
    protect you; a ★ forces a term out, so it's never carried to another client.
    """
    base = {k: copy.deepcopy(review.get(k, default_review()[k])) for k in PROJECT_KEYS}
    base["periodNotes"] = copy.deepcopy((review.get("projectNotes") or {}).get(project_id) or {})
    base["featuredPhrases"], base["featuredWords"] = [], []
    saved = (review.get("projectSettings") or {}).get(project_id) or {}
    for k in PROJECT_KEYS:
        if k in saved:
            base[k] = copy.deepcopy(saved[k])
    base["profile"] = dict(default_review()["profile"], **(base.get("profile") or {}))
    return base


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
        _unshare_featured(review)
    return review


def _unshare_featured(review):
    """
    One-time cleanup. Before ★ was per project, opening a project copied the
    old shared ★ list into it, so every project showed the same stars. Remove
    those copied stars from every project and empty the shared list, so each
    project keeps only the stars set in it. Runs on every load until the
    review page next saves; after that the shared lists are empty and it does nothing.
    """
    for key in ("featuredPhrases", "featuredWords"):
        shared = set(review.get(key) or [])
        if not shared:
            continue
        for settings in (review.get("projectSettings") or {}).values():
            if isinstance(settings.get(key), list):
                settings[key] = [t for t in settings[key] if t not in shared]
        review[key] = []


def save_review(cfg, review):
    os.makedirs(cfg.review_dir, exist_ok=True)
    with open(cfg.review_path, "w", encoding="utf-8") as f:
        json.dump(review, f, indent=2)


def load_analysis(cfg):
    if not os.path.exists(cfg.analysis_path):
        raise ValueError("No analysis yet: open the review page (step 6), which analyses first.")
    with open(cfg.analysis_path, encoding="utf-8") as f:
        return json.load(f)


# ─── Which project, and where its export goes ────────────────────────────

def _project(analysis, review, project_id):
    """(analysis entry, public name, index among published projects) for a project id."""
    hidden = {p.get("id") for p in review.get("projects") or [] if p.get("hidden")}
    names = {p.get("id"): p for p in review.get("projects") or []}
    shown = 0
    for p in analysis.get("projects") or []:
        mine = dict(p, name=str((names.get(p["id"]) or {}).get("name") or "").strip(),
                    description=str((names.get(p["id"]) or {}).get("description") or "").strip(),
                    hidden=p["id"] in hidden)
        if p["id"] == project_id:
            return mine, display_name(mine, shown, False), shown
        if not mine["hidden"]:
            shown += 1
    return None, None, None


def _slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:60] or "project"


def export_dir_for(cfg, analysis, review, project_id):
    """export/<project-name>/ – the folder name comes from the public name (unique among your projects)."""
    p, name, _ = _project(analysis, review, project_id)
    if not p:
        return None
    slug = _slug(display_name(p, 0, cfg.export_repo_names) if p["name"] else name)
    others = [x for x in analysis.get("projects") or [] if x["id"] != project_id]
    taken = {_slug(_project(analysis, review, x["id"])[1]) for x in others}
    return os.path.join(cfg.export_dir, slug if slug not in taken else "%s-%s" % (slug, _slug(project_id)[-6:]))


# ─── Build + check ───────────────────────────────────────────────────────

def _build(db, cfg, analysis, review, project_id):
    """Returns (output_or_None, findings, ots_files)."""
    r = dict(default_review(), **(review or {}))
    fail = lambda why, where, text: (None, [{"level": "error", "why": why, "term": "", "where": where, "excerpt": text}], [])
    if not analysis.get("projects"):
        return fail("old analysis", "projects", "Re-open the review page so the analysis is rebuilt with projects.")
    if analysis.get("groupingKey") != grouping_key(r):
        return fail("projects changed", "projects", "Your projects changed since the analysis. Re-open the review page first.")
    p, name, index = _project(analysis, r, project_id)
    if not p:
        return fail("no project", "projects", "Pick a project to export.")
    if p["hidden"]:
        return fail("left out", "projects", "This project is set to “Leave out of the export”.")

    s = project_settings(r, project_id)
    blocked = make_blocked(s)
    rows, seal, _, ots_files, findings = project_seal(db, cfg, p["repos"], s["includeHashes"])
    if not rows:
        return None, findings or [{"level": "error", "why": "no data", "term": "", "where": "commits",
                                   "excerpt": "This project has no sealed commits yet."}], []
    terms = public_terms(p, s, blocked)
    period_size, periods = public_periods(p, s)
    with_stats = [c for c in rows if c["files"] is not None]
    dates = sorted(c["date"] for c in rows)

    output = {
        "schema": "commit-ledger-public/v6",
        "generatedAt": now_iso(),
        "project": {"name": display_name(p, index, cfg.export_repo_names), "description": p["description"]},
        "profile": public_profile(s),
        "summary": {
            "commits": len(rows),
            "commitsWithStats": len(with_stats),
            "repos": len({c["repo"] for c in rows}),
            "sources": sorted({c["source"] for c in rows}),
            "filesChanged": sum(c["files"] for c in with_stats),
            "linesAdded": sum(c["added"] for c in with_stats),
            "linesRemoved": sum(c["removed"] for c in with_stats),
            "firstCommit": dates[0],
            "lastCommit": dates[-1],
            "tickets": p["summary"]["tickets"] if s["includeTickets"] else None,
        },
        "seal": seal,                     # per-repo seal batches; rows below are grouped by (repo, batch)
        "highlights": public_highlights(s),
        "cloud": terms["cloud"],          # phrases + file-name words, this project's commits only
        "periodSize": period_size,        # "quarter" or "half"
        "timeline": periods,              # per period: totals + your note
        "commits": rows,
    }
    patterns = sorted({cfg.ticket_pattern} | {src.ticket_pattern for src in cfg.sources})
    return output, findings + leak_check(output, s, patterns), ots_files


def build_public(db, cfg, analysis, review, project_id):
    """
    Assemble one project's public.json in memory and run the leak check. Writes nothing.
    Returns (output_or_None, findings); each finding: {level, why, term, where, excerpt}.
    """
    output, findings, _ = _build(db, cfg, analysis, review, project_id)
    return output, findings


def export_info(cfg, folder, output=None):
    """
    What's already in <folder>/public.json, so the page can say "this will
    replace the file you wrote on 12 Dec". With `output` (a fresh build) it
    also says whether writing would change anything (generatedAt ignored).
    """
    path = os.path.join(folder, "public.json") if folder else None
    info = {"exists": bool(path) and os.path.exists(path), "path": path}
    if not info["exists"]:
        return info
    stat = os.stat(path)
    info["bytes"] = stat.st_size
    info["modified"] = datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat()
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (OSError, ValueError):
        old = {}
    info["generatedAt"] = old.get("generatedAt")
    info["commits"] = len(old.get("commits") or [])
    if output is not None:
        strip = lambda d: {k: v for k, v in d.items() if k != "generatedAt"}
        info["unchanged"] = strip(old) == json.loads(json.dumps(strip(output)))
    return info


def export_statuses(db, cfg):
    """
    For the project tabs on the review page: each project's export, compared
    with what it would be now (built in memory from the saved review.json,
    like Check & preview; about 0.1 s a project). Nothing is written.

      {projectId: {"status": "none" | "current" | "changed" | "left-out",
                   "modified": ISO time of the file, "folder": "export/<name>"}}
    """
    analysis = load_analysis(cfg)
    review = load_review(cfg)
    out = {}
    for p in analysis.get("projects") or []:
        pid = p["id"]
        folder = export_dir_for(cfg, analysis, review, pid)
        entry = {"folder": os.path.relpath(folder, cfg.root) if folder else None}
        hidden = any(e.get("id") == pid and e.get("hidden") for e in review.get("projects") or [])
        info = export_info(cfg, folder)
        if hidden:
            entry["status"] = "left-out"
        elif not info["exists"]:
            entry["status"] = "none"
        else:
            output, _, _ = _build(db, cfg, analysis, review, pid)
            entry["modified"] = info["modified"]
            entry["status"] = "current" if output and export_info(cfg, folder, output).get("unchanged") else "changed"
        out[pid] = entry
    return out


_OVERVIEW_CACHE = {"key": None, "value": None}


def _overview_key(db, cfg):
    """Changes whenever anything an export depends on changes: the saved
    choices, the analysis, the seals, or an export file on disk."""
    stamp = lambda path: os.path.getmtime(path) if os.path.exists(path) else None
    exports = []
    if os.path.isdir(cfg.export_dir):
        for name in sorted(os.listdir(cfg.export_dir)):
            exports.append((name, stamp(os.path.join(cfg.export_dir, name, "public.json"))))
    seals = [(b["repo"], b["batch"], b["root"], b["ots_file"]) for b in db.seal_batches()]
    return (stamp(cfg.review_path), stamp(cfg.analysis_path), tuple(exports), tuple(seals))


def export_overview(db, cfg):
    """
    For the steps page (6 and 7): every project, in order, with what's in its
    review and its export status. None before the first review.

      [{"id", "name", "repos", "commits", "notes", "periods", "featured",
        "status": "none" | "current" | "changed" | "left-out", "folder", "modified"}]

    Uses export_statuses() (an exact in-memory rebuild, ~0.1 s a project), but
    only when something it depends on changed: the steps page asks every
    couple of seconds.
    """
    if not os.path.exists(cfg.analysis_path):
        return None
    key = _overview_key(db, cfg)
    if _OVERVIEW_CACHE["key"] == key:
        return _OVERVIEW_CACHE["value"]
    analysis = load_analysis(cfg)
    review = load_review(cfg)
    statuses = export_statuses(db, cfg)
    out = []
    for p in analysis.get("projects") or []:
        settings = project_settings(review, p["id"])
        size = "half" if settings.get("periodSize") == "half" else "quarter"
        periods = (p.get("periods") or {}).get(size) or []
        keys = {x.get("period") for x in periods}
        notes = sum(1 for k, n in (settings.get("periodNotes") or {}).items() if k in keys and str(n).strip())
        out.append(dict(statuses.get(p["id"]) or {"status": "none"},
                        id=p["id"],
                        name=p.get("name") or " + ".join(r.split("/")[-1] for r in p.get("repos") or []),
                        repos=len(p.get("repos") or []),
                        commits=(p.get("summary") or {}).get("commits", 0),
                        notes=notes,
                        periods=len(periods),
                        featured=len(settings.get("featuredPhrases") or []) + len(settings.get("featuredWords") or [])))
    _OVERVIEW_CACHE.update(key=key, value=out)
    return out


def publish(db, cfg, review, project_id):
    """Build, check, and write export/<project>/public.json + seals/*.ots if there are no errors."""
    analysis = load_analysis(cfg)
    output, findings, ots_files = _build(db, cfg, analysis, review, project_id)
    folder = export_dir_for(cfg, analysis, review, project_id)
    previous = export_info(cfg, folder)
    if output is None or any(f["level"] == "error" for f in findings):
        return {"written": False, "findings": findings, "existing": previous}

    if os.path.isdir(os.path.join(folder, "seals")):
        shutil.rmtree(os.path.join(folder, "seals"))      # only this export's proofs, none left over
    os.makedirs(os.path.join(folder, "seals"), exist_ok=True)
    with open(os.path.join(folder, "public.json"), "w", encoding="utf-8") as f:
        json.dump(output, f, indent=2)
    for source, name in ots_files:
        shutil.copyfile(source, os.path.join(folder, name))

    path = os.path.join(folder, "public.json")
    log.info("Wrote %s for “%s” (%d commits in %d seal batch(es), %d timestamp file(s); %d cloud items; %d periods, %d with a note)"
             % (path, output["project"]["name"], len(output["commits"]), len(output["seal"]["batches"]), len(ots_files),
                len(output["cloud"]), len(output["timeline"]), sum(1 for p in output["timeline"] if p["note"])))
    return {"written": True, "findings": findings, "path": path, "folder": folder,
            "replaced": previous["exists"], "existing": export_info(cfg, folder),
            "otsFiles": len(ots_files), "batches": len(output["seal"]["batches"])}
