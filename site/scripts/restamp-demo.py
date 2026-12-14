#!/usr/bin/env python3
"""
restamp-demo.py – give the site's demo real timestamp proofs.

The demo (site/public/demo/) was built where the internet wasn't reachable,
so its .ots files came from a stand-in calendar. This sends each demo seal
root (32 bytes, nothing else) to the real OpenTimestamps calendars, the same
way step 5 of the local tool does, and replaces the demo's .ots files.

Run it from the top of the repo (it uses the local tool's own code):

    python3 site/scripts/restamp-demo.py

Then check the demo on the site, and commit + push: the workflow publishes it.
The commit rows and seal roots don't change, so every test still passes.
A few hours later, `ots upgrade site/public/demo/seals/*.ots` can add the
Bitcoin confirmation (pip install opentimestamps-client).

--calendar URL (repeatable) overrides the calendars, for testing.
"""
import argparse
import json
import os
import sys
from datetime import datetime, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, ROOT)
from commit_ledger.features.seal.timestamp import CALENDARS, MIN_CALENDARS, TimestampError, stamp_digest  # noqa: E402

DEMO = os.path.join(ROOT, "site", "public", "demo")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--calendar", action="append", help="calendar URL (default: the tool's real calendars)")
    calendars = ap.parse_args().calendar or CALENDARS

    path = os.path.join(DEMO, "public.json")
    with open(path, encoding="utf-8") as f:
        record = json.load(f)

    stamped = []
    for b in record["seal"]["batches"]:
        name = (b.get("timestamp") or {}).get("file") or "seals/%s-batch-%d.ots" % (b["repo"], b["batch"])
        try:
            data, answered = stamp_digest(bytes.fromhex(b["root"]), calendars)
        except TimestampError as e:
            sys.exit("%s batch %d: %s Nothing was changed." % (b["repo"], b["batch"], e))
        if answered < MIN_CALENDARS:
            sys.exit("Only %d calendar(s) answered for %s batch %d; need %d. Check your connection and try again. "
                     "Nothing was changed." % (answered, b["repo"], b["batch"], MIN_CALENDARS))
        stamped.append((b, name, data))
        print("  %s batch %d: %d calendars answered" % (b["repo"], b["batch"], answered))

    # Only write once every batch has its proof: never leave the demo half-updated.
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for b, name, data in stamped:
        out = os.path.join(DEMO, name)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with open(out, "wb") as f:
            f.write(data)
        b["timestamp"] = dict(b.get("timestamp") or {}, file=name, createdAt=now, standard="OpenTimestamps")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(record, f, indent=2)   # same layout as the tool's export, so the diff shows only the timestamps
    print("Done: %d proofs in %s. Commit and push site/public/demo/." % (len(stamped), os.path.relpath(DEMO, ROOT)))


if __name__ == "__main__":
    main()
