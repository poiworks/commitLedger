"""
features/publish/leak_check.py – scans EVERY string in the finished
public.json before it's written.

  ERROR (blocks writing)
    * a block term, anywhere
    * anything that looks like a ticket id (no ticket id is ever published)
  WARN
    * a phrase or file-name word you hid appears in text you typed yourself
      (profile, highlights, the project's name and description, timeline notes)

Machine-made fields (hashes, salts, dates, the seal) can't leak and are skipped.
"""

import re

from commit_ledger.features.block.block import block_terms

_USER_TEXT = re.compile(r"^(profile|highlights|project\.(name|description)|timeline\[\d+\]\.note)")
_WORDISH = re.compile(r"[a-z][a-z0-9]{2,}")
_SKIP_FIELDS = re.compile(
    r"(^schema$|^generatedAt$|^periodSize$|^seal\.|\.(hash|salt|leaf|date|first|last|source|kind)$|^summary\.sources"
    r"|^timeline\[\d+\]\.(period|label|from|to)$)")


def _excerpt(s, i):
    return re.sub(r"\s+", " ", s[max(0, i - 30): i + 40])


def leak_check(output, review, ticket_patterns):
    findings = []
    blocks = block_terms(review)
    hidden_words = {w.lower() for w in review.get("hiddenWords") or []}
    hidden_phrases = [p.lower() for p in review.get("hiddenPhrases") or []]
    ticket_res = [re.compile(p) for p in ticket_patterns]

    def add(level, why, term, where, s, i):
        findings.append({"level": level, "why": why, "term": term, "where": where, "excerpt": _excerpt(s, i)})

    def check(s, where):
        if _SKIP_FIELDS.search(where):
            return
        low = s.lower()
        for t in blocks:
            if t in low:
                add("error", "block term", t, where, s, low.find(t))
        for ticket_re in ticket_res:
            for m in ticket_re.finditer(s):
                add("error", "looks like a ticket id", m.group(0), where, s, m.start())
        if _USER_TEXT.match(where):
            for m in _WORDISH.finditer(low):
                if m.group(0) in hidden_words:
                    add("warn", "word you hid", m.group(0), where, s, m.start())
            for p in hidden_phrases:
                if p in low:
                    add("warn", "phrase you hid", p, where, s, low.find(p))

    def visit(value, where):
        if isinstance(value, str):
            check(value, where)
        elif isinstance(value, list):
            for i, v in enumerate(value):
                visit(v, "%s[%d]" % (where, i))
        elif isinstance(value, dict):
            for k, v in value.items():
                visit(v, "%s.%s" % (where, k) if where else k)

    visit(output, "")
    return findings
