/**
 * merkle.js – recompute the seal's root from the rows in public.json.
 * Mirrors commit_ledger/features/seal/merkle.py exactly:
 *
 *   leaf = SHA-256( "salt|hash|date|files|added|removed|merge" )   (missing numbers → "-")
 *   node = SHA-256( left_bytes + right_bytes ); an odd node is carried up unchanged
 *
 * public.json lists rows already in leaf order (seal.rowsInLeafOrder). A row
 * has either salt + hash (we rebuild its leaf) or a precomputed `leaf` (when
 * the user chose not to publish hashes).
 */
import { fromHex, toHex } from '../../core/hex.js';
import { sha256, sha256Pair } from '../../core/sha256.js';

const num = (v) => (v == null ? '-' : String(Math.trunc(v)));

/** The exact text hashed for one row. */
export function leafString(row) {
  return [row.salt, row.hash, row.date, num(row.files), num(row.added), num(row.removed), row.merge ? '1' : '0'].join('|');
}

export async function leafOf(row) {
  if (row.salt && row.hash) return sha256(leafString(row));
  if (row.leaf) return fromHex(row.leaf);
  throw new Error('A row has neither salt + hash nor a leaf.');
}

/** Root (hex) of the Merkle tree over these leaves (Uint8Array[32] each). */
export async function rootOf(leaves) {
  if (!leaves.length) throw new Error('No rows to hash.');
  let level = leaves;
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(i + 1 < level.length ? sha256Pair(level[i], level[i + 1]) : level[i]);
    }
    level = await Promise.all(next);
  }
  return toHex(level[0]);
}

/** Recompute the root from public.json's commits. */
export async function recomputeRoot(commits) {
  return rootOf(await Promise.all(commits.map(leafOf)));
}
