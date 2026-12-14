"""
timestamp.py – step 5: prove each seal existed today, via OpenTimestamps.

Seals are per repo and come in batches (seal.py). Timestamping sends the root
of every batch that has no timestamp yet and writes one proof per batch:
seal/<repo>/batch-N.ots. Batches that already have one are left alone, so
their earlier date is kept.

What is sent: ONLY the 32-byte root, to public OpenTimestamps "calendar"
servers. They gather many such hashes and anchor them in one Bitcoin
transaction. Nothing else – no commits, no names, no token – leaves your
computer. And because every leaf is salted, the root reveals nothing.

What you get back: seal/root.ots, a small proof file in the standard
OpenTimestamps format. Right away it's "pending" (the calendars promise to
include it). After a few hours, once the Bitcoin block is mined, upgrade and
verify it with any OpenTimestamps tool, e.g.:

    pip install opentimestamps-client
    ots upgrade seal/root.ots
    ots verify -d <root-hex> seal/root.ots

or drag the file onto https://opentimestamps.org.

File format (written by hand here so no library is needed):

    MAGIC  0x01  0x08  <32-byte root>  <timestamp>

  * MAGIC: the fixed OpenTimestamps header bytes
  * 0x01: format version
  * 0x08: "the file digest is SHA-256" – here, our root
  * <timestamp>: the calendar answers. Each calendar returns a serialized
    timestamp that starts from our root. Several are combined into one fork:
    every branch except the last is prefixed with 0xff.
"""

import os
import urllib.error
import urllib.request

from commit_ledger import __version__
from commit_ledger.core import log
from commit_ledger.core.util import check_stop, now_iso

CALENDARS = [
    "https://a.pool.opentimestamps.org",
    "https://b.pool.opentimestamps.org",
    "https://a.pool.eternitywall.com",
    "https://ots.btc.catallaxy.com",
]

HEADER_MAGIC = b"\x00OpenTimestamps\x00\x00Proof\x00\xbf\x89\xe2\xe8\x84\xe8\x92\x94"
VERSION = b"\x01"
OP_SHA256 = b"\x08"
FORK = b"\xff"
MIN_CALENDARS = 2   # ask several, need at least this many answers


class TimestampError(Exception):
    pass


def submit_to_calendar(calendar_url, digest, timeout=20):
    """POST the 32-byte digest to one calendar. Returns its serialized timestamp bytes."""
    request = urllib.request.Request(
        calendar_url.rstrip("/") + "/digest",
        data=digest,
        headers={
            "Accept": "application/vnd.opentimestamps.v1",
            "User-Agent": "commit-ledger/%s" % __version__,
            "Content-Type": "application/x-www-form-urlencoded",
        },
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        body = response.read()
    if not body or len(body) > 10000:
        raise TimestampError("unexpected answer (%d bytes)" % len(body))
    return body


def build_ots_file(digest, calendar_answers):
    """Combine the calendar answers into one .ots file (see the module docstring)."""
    if len(digest) != 32:
        raise ValueError("digest must be 32 bytes")
    out = HEADER_MAGIC + VERSION + OP_SHA256 + digest
    for answer in calendar_answers[:-1]:
        out += FORK + answer
    out += calendar_answers[-1]
    return out


def stamp_digest(digest, calendars):
    """Send one 32-byte digest to the calendars. Returns the .ots bytes and how many answered."""
    answers = []
    for url in calendars:
        check_stop()
        try:
            answers.append(submit_to_calendar(url, digest))
            log.info("    ✓ %s accepted it" % url)
        except (urllib.error.URLError, OSError, TimestampError) as e:
            log.warn("    ✗ %s: %s" % (url, getattr(e, "reason", e)))
    if len(answers) < MIN_CALENDARS:
        raise TimestampError(
            "Only %d calendar(s) answered (need %d). Check your internet connection and try again."
            % (len(answers), MIN_CALENDARS))
    return build_ots_file(digest, answers), len(answers)


def timestamp_batches(db, cfg, calendars=None):
    """
    Timestamp every current seal batch that has no proof yet.
    Returns [{"repo", "batch", "path", "calendars"}].
    """
    from commit_ledger.features.seal.seal import batch_current, repo_slug   # here: seal imports nothing from us
    calendars = calendars or CALENDARS
    todo = [b for b in db.seal_batches() if not b["ots_file"] and batch_current(db, b)]
    if not todo:
        if not db.seal_batches():
            raise TimestampError("Seal your data first (step 4).")
        log.info("Every seal already has a timestamp.")
        return []
    log.info("Sending ONLY each seal's 32-byte root to %d OpenTimestamps calendars (%d seal(s))."
             % (len(calendars), len(todo)))
    done = []
    for b in todo:
        log.info("  %s batch %d: root %s…" % (b["repo"], b["batch"], b["root"][:16]))
        data, answered = stamp_digest(bytes.fromhex(b["root"]), calendars)
        folder = os.path.join(cfg.seal_dir, repo_slug(b["repo"]))
        os.makedirs(folder, exist_ok=True)
        path = os.path.join(folder, "batch-%d.ots" % b["batch"])
        with open(path, "wb") as f:
            f.write(data)
        rel = os.path.relpath(path, cfg.root)
        db.set_batch_ots(b["repo"], b["batch"], rel, now_iso(), answered)
        done.append({"repo": b["repo"], "batch": b["batch"], "path": rel, "calendars": answered})
    log.info("Saved %d timestamp(s) (pending; confirmed in Bitcoin within a few hours)." % len(done))
    return done
