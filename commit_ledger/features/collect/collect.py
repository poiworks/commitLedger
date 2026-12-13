"""
collect.py – step 3, phase 1: list commits in each repo of one source and keep yours.

Works the same for every platform: the provider says where listing starts
(its "passes") and turns each page into normalized commits.

  * Bitbucket: one pass over every commit (no author filter).
  * GitHub: one pass per author filter (your login, each of your emails), so
    only your commits are listed.

Resumable: after each page, your commits from it and the pass's `next` link
are saved in one transaction (db.save_page). Stop whenever you like; the next
run resumes each pass from its saved link. Finished repos are skipped.
"""

from commit_ledger.core import log
from commit_ledger.core.http_client import HttpError
from commit_ledger.features.sources.providers.base import make_author_matcher
from commit_ledger.core.util import check_stop


def collect(db, provider, identity):
    """List commits for every repo of provider.source. Progress lives in the DB."""
    source = provider.source
    match_author = make_author_matcher(identity, identity["emails"])

    for repo in source.repos:
        check_stop()
        path = provider.repo_path(repo)
        key = provider.repo_key(path)
        db.ensure_repo(key, source.id, path)
        if db.get_repo(key)["listing_done"]:
            r = db.get_repo(key)
            log.info("✓ %s: already listed (%d yours), skipping" % (key, r["commits_mine"]))
            continue

        passes = provider.listing_passes(path, identity, identity["emails"])
        all_done = True
        for pass_id, first_url in passes:
            if not _run_pass(db, provider, key, pass_id, first_url, match_author, multi=len(passes) > 1):
                all_done = False
                break   # the repo can't be listed (error recorded); next repo

        if all_done:
            db.set_listing_done(key)
            r = db.get_repo(key)
            log.info("✓ %s: done, %d of yours out of %d scanned" % (key, r["commits_mine"], r["commits_seen"]))


def _run_pass(db, provider, key, pass_id, first_url, match_author, multi):
    """List one pass to the end. Returns False if the repo can't be listed."""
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
        mine = []
        for c in commits:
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
