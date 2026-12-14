import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verdict } from './verdict.js';

const v = (over = {}) => ({
  seal: { ok: true, rows: 2025, batches: 2 },
  timestamp: { status: 'pending', stamped: 2, total: 2, confirmed: 0 },
  batches: [{ root: 'aa' }, { root: 'bb' }],
  ...over,
});
const pdf = (sig, roots = ['bb', 'aa']) => ({ name: 'record.pdf', roots, signatures: sig ? [sig] : [] });

test('sealed + timestamped = Verified', () => {
  assert.equal(verdict(v()).title, 'Verified');
  assert.equal(verdict(v()).level, 'ok');
});

test('signed and unchanged since = Verified and signed by …', () => {
  const r = verdict(v(), [pdf({ field: 'F', signed: true, name: 'Priya Shah', time: '2026-12-15T09:30:00', coversWholeFile: true })]);
  assert.equal(r.title, 'Verified and signed by Priya Shah');
  assert.ok(r.checks.some((c) => /Acrobat/.test(c.text)));
});

test('unsigned PDF: still Verified, with a "not signed yet" note', () => {
  const r = verdict(v(), [pdf({ field: 'F', signed: false })]);
  assert.equal(r.title, 'Verified');
  assert.ok(r.checks.some((c) => c.warn && /not signed yet/.test(c.text)));
});

test('anything wrong = Not verified', () => {
  assert.equal(verdict(v({ seal: { ok: false, rows: 1, batches: 1 } })).level, 'fail');
  assert.equal(verdict(v(), [pdf(null, ['aa'])]).level, 'fail');                       // printed roots don't match
  assert.equal(verdict(v(), [pdf({ field: 'F', signed: true, coversWholeFile: false })]).level, 'fail');
  assert.equal(verdict(v({ timestamp: { status: 'invalid', stamped: 0, total: 2 } })).level, 'fail');
});

test('missing proofs = a warning, not a pass', () => {
  assert.equal(verdict(v({ timestamp: { status: 'partial', stamped: 1, total: 2 } })).level, 'warn');
  assert.equal(verdict(v({ timestamp: { status: 'none', stamped: 0, total: 2 } })).level, 'warn');
});
