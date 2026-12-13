"""
features/profile/profile.py – "About you" on the review page: name, headline,
about text and dated highlights. Everything here is text you typed, so the
leak check reads it with extra care (features/publish/leak_check.py).
"""


def _clean(value, limit=2000):
    return str(value or "").strip()[:limit]


def public_profile(review):
    p = review.get("profile") or {}
    return {
        "name": _clean(p.get("name"), 120),
        "headline": _clean(p.get("headline"), 200),
        "about": _clean(p.get("about"), 5000),
    }


def public_highlights(review):
    out = []
    for h in review.get("highlights") or []:
        item = {"title": _clean(h.get("title"), 120), "from": _clean(h.get("from"), 10),
                "to": _clean(h.get("to"), 10), "description": _clean(h.get("description"))}
        if item["title"] or item["description"]:
            out.append(item)
    return out
