"""
collect.py – step 3, phase 1: list commits in each repo of one source and keep yours.

Works the same for every platform: the provider says where listing starts
(its "passes") and turns each page into normalized commits.

  * Bitbucket: one pass over every commit (no author filter).
  * GitHub: one pass per author filter (your login, each of your emails), so
    only your commits are listed.

Resumable: after each page, your commits from it and the pass's `next` link
are saved in one transaction (db.save_page). Stop whenever you like; the next
run resumes each pass from its saved link.

Top-up (run Collect again weeks later): a repo that was listed before is
checked for NEW commits only. Listing starts again from the newest commit and
stops at the first page that is entirely older than the last listing
(minus TOPUP_MARGIN_DAYS, for commits pushed a few days after they were made).
GitHub is simply asked for commits since then. The top-up uses its own passes
("new:…"), so it's resumable too, and new commits get details and then their
own seal batch. Old commits, seals and timestamps are untouched.

Working window ("Worked from" / "Worked until" on the source): only commits
in it are saved. GitHub filters by date itself. Bitbucket can't, but lists
newest first, so a pass stops at the first page where every commit is older
than "Worked from": the years before you joined are never fetched.
"""

import json
from datetime import date, timedelta

from commit_ledger.core import log
from commit_ledger.core.http_client import HttpError
from commit_ledger.features.sources.providers.base import make_author_matcher
from commit_ledger.core.util import check_stop, now_iso

TOPUP_MARGIN_DAYS = 7   # look this far back past the last listing


def _wider(new, old):
    """Is window `new` [since, until] wider than `old` anywhere? None = open-ended."""
    if old is None:
        return False        # listed before windows existed: everything was listed
    (ns, nu), (os_, ou) = new, old
    earlier = os_ is not None and (ns is None or ns < os_)
    later = ou is not None and (nu is None or nu > ou)
    return earlier or later


def collect(db, provider, identity):
    """List commits for every repo of provider.source. Progress lives in the DB."""
    source = provider.source
    match_author = make_author_matcher(identity, identity["emails"])
    window = [source.since, source.until]

    for repo in source.repos:
        check_stop()
        path = provider.repo_path(repo)
        key = provider.repo_key(path)
        db.ensure_repo(key, source.id, path)
        listed = db.get_meta("window:" + key)
        if db.get_repo(key)["listing_done"] and _wider(window, json.loads(listed) if listed else None):
            log.info("↻ %s: your working window got wider since it was listed; listing it again" % key)
            db.relist(key)
        if db.get_repo(key)["listing_done"]:
            _top_up(db, provider, key, path, identity, match_author)
            continue

        if not db.get_meta("listing_from:" + key):           # kept across resumes
            db.set_meta("listing_from:" + key, now_iso())
        passes = provider.listing_passes(path, identity, identity["emails"])
        all_done = True
        for pass_id, first_url in passes:
            if not _run_pass(db, provider, key, pass_id, first_url, match_author, multi=len(passes) > 1):
                all_done = False
                break   # the repo can't be listed (error recorded); next repo

        if all_done:
            db.set_listing_done(key)
            db.set_meta("window:" + key, json.dumps(window))
            db.set_meta("listed_at:" + key, db.get_meta("listing_from:" + key))
            db.del_meta("listing_from:" + key)
            r = db.get_repo(key)
            log.info("✓ %s: done, %d of yours out of %d scanned" % (key, r["commits_mine"], r["commits_seen"]))


def _top_up(db, provider, key, path, identity, match_author):
    """A repo listed before: list only commits newer than the last listing."""
    source = provider.source
    # When the last listing began. Repos listed before this version: when the
    # repo row last changed (later than the listing, so the margin matters).
    listed_at = db.get_meta("listed_at:" + key) or db.get_repo(key)["updated_at"]
    floor = (date.fromisoformat(listed_at[:10]) - timedelta(days=TOPUP_MARGIN_DAYS)).isoformat()
    if source.until and source.until < floor:
        r = db.get_repo(key)
        log.info("✓ %s: already listed (%d yours); your working window ended before then" % (key, r["commits_mine"]))
        return
    started = db.get_meta("topup_from:" + key)          # set when a top-up is resumed
    if not started:
        started = now_iso()
        db.set_meta("topup_from:" + key, started)
    before = db.get_repo(key)["commits_mine"]
    log.info("↻ %s: listed before; checking for commits since %s" % (key, floor))
    passes = provider.listing_passes(path, identity, identity["emails"], newer_than=floor)
    for pass_id, first_url in passes:
        if not _run_pass(db, provider, key, "new:" + pass_id, first_url, match_author,
                         multi=len(passes) > 1, floor=floor):
            return                                          # error recorded; resumes next run
    db.clear_passes(key, "new:")
    db.set_meta("listed_at:" + key, started)
    db.del_meta("topup_from:" + key)
    added = db.get_repo(key)["commits_mine"] - before
    log.info("✓ %s: %s" % (key, "%d new commit%s of yours" % (added, "" if added == 1 else "s") if added
                            else "no new commits"))


def _run_pass(db, provider, key, pass_id, first_url, match_author, multi, floor=None):
    """
    List one pass to the end (or to `floor`, a top-up's oldest day).
    Returns False if the repo can't be listed.
    """
    progress = db.get_pass(key, pass_id)
    if progress["done"]:
        return True
    label = "%s [%s]" % (key, pass_id) if multi else key
    url = progress["next_url"] or first_url
    log.info("%s %s: listing commits…" % ("↻" if progress["next_url"] else "→", label))

    while url:
        check_stop()
        try:
            page = provider.commits_page(url)
        except HttpError as e:
            if e.status == 401:
                raise
            # A saved `next` link can expire after a long pause: restart this
            # pass from page 1 (duplicates are ignored by the database).
            if url != first_url and e.status in (400, 404, 422):
                log.warn("%s: saved page link no longer works (%d); restarting from page 1" % (label, e.status))
                db.reset_pass(key, pass_id)
                url = first_url
                continue
            # 403/404/409 on page 1: no access, no such repo, or an empty repo.
            if e.status == 409:   # GitHub: "Git Repository is empty"
                log.info("%s: empty repository" % label)
                db.save_page(key, pass_id, [], 0, None)
                return True
            log.error("%s: can't list commits (%s). Check the name and your access; other repos continue."
                      % (label, e.short()))
            db.set_repo_error(key, "%s: can't list this repo" % e.short())
            return False

        commits = page["commits"]
        source = provider.source
        # A whole page from before you joined (or, in a top-up, from before the
        # last listing): everything after it is older still.
        if commits and all(source.before_window(c["date"]) for c in commits):
            db.save_page(key, pass_id, [], len(commits), None)
            log.info("  %s: reached commits from before %s; the rest of the history is skipped" % (label, source.since))
            return True
        if floor and commits and all(source.day_of(c["date"]) < floor for c in commits):
            db.save_page(key, pass_id, [], len(commits), None)
            log.info("  %s: reached commits listed last time; stopping" % label)
            return True
        mine = []
        for c in commits:
            if not source.in_window(c["date"]):
                continue
            matched_by = match_author(c)
            if matched_by:
                c["matched_by"] = matched_by
                mine.append(c)
        added = db.save_page(key, pass_id, mine, len(commits), page["next"])
        r = db.get_repo(key)
        log.info("  %s page: %d commits, %d yours (%d new) – total %d yours"
                 % (label, len(commits), len(mine), added, r["commits_mine"]))
        url = page["next"]
    return True
