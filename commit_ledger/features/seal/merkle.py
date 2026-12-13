"""
merkle.py – step 4: commit to your data with one hash (the "root").

What it does
────────────
Every finished commit row becomes a LEAF:

    leaf = SHA-256( salt + "|" + hash + "|" + date + "|" + files + "|" + added + "|" + removed + "|" + merge )

Leaves are sorted (date, hash) and hashed in pairs, level by level, until one
hash is left: the ROOT.

         root
        /    \\
      h01    h23           h01 = SHA-256(leaf0 + leaf1)
     /  \\   /  \\
    L0  L1 L2  L3          an odd one out is carried up unchanged

Why bother
──────────
  * Change any row and the root changes. Timestamping the root (step 5)
    therefore proves the whole table existed, unchanged, at that time.
  * Anyone can recompute the root from the published rows + salts. The site's
    "Verify" does exactly that.
  * A single row can be proven to be in the set (a Merkle proof) without
    revealing the others – useful later for spot checks.

Why the salt
────────────
A row is just a date and a few small numbers, so without a salt someone could
guess a hidden row by trying combinations until the hash matches. A random
16-byte salt per row makes that impossible. Salts are created once and kept,
so re-sealing the same data gives the same root.
"""

import hashlib
import secrets

LEAF_FORMAT = "sha256(salt|hash|date|files|added|removed|merge), sorted by (date, hash)"
NODE_FORMAT = "sha256(left_bytes + right_bytes); an odd node is carried up unchanged"


def _sha256(data):
    return hashlib.sha256(data).digest()


def leaf_string(row, salt):
    """The exact text hashed for one row. Missing stats (skipped merges) are written as '-'."""
    def num(v):
        return "-" if v is None else str(int(v))
    return "|".join([
        salt,
        row["hash"],
        row["date"],
        num(row.get("files_changed")),
        num(row.get("lines_added")),
        num(row.get("lines_removed")),
        "1" if row.get("is_merge") else "0",
    ])


def leaf_hash(row, salt):
    return _sha256(leaf_string(row, salt).encode("utf-8"))


def new_salt():
    """16 random bytes as 32 hex characters, from the OS's secure random source."""
    return secrets.token_hex(16)


def build_levels(leaves):
    """
    leaves: list of 32-byte hashes (already sorted).
    Returns every level, leaves first, root last: [[L0, L1, …], [h01, …], …, [root]].
    """
    if not leaves:
        raise ValueError("Nothing to seal: no finished commits yet.")
    levels = [list(leaves)]
    while len(levels[-1]) > 1:
        current = levels[-1]
        nxt = []
        for i in range(0, len(current), 2):
            if i + 1 < len(current):
                nxt.append(_sha256(current[i] + current[i + 1]))
            else:
                nxt.append(current[i])   # odd one out: carried up as is
        levels.append(nxt)
    return levels


def merkle_root(leaves):
    return build_levels(leaves)[-1][0]


def proof_for(levels, index):
    """
    Merkle proof for leaf `index`: the sibling hashes needed to rebuild the
    root, bottom-up, each as ("L" | "R", hex). Verify with verify_proof().
    """
    path = []
    for level in levels[:-1]:
        sibling = index ^ 1
        if sibling < len(level):
            side = "L" if sibling < index else "R"
            path.append((side, level[sibling].hex()))
        index //= 2
    return path


def verify_proof(leaf, path, root_hex):
    h = leaf
    for side, sibling_hex in path:
        sibling = bytes.fromhex(sibling_hex)
        h = _sha256(sibling + h) if side == "L" else _sha256(h + sibling)
    return h.hex() == root_hex


def sort_key(row):
    return (row["date"], row["hash"])
