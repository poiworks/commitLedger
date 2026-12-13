"""
util.py – small helpers shared by every module.

  * A global "stop" flag. Ctrl+C in the terminal, or the Stop button in the
    web page, sets it. Long loops call check_stop() at safe points, so a run
    always stops between two saved steps, never half-way through one.
  * sleep() that wakes up immediately when stop is requested, so a long
    rate-limit wait never traps you.
  * Formatting helpers.
"""

import threading
from datetime import datetime, timezone


class StopRequested(Exception):
    """Raised at a safe point when the user asked to stop. Progress is already saved."""


# One Event for the whole process. The current job clears it when it starts.
_stop_event = threading.Event()


def request_stop():
    """Ask the running job to stop at its next safe point."""
    _stop_event.set()


def reset_stop():
    """Called when a new job starts."""
    _stop_event.clear()


def is_stopping():
    return _stop_event.is_set()


def check_stop():
    """Raise StopRequested if a stop was requested. Call this inside loops."""
    if _stop_event.is_set():
        raise StopRequested()


def sleep(seconds):
    """
    Wait `seconds`, but return early (raising StopRequested) if a stop is
    requested meanwhile. Event.wait() returns True as soon as the flag is set.
    """
    if seconds <= 0:
        check_stop()
        return
    if _stop_event.wait(timeout=seconds):
        raise StopRequested()


def now_iso():
    """Current UTC time as an ISO-8601 string, e.g. 2026-12-12T10:22:01Z."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def format_duration(seconds):
    """5400 → '1h 30m'. Used for ETAs."""
    minutes = int(round(seconds / 60))
    if minutes < 1:
        return "<1m"
    hours, minutes = divmod(minutes, 60)
    return "%dh %dm" % (hours, minutes) if hours else "%dm" % minutes


def parse_date(iso):
    """Commit dates look like 2022-03-14T10:22:01+00:00 (sometimes with Z)."""
    return datetime.fromisoformat(iso.replace("Z", "+00:00"))


def days_between(first, last):
    """Inclusive day span between two ISO dates: same day → 1."""
    return (parse_date(last) - parse_date(first)).days + 1
