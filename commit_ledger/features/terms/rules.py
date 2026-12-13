"""
features/terms/rules.py – which phrases and words are public, and what goes
in the cloud. rules.js (same folder) applies the SAME rules in the browser so
the review page shows exactly what will be published; these are the ones that
count, applied again when public.json is built.

A phrase or word is public when:
    it appears in ≥ minCommits commits   – OR you featured it ★
    and you didn't hide it
    and it contains no block term        – block terms beat everything

Phrases and words are independent: hiding a word never hides a phrase.

The cloud is the public phrases and words together, by number of commits,
top maxCloud of them – plus every featured one, even if it's further down.
"""

PHRASE_FIELDS = ["text", "count", "commits", "first", "last", "days"]
MAX_PUBLIC = 300   # per list in public.json


def settings(review):
    """The term-related settings, with defaults (and the old maxWords name still understood)."""
    return {
        "minCommits": int(review.get("minCommits") or 2),
        "maxCloud": int(review.get("maxCloud") or review.get("maxWords") or 80),
        "hiddenPhrases": set(review.get("hiddenPhrases") or []),
        "featuredPhrases": set(review.get("featuredPhrases") or []),
        "hiddenWords": set(review.get("hiddenWords") or []),
        "featuredWords": set(review.get("featuredWords") or []),
    }


def public_terms(analysis, review, blocked):
    """
    Returns {"phrases": [...], "words": [...], "cloud": [...],
             "phraseSet": {...}, "wordSet": {...}}  (the sets are for ticket keywords).
    """
    s = settings(review)

    def is_public(item, hidden, featured):
        return ((item["commits"] >= s["minCommits"] or item["text"] in featured)
                and item["text"] not in hidden and not blocked(item["text"]))

    def build(items, hidden, featured):
        return [dict({k: i[k] for k in PHRASE_FIELDS}, featured=i["text"] in featured)
                for i in items if is_public(i, hidden, featured)]

    phrases = build(analysis.get("phrases") or [], s["hiddenPhrases"], s["featuredPhrases"])
    words = build(analysis.get("words") or [], s["hiddenWords"], s["featuredWords"])

    both = [dict(p, kind="phrase") for p in phrases] + [dict(w, kind="word") for w in words]
    both.sort(key=lambda x: (-x["commits"], -x["count"], x["text"]))
    chosen = both[: s["maxCloud"]] + [x for x in both[s["maxCloud"]:] if x["featured"]]
    cloud = [{"text": x["text"], "kind": x["kind"], "commits": x["commits"], "featured": x["featured"],
              "first": x["first"], "last": x["last"]} for x in chosen]

    return {
        "phrases": phrases[:MAX_PUBLIC] + [p for p in phrases[MAX_PUBLIC:] if p["featured"]],
        "words": words[:MAX_PUBLIC] + [w for w in words[MAX_PUBLIC:] if w["featured"]],
        "cloud": cloud,
        "phraseSet": {p["text"] for p in phrases},
        "wordSet": {w["text"] for w in words},
    }
