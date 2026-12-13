#!/usr/bin/env python3
"""
Launcher. Run from this folder:

    python3 commit_ledger.py            # opens the local web page (recommended)
    python3 commit_ledger.py --help     # all commands

Needs Python 3.9+ and nothing else: only the standard library is used.
"""

import sys

if sys.version_info < (3, 9):
    sys.exit(
        "commit-ledger needs Python 3.9 or newer (you have %d.%d).\n"
        "On a Mac, `xcode-select --install` provides a recent python3." % sys.version_info[:2]
    )

from commit_ledger.core.cli import main  # noqa: E402  (import after the version check)

if __name__ == "__main__":
    main()
