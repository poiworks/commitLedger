"""
timestamp.py – step 5: prove the sealed root existed today, via OpenTimestamps.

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


def timestamp_root(db, cfg, calendars=None):
    """Send the sealed root to the calendars and write seal/root.ots."""
    root_hex = db.get_meta("seal_root")
    if not root_hex:
        raise TimestampError("Seal your data first (step 4).")
    digest = bytes.fromhex(root_hex)
    calendars = calendars or CALENDARS

    log.info("Sending ONLY the 32-byte root %s… to %d OpenTimestamps calendars." % (root_hex[:16], len(calendars)))
    answers = []
    for url in calendars:
        check_stop()
        try:
            answers.append(submit_to_calendar(url, digest))
            log.info("  ✓ %s accepted it" % url)
        except (urllib.error.URLError, OSError, TimestampError) as e:
            log.warn("  ✗ %s: %s" % (url, getattr(e, "reason", e)))

    if len(answers) < MIN_CALENDARS:
        raise TimestampError(
            "Only %d calendar(s) answered (need %d). Check your internet connection and try again."
            % (len(answers), MIN_CALENDARS))

    os.makedirs(cfg.seal_dir, exist_ok=True)
    with open(cfg.ots_path, "wb") as f:
        f.write(build_ots_file(digest, answers))

    stamped = now_iso()
    db.set_meta("ots_root", root_hex)
    db.set_meta("ots_created_at", stamped)
    db.set_meta("ots_calendars", str(len(answers)))
    log.info("Timestamp saved to %s (pending; confirmed in Bitcoin within a few hours)." % cfg.ots_path)
    return {"path": cfg.ots_path, "calendars": len(answers), "createdAt": stamped}


def timestamp_state(db, cfg):
    """{"root", "createdAt", "calendars", "matchesSeal"} or None."""
    root = db.get_meta("ots_root")
    if not root or not os.path.exists(cfg.ots_path):
        return None
    return {
        "root": root,
        "createdAt": db.get_meta("ots_created_at"),
        "calendars": int(db.get_meta("ots_calendars") or 0),
        "matchesSeal": root == db.get_meta("seal_root"),
    }
