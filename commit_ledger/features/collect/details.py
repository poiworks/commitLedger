"""
details.py – step 3, phase 2: for each of your commits in one source, fetch
how many files and lines it changed (provider.commit_stats).

One request at a time, paced: the bottleneck is the platform's hourly limit,
not network speed, so parallel requests wouldn't finish sooner.

Resumable: works through that source's 'pending' rows, oldest first, saving
each one as soon as it's handled.

Error policy:
  * 4xx for one commit (e.g. 404, commit no longer exists): mark it 'failed'
    and continue. "Retry failed" puts failed ones back in the queue.
  * 401, network outage, long rate limiting, Stop: end the run. Nothing is
    lost; run again to resume.
"""

import time

from commit_ledger.core import log
from commit_ledger.core.http_client import HttpError
from commit_ledger.core.util import check_stop, format_duration


def details(db, provider, skip_merges):
    source = provider.source
    pending = db.count_pending(source.id)
    if pending == 0:
        log.info("%s: no commits waiting for details." % source.label)
        return

    log.info("%s: fetching details for %d commit(s), about %s at %d requests/hour."
             % (source.label, pending, format_duration(pending * provider.http.interval), source.requests_per_hour))

    handled, started = 0, time.monotonic()
    while True:
        check_stop()
        commit = db.next_pending(source.id)
        if not commit:
            break

        # Outside the working window (it was changed after listing): don't
        # spend a request on it. 'outside' commits aren't sealed or analysed.
        if not source.in_window(commit["date"]):
            db.mark_outside(commit)
            continue

        # Merges diff against their first parent, which would count other
        # people's work on the merged branch as yours. Skipped by default.
        if commit["is_merge"] and skip_merges:
            db.mark_skipped(commit, "merge commit")
            continue

        try:
            stats = provider.commit_stats(commit["repo_path"], commit["hash"])
            db.mark_done(commit, stats)
        except HttpError as e:
            if e.status == 401:
                raise
            db.mark_failed(commit, e.short())
            log.warn("  %s %s: failed (%s)" % (commit["repo"], commit["hash"][:10], e.short()))
            continue

        handled += 1
        # One line per commit, like listing's one line per page. Repo, short
        # hash, date and totals only: the message never goes in the log.
        log.info("  %s %s %s  %d file%s +%d −%d"
                 % (commit["repo"].split("/")[-1], commit["hash"][:10], commit["date"][:10],
                    stats["files_changed"], "" if stats["files_changed"] == 1 else "s",
                    stats["lines_added"], stats["lines_removed"]))
        if handled == 1 or handled % 25 == 0:
            left = db.count_pending(source.id)
            per_commit = (time.monotonic() - started) / handled
            log.info("  %s: %d done this run, %d left, ETA %s"
                     % (source.label, handled, left, format_duration(left * per_commit)))

    log.info("%s: details finished." % source.label)
