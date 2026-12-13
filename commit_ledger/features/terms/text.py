"""
features/terms/text.py – turning raw text into clean tokens.

Shared by phrases (from commit messages) and words (from file names):

    scrub(text, ticket_re)   remove ids, URLs, emails, hashes, "#123"
    clauses(text)            split a message into lines / clauses
    tokenize(text, stop)     split + lowercase; None where junk was removed
    path_tokens(path)        words in a file path (folders + file name)
"""

import re

from commit_ledger.features.terms.stopwords import PATH_STOPWORDS

_URL = re.compile(r"https?://\S+", re.I)
_EMAIL = re.compile(r"\S+@\S+\.\S+")
_HEX = re.compile(r"\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b", re.I)    # commit hashes (need a digit)
_PR = re.compile(r"\(pull request #\d+\)", re.I)
_ISSUE_NUM = re.compile(r"#\d+")
_CAMEL_1 = re.compile(r"([a-z0-9])([A-Z])")        # camelCase  → camel Case
_CAMEL_2 = re.compile(r"([A-Z]+)([A-Z][a-z])")     # HTMLParser → HTML Parser
_SPLIT = re.compile(r"[^A-Za-z0-9]+")
_WORD_OK = re.compile(r"^[a-z][a-z0-9]*$")
_JUST_NUMBER = re.compile(r"^[a-z]?\d+$")           # "v2", "123"
_CLAUSE = re.compile(r"[\n.,;:!?()\[\]{}\"]+")
_EXT = re.compile(r"\.[A-Za-z0-9]+$")


def scrub(text, ticket_re):
    """Remove machine-shaped identifiers: ticket ids, URLs, emails, commit hashes, "#123"."""
    text = ticket_re.sub(" ", text)
    for pattern in (_URL, _EMAIL, _HEX, _PR, _ISSUE_NUM):
        text = pattern.sub(" ", text)
    return text


def clauses(text):
    """Split at line breaks and punctuation, so phrases never span two sentences."""
    return _CLAUSE.split(text)


def tokenize(text, stopwords):
    """
    "fixInvoice_export-PDF/v2" → [None, "invoice", "export", "pdf", None]

    Splits camelCase, snake_case, kebab-case and paths, lowercases, and puts
    None where a stopword or junk was removed – so phrases are only formed
    from words that were really next to each other.
    """
    text = _CAMEL_2.sub(r"\1 \2", _CAMEL_1.sub(r"\1 \2", text))
    out = []
    for raw in _SPLIT.split(text):
        w = raw.lower()
        if (len(w) < 3 or len(w) > 30 or not _WORD_OK.match(w)
                or _JUST_NUMBER.match(w) or w in stopwords):
            out.append(None)
        else:
            out.append(w)
    return out


def path_tokens(path):
    """'src/billing/pdf/InvoiceExporter.test.ts' → ['billing', 'pdf', 'invoice', 'exporter']"""
    folders, file_words = path_parts(path)
    return folders + file_words


def path_parts(path):
    """
    Split a path's words into folder words and file-name words:
    'src/billing/pdf/InvoiceExporter.test.ts' → (['billing', 'pdf'], ['invoice', 'exporter'])
    Folders say which AREA of the code you worked in; file names repeat across areas
    (every area has a "mapper" or "validator"), so only folders are used to group tickets.
    """
    parts = path.split("/")
    folders = [w for w in tokenize(" ".join(parts[:-1]), PATH_STOPWORDS) if w]
    file_words = [w for w in tokenize(_EXT.sub("", parts[-1]), PATH_STOPWORDS) if w]
    return folders, file_words


def first_line(message):
    """First line of a message, shortened – used as an example on the review page."""
    return (message or "").split("\n", 1)[0].strip()[:160]
