"""
features/timeline/timeline.py – your work by quarter or half-year.

Two halves, like the other features:

  LOCAL (analysis.json, step 6)
    PeriodCollector adds up every commit into its quarter AND its half-year:
    commits, lines, distinct files, tickets (and which ones were new), plus the
    phrases / words / folder areas used. The ticket ids and terms are only
    there to jog your memory on the review page while you write a note.

        periods = PeriodCollector()
        periods.add(commit, ids, phrases, words, folders, paths)   # once per commit
        periods.result(folded)  → {"quarter": [period…], "half": [period…]}

  PUBLIC (public.json, step 7)
    period_commits() gives the review page's drawer every commit of one
    period: full message, ticket ids, files. Read straight from the database,
    served only to 127.0.0.1, never written anywhere.

  PUBLIC (public.json, step 7)
    public_periods() keeps only the numbers + the note you wrote. No phrases,
    words or ticket ids are attached to a date, so the timeline can't reveal
    more than the cloud already does – the note is the only text, and it's
    yours (the leak check still scans it).
"""

import calendar
import re

from commit_ledger.features.terms.text import first_line

SIZES = ("quarter", "half")
TOP_TERMS = 8
MAX_TICKETS = 60    # per period, for the review page; the count is always exact


# ─── Period keys ─────────────────────────────────────────────────────────

def period_key(date, size):
    """'2023-08-14…' → '2023-Q3' (quarter) or '2023-H2' (half)."""
    year, month = int(date[:4]), int(date[5:7])
    if size == "quarter":
        return "%d-Q%d" % (year, (month - 1) // 3 + 1)
    return "%d-H%d" % (year, 1 if month <= 6 else 2)


def period_range(key):
    """'2023-Q3' → ('2023-07-01', '2023-09-30'); '2023-H1' → ('2023-01-01', '2023-06-30')."""
    year, part = int(key[:4]), key[5:]
    months = 3 if part[0] == "Q" else 6
    first = (int(part[1:]) - 1) * months + 1
    last = first + months - 1
    return ("%d-%02d-01" % (year, first),
            "%d-%02d-%02d" % (year, last, calendar.monthrange(year, last)[1]))


def period_label(key):
    """'2023-Q3' → 'Jul–Sep 2023'."""
    start, end = period_range(key)
    return "%s–%s %s" % (calendar.month_abbr[int(start[5:7])], calendar.month_abbr[int(end[5:7])], key[:4])


def _next_key(key):
    year, kind, n = int(key[:4]), key[5], int(key[6:])
    top = 4 if kind == "Q" else 2
    return "%d-%s%d" % (year + 1, kind, 1) if n == top else "%d-%s%d" % (year, kind, n + 1)


# ─── Local: collect ──────────────────────────────────────────────────────

class PeriodCollector:
    def __init__(self):
        self.periods = {size: {} for size in SIZES}
        self.ticket_first = {}      # ticket id → first date (to count "new" tickets)

    def _bucket(self, size, key):
        p = self.periods[size].get(key)
        if p is None:
            p = self.periods[size][key] = {"commits": 0, "merges": 0, "added": 0, "removed": 0, "files": set(),
                                           "tickets": {}, "phrases": {}, "words": {}, "areas": {}, "examples": []}
        return p

    def add(self, commit, ids=(), phrases=(), words=(), folders=(), paths=()):
        """Merge commits: pass is_merge=True in commit; they count as commits only."""
        date = commit["date"]
        for tid in ids:
            if tid not in self.ticket_first or date < self.ticket_first[tid]:
                self.ticket_first[tid] = date
        example = first_line(commit.get("message"))
        for size in SIZES:
            p = self._bucket(size, period_key(date, size))
            p["commits"] += 1
            p["added"] += commit.get("lines_added") or 0
            p["removed"] += commit.get("lines_removed") or 0
            p["files"].update((commit["repo"], path) for path in paths)
            if commit.get("is_merge"):
                p["merges"] += 1
                continue
            for tid in ids:
                p["tickets"][tid] = p["tickets"].get(tid, 0) + 1
            for counts, items in ((p["phrases"], phrases), (p["words"], words), (p["areas"], folders)):
                for item in items:
                    counts[item] = counts.get(item, 0) + 1
            if not ids and example and len(p["examples"]) < 5:   # messages without a ticket: context too
                p["examples"].append(example)

    def result(self, folded=None, known_phrases=None, known_words=None):
        """Every period from the first to the last commit, empty ones included (so charts have no gaps)."""
        folded = folded or {}

        def top(counts, known):
            merged = {}
            for term, c in counts.items():
                term = folded.get(term, term)
                if known is None or term in known:
                    merged[term] = merged.get(term, 0) + c
            return [t for t, _ in sorted(merged.items(), key=lambda kv: (-kv[1], kv[0]))[:TOP_TERMS]]

        out = {}
        for size in SIZES:
            found = self.periods[size]
            if not found:
                out[size] = []
                continue
            keys, key, last = [], min(found), max(found)
            while key <= last:
                keys.append(key)
                key = _next_key(key)
            rows = []
            for key in keys:
                p = found.get(key) or self._bucket(size, key)
                start, end = period_range(key)
                tickets = sorted(p["tickets"].items(), key=lambda kv: (-kv[1], kv[0]))
                rows.append({
                    "period": key, "label": period_label(key), "from": start, "to": end,
                    "commits": p["commits"], "merges": p["merges"],
                    "files": len(p["files"]), "linesAdded": p["added"], "linesRemoved": p["removed"],
                    "tickets": len(tickets),
                    "newTickets": sum(1 for tid, _ in tickets if start <= self.ticket_first[tid][:10] <= end),
                    # local only, for the review page:
                    "ticketList": [{"id": tid, "commits": n} for tid, n in tickets[:MAX_TICKETS]],
                    "phrases": top(p["phrases"], known_phrases),
                    "words": top(p["words"], known_words),
                    "areas": top(p["areas"], known_words),
                    "examples": p["examples"],
                })
            out[size] = rows
        return out


def period_commits(db, cfg, key, repos=None):
    """
    Every non-merge commit of one period, for the review page's drawer:
        {"period", "label", "commits": [{date, repo, hash, message, tickets,
          linesAdded, linesRemoved, files: [{path, added, removed}]}]}
    LOCAL ONLY – full messages and paths. `repos` (a set of full repo names)
    limits it to one project's repos.
    """
    if not re.fullmatch(r"\d{4}-(Q[1-4]|H[12])", key or ""):
        raise ValueError("Bad period: %r" % key)
    start, end = period_range(key)
    default_re = re.compile(cfg.ticket_pattern)
    source_res = {s.id: re.compile(s.ticket_pattern) for s in cfg.sources}

    files = {}
    for f in db.files_between(start, end):
        files.setdefault((f["repo"], f["hash"]), []).append(
            {"path": f["path"], "added": f["lines_added"] or 0, "removed": f["lines_removed"] or 0})

    out = []
    for c in db.commits_between(start, end):
        if repos is not None and c["repo"] not in repos:
            continue
        ticket_re = source_res.get(c.get("source_id"), default_re)
        message = c["message"] or ""
        out.append({
            "date": c["date"], "repo": c["repo"].split(":", 1)[-1], "hash": c["hash"][:10],
            "message": message, "tickets": sorted({m.group(0) for m in ticket_re.finditer(message)}),
            "linesAdded": c["lines_added"] or 0, "linesRemoved": c["lines_removed"] or 0,
            "files": files.get((c["repo"], c["hash"]), []),
        })
    return {"period": key, "label": period_label(key), "commits": out}


# ─── Public ──────────────────────────────────────────────────────────────

def public_periods(analysis, review):
    """
    The timeline for public.json: numbers + your note per period, nothing else.
    Ticket counts are left out when "include ticket counts" is off.
    """
    size = review.get("periodSize") if review.get("periodSize") in SIZES else "quarter"
    notes = review.get("periodNotes") or {}
    with_tickets = review.get("includeTickets", True)
    out = []
    for p in (analysis.get("periods") or {}).get(size) or []:
        row = {"period": p["period"], "label": p["label"], "from": p["from"], "to": p["to"],
               "commits": p["commits"], "files": p["files"],
               "linesAdded": p["linesAdded"], "linesRemoved": p["linesRemoved"]}
        if with_tickets:
            row["tickets"], row["newTickets"] = p["tickets"], p["newTickets"]
        row["note"] = str(notes.get(p["period"]) or "").strip()[:2000]
        out.append(row)
    return size, out
