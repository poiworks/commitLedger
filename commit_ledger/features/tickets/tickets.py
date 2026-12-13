"""
features/tickets/tickets.py – groups your commits by the ticket ids in their
messages (ENC-20938, #123, … – the pattern is set per source).

For each ticket: commits, first and last date, days, lines changed, and its
keywords – the phrases and file-name words that appeared most in its commits –
plus its "areas": the folder names its commits touched most.

All LOCAL: tickets are shown on the review page to jog your memory, and only
counted in the public timeline (features/timeline/). No id or keyword of a
ticket is ever published.
Merge commits are left out (they usually bring in other people's work).

    tickets = TicketCollector()
    tickets.add(commit, ids, phrases, words, folders)     # once per commit
    tickets.result(folded)                       → [ticket, …] sorted by first date
"""

from commit_ledger.core.util import days_between
from commit_ledger.features.terms.text import first_line

MAX_EXAMPLES = 5
TOP_PHRASES = 5
TOP_WORDS = 5
TOP_AREAS = 3


class TicketCollector:
    def __init__(self):
        self.tickets = {}

    def add(self, commit, ids, phrases, words, folders=()):
        key = (commit["repo"], commit["hash"])
        date = commit["date"]
        example = first_line(commit.get("message"))
        for tid in ids:
            t = self.tickets.get(tid)
            if t is None:
                t = self.tickets[tid] = {"commits": set(), "first": date, "last": date, "added": 0,
                                         "removed": 0, "phrases": {}, "words": {}, "areas": {}, "examples": []}
            t["commits"].add(key)
            t["first"] = min(t["first"], date)
            t["last"] = max(t["last"], date)
            t["added"] += commit.get("lines_added") or 0
            t["removed"] += commit.get("lines_removed") or 0
            for p in phrases:
                t["phrases"][p] = t["phrases"].get(p, 0) + 1
            for w in words:
                t["words"][w] = t["words"].get(w, 0) + 1
            for f in folders:
                t["areas"][f] = t["areas"].get(f, 0) + 1
            if example and len(t["examples"]) < MAX_EXAMPLES and example not in t["examples"]:
                t["examples"].append(example)

    def result(self, folded=None, known_phrases=None, known_words=None):
        """
        `folded` maps plural → singular terms (from TermCollector) so keywords
        match the cloud; `known_*` are the terms that survived pruning – only
        those can become keywords.
        """
        folded = folded or {}

        def top(counts, n, known):
            merged = {}
            for term, c in counts.items():
                term = folded.get(term, term)
                if known is not None and term not in known:
                    continue
                merged[term] = merged.get(term, 0) + c
            return [t for t, _ in sorted(merged.items(), key=lambda kv: (-kv[1], kv[0]))[:n]]

        out = []
        for tid, t in self.tickets.items():
            out.append({
                "id": tid, "commits": len(t["commits"]), "first": t["first"], "last": t["last"],
                "days": days_between(t["first"], t["last"]),
                "linesAdded": t["added"], "linesRemoved": t["removed"],
                "phrases": top(t["phrases"], TOP_PHRASES, known_phrases),
                "words": top(t["words"], TOP_WORDS, known_words),
                "areas": top(t["areas"], TOP_AREAS, known_words),
                "examples": t["examples"],
            })
        out.sort(key=lambda t: (t["first"], t["id"]))
        return out
