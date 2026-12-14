// Run with: npm test   (Node's built-in test runner; WebCrypto is built into Node 20+)
//
// The demo (public/demo/) is a real v6 export from the local tool: one repo
// sealed in two batches, each with a pending .ots proof. test-fixtures/ holds
// a Bitcoin-confirmed proof for batch 1 (made with the official
// OpenTimestamps library) and an older v4 export with its single root.
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recomputeRoot, leafString } from './merkle.js';
import { parseOts } from './ots.js';
import { batchesOf, recordId, verifyRecord } from './verify.js';

const read = (path) => readFileSync(new URL(path, import.meta.url));
const record = JSON.parse(read('../../../public/demo/public.json'));
const ots = (name) => ({ name, bytes: new Uint8Array(read(`../../../public/demo/seals/${name}`)) });
const demoOts = [ots('repo-1-batch-1.ots'), ots('repo-1-batch-2.ots')];
const bitcoin1 = { name: 'bitcoin-batch-1.ots', bytes: new Uint8Array(read('../../../test-fixtures/bitcoin-batch-1.ots')) };

const v4 = JSON.parse(read('../../../test-fixtures/v4/public.json'));
const v4Ots = { name: 'root.ots', bytes: new Uint8Array(read('../../../test-fixtures/v4/root.ots')) };

test('leaf string matches the Python format', () => {
  assert.equal(leafString({ salt: 's', hash: 'h', date: 'd', files: 3, added: 10, removed: null, merge: true }), 's|h|d|3|10|-|1');
});

test('the demo is v6 with two batches, and every row belongs to one', () => {
  assert.equal(record.schema, 'commit-ledger-public/v6');
  const list = batchesOf(record);
  assert.equal(list.length, 2);
  assert.equal(list.reduce((n, b) => n + b.rows.length, 0), record.commits.length);
  for (const b of list) assert.equal(b.rows.length, b.commits);
});

test('each batch root recomputes from its own rows', async () => {
  for (const b of batchesOf(record)) assert.equal(await recomputeRoot(b.rows), b.root);
});

test('verifyRecord: sealed and timestamped (pending) with both proofs', async () => {
  const v = await verifyRecord(record, demoOts);
  assert.equal(v.seal.ok, true);
  assert.equal(v.seal.batches, 2);
  assert.equal(v.timestamp.status, 'pending');
  assert.equal(v.timestamp.stamped, 2);
  assert.deepEqual(v.unmatched, []);
  assert.ok(v.batches.every((b) => b.ok && b.proof));
});

test('proofs are matched by content, not by name', async () => {
  const swapped = [{ ...demoOts[0], name: 'b.ots' }, { ...demoOts[1], name: 'a.ots' }];
  const v = await verifyRecord(record, swapped);
  assert.equal(v.batches[0].proof.name, 'b.ots');
  assert.equal(v.batches[1].proof.name, 'a.ots');
});

test('changing one number in one row breaks only its batch', async () => {
  const lastOfBatch2 = record.commits.findLastIndex((c) => c.batch === 2);
  const tampered = { ...record, commits: record.commits.map((c, i) => (i === lastOfBatch2 ? { ...c, added: c.added + 1 } : c)) };
  const v = await verifyRecord(tampered, demoOts);
  assert.equal(v.seal.ok, false);
  assert.equal(v.batches[0].ok, true);
  assert.equal(v.batches[1].ok, false);
});

test('a dropped row is caught (count no longer matches the seal)', async () => {
  const fewer = { ...record, commits: record.commits.slice(1) };
  const v = await verifyRecord(fewer, demoOts);
  assert.equal(v.seal.ok, false);
  assert.match(v.batches[0].error, /rows for this batch/);
});

test('one proof missing: partial; no proofs: none', async () => {
  assert.equal((await verifyRecord(record, [demoOts[0]])).timestamp.status, 'partial');
  assert.equal((await verifyRecord(record, [])).timestamp.status, 'none');
});

test('a Bitcoin proof for batch 1 + pending batch 2: one of two confirmed', async () => {
  const p = parseOts(bitcoin1.bytes);
  assert.equal(p.digest, batchesOf(record)[0].root);
  assert.deepEqual(p.attestations.find((a) => a.kind === 'bitcoin'), { kind: 'bitcoin', height: 871234 });
  const v = await verifyRecord(record, [bitcoin1, demoOts[1]]);
  assert.equal(v.timestamp.status, 'pending');
  assert.equal(v.timestamp.confirmed, 1);
  assert.equal(v.batches[0].proof.status, 'bitcoin');
});

test('a proof from another record is reported, not used', async () => {
  const v = await verifyRecord(record, [...demoOts, v4Ots]);
  assert.deepEqual(v.unmatched, ['root.ots']);
  assert.equal(v.timestamp.status, 'pending');
});

test('rows that carry a precomputed leaf instead of salt + hash', async () => {
  const { leafOf } = await import('./merkle.js');
  const { toHex } = await import('../../core/hex.js');
  const leafOnly = await Promise.all(record.commits.map(async (c) => ({ date: c.date, repo: c.repo, batch: c.batch, leaf: toHex(await leafOf(c)) })));
  const v = await verifyRecord({ ...record, commits: leafOnly }, demoOts);
  assert.equal(v.seal.ok, true);
});

test('older v4 files: one root, one proof, read as a single batch', async () => {
  const v = await verifyRecord(v4, [v4Ots]);
  assert.equal(v.batches.length, 1);
  assert.equal(v.seal.ok, true);
  assert.equal(v.timestamp.status, 'pending');
  const bitcoinV4 = { name: 'bitcoin.ots', bytes: new Uint8Array(read('../../../test-fixtures/v4/bitcoin.ots')) };
  assert.equal((await verifyRecord(v4, [bitcoinV4])).timestamp.status, 'bitcoin');
});

test('recordId changes when a batch is added', () => {
  const one = { ...record, seal: { ...record.seal, batches: record.seal.batches.slice(0, 1) } };
  assert.notEqual(recordId(one), recordId(record));
});

test('garbage is rejected', () => {
  assert.throws(() => parseOts(new Uint8Array([1, 2, 3])), /OpenTimestamps|ends too early/);
});
