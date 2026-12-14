/**
 * verify.js – everything the site can check about a record, offline.
 *
 * Since v6 the local tool seals each repo on its own, in batches: the first
 * run seals what it collected, a later run seals only the new commits as
 * batch 2, and so on. Every batch has its own root and its own .ots proof.
 * Older files (v3/v4) have one root for everything; they're read as a single
 * batch, so the rest of the site never has to tell them apart.
 *
 *   verifyRecord(record, otsFiles) → {
 *     batches: [{ key, repo, batch, commits, firstCommit, lastCommit, root,
 *                 computed, ok, rows, error?,
 *                 proof: { name, status: 'pending'|'bitcoin'|'invalid', calendars, blocks, error? } | null,
 *                 expectedFile }],
 *     seal:      { ok, rows, batches, error? }     every batch recomputes to its root,
 *                                                  and every row belongs to a batch
 *     timestamp: { status: 'none'|'partial'|'pending'|'bitcoin'|'invalid',
 *                  stamped, total, blocks, calendars }
 *     unmatched: [file name]                       .ots files that fit no batch
 *   }
 *   otsFiles: [{ name, bytes: Uint8Array }]
 *
 * A proof is matched to its batch by content (the digest inside the .ots is
 * the batch's root), never by file name, so renamed files still work.
 *
 * What the badges mean (shown by VerifyPanel):
 *   Self-reported  always – the commits come from the person, not the platform
 *   Sealed         each root recomputed from its rows equals the published one:
 *                  the rows in this file are exactly the ones that were sealed
 *   Timestamped    each batch has a .ots proof for its root; "pending" until Bitcoin confirms
 */
import { recomputeRoot } from './merkle.js';
import { parseOts } from './ots.js';

/** The seal batches of a record, old single-root files included. */
export function batchesOf(record) {
  const seal = record.seal || {};
  const rows = record.commits || [];
  if (Array.isArray(seal.batches)) {
    return seal.batches.map((b) => ({
      key: `${b.repo}#${b.batch}`,
      repo: b.repo,
      batch: b.batch,
      commits: b.commits,
      firstCommit: b.firstCommit,
      lastCommit: b.lastCommit,
      createdAt: b.createdAt,
      root: b.root,
      expectedFile: b.timestamp ? b.timestamp.file : null,
      timestampCreatedAt: b.timestamp ? b.timestamp.createdAt : null,
      rows: rows.filter((c) => c.repo === b.repo && c.batch === b.batch),
    }));
  }
  if (seal.root) {                       // v3 / v4: one root over every row
    const dates = rows.map((c) => c.date).sort();
    return [{
      key: 'all#1', repo: '', batch: 1, commits: seal.commits ?? rows.length,
      firstCommit: dates[0], lastCommit: dates[dates.length - 1], createdAt: seal.createdAt,
      root: seal.root, expectedFile: seal.timestamp ? seal.timestamp.file : 'root.ots',
      timestampCreatedAt: seal.timestamp ? seal.timestamp.createdAt : null, rows,
    }];
  }
  return [];
}

/** A stable id for "which export is this" (settings files remember it). */
export const recordId = (record) => batchesOf(record).map((b) => b.root).join(',') || null;

function readProof(file) {
  try {
    const { digest, attestations } = parseOts(file.bytes);
    const blocks = attestations.filter((a) => a.kind === 'bitcoin').map((a) => a.height);
    const calendars = [...new Set(attestations.filter((a) => a.kind === 'pending').map((a) => a.url))];
    return { name: file.name, digest, blocks, calendars,
      status: blocks.length ? 'bitcoin' : calendars.length ? 'pending' : 'invalid' };
  } catch (e) {
    return { name: file.name, digest: null, blocks: [], calendars: [], status: 'invalid', error: e.message };
  }
}

async function checkBatch(b, proofs) {
  const out = { ...b, rows: b.rows.length, computed: null, ok: false };
  if (!b.rows.length) {
    out.error = 'No rows for this batch in the file.';
  } else if (b.commits != null && b.rows.length !== b.commits) {
    out.error = `The file has ${b.rows.length} rows for this batch, the seal says ${b.commits}.`;
  }
  if (b.rows.length) {
    try {
      out.computed = await recomputeRoot(b.rows);
      out.ok = !out.error && out.computed === b.root;
    } catch (e) {
      out.error = e.message;
    }
  }
  out.proof = proofs.find((p) => p.digest === b.root) || null;
  return out;
}

function overallTimestamp(batches) {
  const total = batches.length;
  const proofs = batches.map((b) => b.proof).filter(Boolean);
  const valid = proofs.filter((p) => p.status !== 'invalid');
  const blocks = [...new Set(valid.flatMap((p) => p.blocks))];
  const calendars = [...new Set(valid.flatMap((p) => p.calendars))];
  let status;
  if (!proofs.length) status = 'none';
  else if (valid.length < proofs.length) status = 'invalid';
  else if (valid.length < total) status = 'partial';
  else if (valid.every((p) => p.status === 'bitcoin')) status = 'bitcoin';
  else status = 'pending';
  return { status, stamped: valid.length, total, blocks, calendars,
    confirmed: valid.filter((p) => p.status === 'bitcoin').length };
}

export async function verifyRecord(record, otsFiles = []) {
  const list = batchesOf(record);
  const proofs = otsFiles.map(readProof);
  const batches = await Promise.all(list.map((b) => checkBatch(b, proofs)));

  const rows = (record.commits || []).length;
  const covered = list.reduce((n, b) => n + b.rows.length, 0);
  let error;
  if (!list.length) error = 'This file has no seal.';
  else if (covered !== rows) error = `${rows - covered} commit row(s) belong to no seal batch.`;
  const seal = { ok: !error && batches.every((b) => b.ok), rows, batches: batches.length, error };

  const roots = new Set(list.map((b) => b.root));
  const unmatched = proofs.filter((p) => !p.digest || !roots.has(p.digest)).map((p) => p.name);
  return { batches, seal, timestamp: overallTimestamp(batches), unmatched };
}
