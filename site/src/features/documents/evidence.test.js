// A commitLedger PDF carries its evidence: attach, read back, verify, and report signatures.
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFNumber, PDFString } from 'pdf-lib';
import { buildLetterPdf } from './letterPdf.js';
import { readEvidence } from './evidence.js';
import { verifyRecord } from '../verify/verify.js';

const read = (p) => new Uint8Array(readFileSync(new URL(p, import.meta.url)));
const recordBytes = read('../../../public/demo/public.json');
const record = JSON.parse(new TextDecoder().decode(recordBytes));
const otsFiles = ['repo-1-batch-1.ots', 'repo-1-batch-2.ots'].map((name) => ({ name, bytes: read(`../../../public/demo/seals/${name}`) }));
const stray = { name: 'other.ots', bytes: read('../../../test-fixtures/v4/root.ots') };
const referee = { kind: 'client', name: 'Priya Shah', title: 'Engineering Manager', company: 'Acme Fintech', email: '', relationship: '' };
const details = { name: 'Alex Morgan' };

async function letter() {
  const verification = await verifyRecord(record, [...otsFiles, stray]);
  return buildLetterPdf({ text: 'To whom it may concern,\n\nAlex was great.', referee, details, record, recordBytes,
    otsFiles: [...otsFiles, stray], verification, siteUrl: 'https://commitledger.dev', date: new Date('2026-12-14') });
}

test('the PDF carries public.json (byte for byte) and only the proofs of this record', async () => {
  const ev = await readEvidence(await letter());
  const json = ev.files.find((f) => f.name === 'public.json');
  assert.deepEqual(json.bytes, recordBytes);
  assert.deepEqual(ev.files.map((f) => f.name).sort(), ['public.json', 'repo-1-batch-1.ots', 'repo-1-batch-2.ots']);
  assert.deepEqual(ev.roots, record.seal.batches.map((b) => b.root));
});

test('what comes out of the PDF verifies like the export folder', async () => {
  const ev = await readEvidence(await letter());
  const rec = JSON.parse(new TextDecoder().decode(ev.files.find((f) => f.name === 'public.json').bytes));
  const v = await verifyRecord(rec, ev.files.filter((f) => f.name.endsWith('.ots')));
  assert.equal(v.seal.ok, true);
  assert.equal(v.timestamp.status, 'pending');
  assert.equal(v.timestamp.stamped, 2);
});

test('an unsigned PDF reports an empty signature field', async () => {
  const ev = await readEvidence(await letter());
  assert.deepEqual(ev.signatures, [{ field: 'RefereeSignature', signed: false }]);
});

/** Fill the signature field the way a signing tool does (minus the cryptography). */
async function fakeSign(bytes, { coverAll }) {
  let end = 0;
  for (let i = 0; i < 6; i += 1) {                     // ByteRange must point at the final length: iterate until stable
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    const field = pdf.getForm().acroForm.getAllFields()[0][0];
    const sig = pdf.context.obj({
      Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached',
      Name: PDFString.of('Priya Shah'), M: PDFString.of('D:20261215093000Z'),
      ByteRange: [0, 100, 200, PDFNumber.of(Math.max(end - 200 - (coverAll ? 0 : 50), 0))],
    });
    field.dict.set(PDFName.of('V'), pdf.context.register(sig));
    const out = await pdf.save({ useObjectStreams: false });   // plain objects: the length settles
    if (out.length === end) return out;
    end = out.length;
  }
  throw new Error('did not settle');
}

test('a signed PDF: who, when, and whether the signature covers the whole file', async () => {
  const signed = await readEvidence(await fakeSign(await letter(), { coverAll: true }));
  assert.equal(signed.signatures[0].signed, true);
  assert.equal(signed.signatures[0].name, 'Priya Shah');
  assert.equal(signed.signatures[0].time, '2026-12-15T09:30:00');
  assert.equal(signed.signatures[0].coversWholeFile, true);
  const edited = await readEvidence(await fakeSign(await letter(), { coverAll: false }));
  assert.equal(edited.signatures[0].coversWholeFile, false);
});

test('a changed number in the attached record fails the seal', async () => {
  const ev = await readEvidence(await letter());
  const rec = JSON.parse(new TextDecoder().decode(ev.files.find((f) => f.name === 'public.json').bytes));
  rec.commits[3].added += 1;
  const v = await verifyRecord(rec, ev.files.filter((f) => f.name.endsWith('.ots')));
  assert.equal(v.seal.ok, false);
});

test('an ordinary PDF: no evidence, no signatures, no error', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const ev = await readEvidence(await pdf.save());
  assert.deepEqual(ev.files, []);
  assert.deepEqual(ev.signatures, []);
  assert.deepEqual(ev.roots, []);
});
