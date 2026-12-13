"""
features/terms/terms.py – collects the two kinds of "terms" shown in the word cloud:

  PHRASES  2–3 words that stood next to each other in your commit messages,
           e.g. "payment gateway", "invoice pdf export". Single message words
           are NOT collected: on their own they say too little.
  WORDS    words from the names of files and folders you changed,
           e.g. "billing" from src/billing/InvoiceExporter.ts.

Phrases and words are independent: hiding a word never hides a phrase.

For each term we keep: how often it appears (count), in how many commits,
the first and last date, and a few examples (messages for phrases, file paths
for words). Examples are LOCAL ONLY – the review page shows them for context;
the export never includes them.

Usage (from features/analysis/analyze.py):

    terms = TermCollector()
    for commit in commits:
        phrases, words = terms.add(commit, cleaned_message, file_paths)
    result = terms.result(min_commits=2)   → {"phrases": [...], "words": [...]}
"""

from commit_ledger.features.terms.stopwords import MESSAGE_STOPWORDS
from commit_ledger.features.terms.text import clauses, path_parts, tokenize, first_line
from commit_ledger.core.util import days_between

MAX_EXAMPLES = 3
MAX_PHRASES = 600      # keep the review page responsive
MAX_WORDS = 600
PHRASE_LENGTHS = (2, 3)


class Counter:
    """count, distinct commits, first/last date and examples per term."""

    def __init__(self):
        self.entries = {}

    def add(self, key, date, commit_key, example=None, occurrences=1):
        e = self.entries.get(key)
        if e is None:
            e = self.entries[key] = {"count": 0, "commits": set(), "first": date, "last": date, "examples": []}
        e["count"] += occurrences
        e["commits"].add(commit_key)
        e["first"] = min(e["first"], date)
        e["last"] = max(e["last"], date)
        if example and len(e["examples"]) < MAX_EXAMPLES and example not in e["examples"]:
            e["examples"].append(example)

    def merge(self, src_key, dst_key):
        """Fold one entry into another (used for plurals)."""
        e = self.entries.pop(src_key)
        t = self.entries[dst_key]
        t["count"] += e["count"]
        t["commits"] |= e["commits"]
        t["first"] = min(t["first"], e["first"])
        t["last"] = max(t["last"], e["last"])
        for ex in e["examples"]:
            if len(t["examples"]) < MAX_EXAMPLES and ex not in t["examples"]:
                t["examples"].append(ex)

    def to_list(self, min_commits, limit):
        items = [{"text": text, "count": e["count"], "commits": len(e["commits"]),
                  "first": e["first"], "last": e["last"], "days": days_between(e["first"], e["last"]),
                  "examples": e["examples"]}
                 for text, e in self.entries.items() if len(e["commits"]) >= min_commits]
        items.sort(key=lambda x: (-x["commits"], -x["count"], x["text"]))
        return items[:limit]


def phrases_in(cleaned_message):
    """
    All 2–3-word phrases in a (scrubbed) message, in order.
    "Add invoice PDF export. See edge cases" → ["invoice pdf", "invoice pdf export", "pdf export", "edge cases"]
    A phrase never crosses a stopword, a line break or punctuation, and never repeats a word.
    """
    found = []
    for clause in clauses(cleaned_message):
        tokens = tokenize(clause, MESSAGE_STOPWORDS)
        # runs of real words between removed ones
        run = []
        for t in tokens + [None]:
            if t:
                run.append(t)
                continue
            for i in range(len(run)):
                for n in PHRASE_LENGTHS:
                    gram = run[i:i + n]
                    if len(gram) == n and len(set(gram)) == n:
                        found.append(" ".join(gram))
            run = []
    return found


def singular(word):
    """Very small plural rule, applied only when the singular form also exists."""
    if word.endswith("ies"):
        return word[:-3] + "y"
    if word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


class TermCollector:
    def __init__(self):
        self.phrases = Counter()
        self.words = Counter()
        self.folder_words = set()     # words seen as a folder name (an "area" of the code)

    def add(self, commit, cleaned_message, file_paths):
        """
        Record one commit. Returns (phrases, words, folders) found in it, so the
        ticket collector can credit them to the commit's tickets.
        """
        key = (commit["repo"], commit["hash"])
        date = commit["date"]
        example = first_line(commit.get("message"))

        found_phrases = phrases_in(cleaned_message)
        per_phrase = {}
        for p in found_phrases:
            per_phrase[p] = per_phrase.get(p, 0) + 1
        for p, n in per_phrase.items():
            self.phrases.add(p, date, key, example, n)

        # File-name words count once per commit: a 200-file commit under
        # billing/ adds "billing" once, so big refactors don't drown everything.
        per_word, folders = {}, set()
        for path in file_paths:
            in_folders, in_name = path_parts(path)
            folders.update(in_folders)
            for w in in_folders + in_name:
                per_word.setdefault(w, path)       # remember one example path per word
        for w, path in per_word.items():
            self.words.add(w, date, key, path)
        self.folder_words |= folders

        return list(per_phrase), list(per_word), sorted(folders)

    # ── clean-up before output ──────────────────────────────────────────

    def _fold_plurals(self):
        """'invoice exports' → 'invoice export', 'retries' → 'retry' – only when both forms exist.
        Returns {old: new} so ticket keywords can be folded the same way."""
        folded = {}
        for counter in (self.phrases, self.words):
            for key in list(counter.entries):
                head, _, last = key.rpartition(" ")
                single = (head + " " if head else "") + singular(last)
                if single != key and single in counter.entries and key in counter.entries:
                    counter.merge(key, single)
                    folded[key] = single
        return folded

    def _prune_phrases(self):
        """
        Sliding 2–3-word windows also produce junk that straddles two ideas:
        "Improve invoice pdf export edge cases" yields "pdf export edge" and
        "export edge". Three rules keep the real phrases:

        1. A 3-word phrase stays only if it's the usual form of its parts: it
           appears in at least half as many commits as its most common 2-word
           part. "invoice pdf export" (15 of 15) stays; "pdf export edge" (5 of 15) goes.
        2. A 2-word phrase is dropped when it only exists where two stronger
           phrases meet: every commit with "export edge" also has "pdf export"
           and "edge cases", each at least twice as common.
        3. A 2-word phrase that only ever appears inside the same kept 3-word
           phrase adds nothing: "invoice pdf" goes when it always comes as
           "invoice pdf export". It stays if it also appears on its own.
        """
        entries = self.phrases.entries
        commits = {k: e["commits"] for k, e in entries.items()}   # snapshot before deleting anything
        pairs = [k for k in commits if k.count(" ") == 1]
        triples = [k for k in commits if k.count(" ") == 2]

        # Rule 1
        for key in triples:
            a, b, c = key.split(" ")
            parts = [len(commits.get(a + " " + b, ())), len(commits.get(b + " " + c, ()))]
            if len(commits[key]) < 0.5 * max(parts):
                del entries[key]

        # Rule 2
        def strong_neighbour(pair, side):
            first, second = pair.split(" ")
            mine = commits[pair]
            for other in pairs:
                if other == pair:
                    continue
                o1, o2 = other.split(" ")
                touches = (o2 == first) if side == "left" else (o1 == second)
                if touches and mine <= commits[other] and len(commits[other]) >= 2 * len(mine):
                    return True
            return False

        for key in pairs:
            if strong_neighbour(key, "left") and strong_neighbour(key, "right"):
                entries.pop(key, None)

        # Rule 3
        kept_triples = [k for k in triples if k in entries]
        for key in [k for k in pairs if k in entries]:
            for t in kept_triples:
                if (t.startswith(key + " ") or t.endswith(" " + key)) and commits[key] <= commits[t]:
                    del entries[key]
                    break

    def result(self, min_commits=2):
        folded = self._fold_plurals()
        self._prune_phrases()
        words = self.words.to_list(min_commits, MAX_WORDS)
        for w in words:
            w["folder"] = w["text"] in self.folder_words   # the review page marks these
        return {
            "phrases": self.phrases.to_list(min_commits, MAX_PHRASES),
            "words": words,
            "folded": folded,
        }
