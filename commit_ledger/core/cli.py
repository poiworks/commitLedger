"""
cli.py – command-line entry point.

    python3 commit_ledger.py                 open the local web page (default)
    python3 commit_ledger.py ui              same
    python3 commit_ledger.py whoami          test every source's token, show who you are
    python3 commit_ledger.py collect         step 3a: list commits, keep yours
    python3 commit_ledger.py details         step 3b: files/lines per commit
    python3 commit_ledger.py run             step 3a + 3b
    python3 commit_ledger.py status          progress so far (no API calls)
    python3 commit_ledger.py retry-failed    queue failed commits again
    python3 commit_ledger.py seal            step 4: Merkle root over your commits
    python3 commit_ledger.py timestamp       step 5: send ONLY the root to OpenTimestamps
    python3 commit_ledger.py analyze         step 6: words + tickets → review/analysis.json
    python3 commit_ledger.py publish         step 7: write export/public.json from saved review choices

Everything is resumable: stop with Ctrl+C at any time and run the same command again.
"""

import argparse
import os
import signal
import sys

from commit_ledger import __version__
from commit_ledger.core import log
from commit_ledger.core.config import Config, ConfigError
from commit_ledger.core.util import request_stop

JOB_COMMANDS = {
    "whoami": "whoami", "collect": "collect", "details": "details", "run": "run",
    "retry-failed": "retry_failed", "seal": "seal", "timestamp": "timestamp",
}


def _install_ctrl_c():
    """First Ctrl+C: stop at the next safe point. Second: quit immediately."""
    presses = {"n": 0}

    def handler(signum, frame):
        presses["n"] += 1
        if presses["n"] == 1:
            log.warn("Stopping after the current step… (Ctrl+C again to force quit)")
            request_stop()
        else:
            log.warn("Force quit. Everything up to the last saved step is kept.")
            os._exit(130)

    signal.signal(signal.SIGINT, handler)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, handler)


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="commit_ledger.py",
        description="Turn your Bitbucket commit history into a verifiable work profile. "
                    "Data stays on your computer.")
    parser.add_argument("command", nargs="?", default="ui",
                        choices=["ui"] + list(JOB_COMMANDS) + ["status", "analyze", "publish"])
    parser.add_argument("--dir", default=os.getcwd(),
                        help="folder holding .env, data/, logs/ … (default: current folder)")
    parser.add_argument("--no-browser", action="store_true", help="don't open the browser automatically")
    parser.add_argument("--version", action="version", version="commit-ledger " + __version__)
    args = parser.parse_args(argv)

    try:
        cfg = Config(args.dir)
    except ConfigError as e:
        sys.exit("Settings problem: %s" % e)

    log_file = log.setup(cfg.log_dir)
    for source in cfg.sources:
        log.add_secret(source.token)

    if args.command == "ui":
        from commit_ledger.core.server import serve   # installs its own Ctrl+C handling
        serve(cfg, open_browser=not args.no_browser)
        return

    _install_ctrl_c()

    log.info("commit-ledger %s · log file: %s" % (__version__, log_file))

    if args.command in JOB_COMMANDS:
        from commit_ledger.core.jobs import run_job
        ok, _ = run_job(JOB_COMMANDS[args.command], cfg)
        sys.exit(0 if ok else 1)

    from commit_ledger.core.db import Database, OldDatabaseError
    try:
        db = Database(cfg.db_path)
    except OldDatabaseError as e:
        sys.exit(str(e))
    try:
        if args.command == "status":
            from commit_ledger.core.status import print_summary
            print_summary(db, cfg)
        elif args.command == "analyze":
            from commit_ledger.features.analysis.analyze import analyze
            analyze(db, cfg)
        elif args.command == "publish":
            from commit_ledger.features.publish.publish import publish
            result = publish(db, cfg)
            for f in result["findings"]:
                (log.error if f["level"] == "error" else log.warn)(
                    "%s: %r in %s – …%s…" % (f["why"], f["term"], f["where"], f["excerpt"]))
            if not result["written"]:
                log.error("Not written. Fix the items above on the review page and try again.")
                sys.exit(1)
    except ValueError as e:
        log.error(str(e))
        sys.exit(1)
    finally:
        db.close()
