"""
features/block/block.py – block terms: anything confidential (client name,
codenames, a ticket prefix…), set on the review page.

A block term removes every phrase, word and ticket that contains it, and the
leak check (features/publish/leak_check.py) refuses to publish if it appears
anywhere in the output – including text you typed yourself.
"""


def block_terms(review):
    """The review's block terms, lower-cased and trimmed."""
    return [t.strip().lower() for t in review.get("blockTerms") or [] if str(t).strip()]


def make_blocked(review):
    """Returns text → True if it contains any block term (case-insensitive)."""
    terms = block_terms(review)

    def blocked(text):
        low = str(text).lower()
        return any(t in low for t in terms)

    return blocked
