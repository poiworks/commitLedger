"""
log.py – one logger, three destinations.

Every line goes to:
  1. the terminal (stdout / stderr)
  2. a log file for this run: logs/run-YYYYMMDD-HHMMSS.log  (kept for later)
  3. an in-memory buffer that the web page streams live (Server-Sent Events)

Secrets (your API token) are registered with add_secret() and replaced with
"***" before a line is written anywhere, so the token never reaches a file.
"""

import os
import sys
import threading
from collections import deque
from datetime import datetime

_lock = threading.Lock()
_changed = threading.Condition(_lock)   # wakes up live-log listeners
_buffer = deque(maxlen=3000)            # recent lines for the web page
_seq = 0                                # increasing id per line (for SSE resume)
_secrets = set()
_file = None
_file_path = None


def setup(log_dir):
    """Open this run's log file. Call once at start-up."""
    global _file, _file_path
    os.makedirs(log_dir, exist_ok=True)
    _file_path = os.path.join(log_dir, datetime.now().strftime("run-%Y%m%d-%H%M%S.log"))
    # Line-buffered so the file is complete even if the process is killed.
    _file = open(_file_path, "a", encoding="utf-8", buffering=1)
    return _file_path


def current_file():
    return _file_path


def add_secret(value):
    """Never write this string anywhere. Short values are ignored (too likely to match real text)."""
    if value and len(value) >= 6:
        _secrets.add(value)


def _redact(text):
    for s in _secrets:
        text = text.replace(s, "***")
    return text


def _emit(level, message):
    global _seq
    stamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    message = _redact(str(message))
    line = "[%s] %s%s" % (stamp, "" if level == "info" else level.upper() + " ", message)

    stream = sys.stderr if level in ("warn", "error") else sys.stdout
    try:
        print(line, file=stream, flush=True)
    except (OSError, ValueError):
        pass  # terminal closed – keep going, the file and web page still work

    with _changed:
        _seq += 1
        _buffer.append({"id": _seq, "time": stamp, "level": level, "text": message})
        if _file:
            _file.write(line + "\n")
        _changed.notify_all()


def info(message):
    _emit("info", message)


def warn(message):
    _emit("warn", message)


def error(message):
    _emit("error", message)


def lines_since(last_id, wait_seconds=15.0):
    """
    For the live-log stream: return lines newer than `last_id`, waiting up to
    `wait_seconds` for one to arrive. Returns [] on timeout (the caller sends
    a keep-alive and asks again).
    """
    with _changed:
        if not _buffer or _buffer[-1]["id"] <= last_id:
            _changed.wait(timeout=wait_seconds)
        return [entry for entry in _buffer if entry["id"] > last_id]
