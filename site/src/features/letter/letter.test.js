// The letter's facts and prompt, the template, placeholders, and the letter PDF
// (built in Node with pdf-lib, then read back to check the signature field).
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName } from 'pdf-lib';
import { letterFacts, letterPrompt, placeholders, templateLetter } from './prompt.js';
import { buildLetterPdf, recordReference } from '../documents/letterPdf.js';
import { letterRtf } from '../documents/letterRtf.js';
import { pdfSafe, wrapLines } from '../documents/pdfText.js';
import { verifyRecord } from '../verify/verify.js';

const record = JSON.parse(readFileSync(new URL('../../../public/demo/public.json', import.meta.url)));
const details = { name: 'Alex Morgan', role: 'Senior Software Engineer', employer: 'Northwind Consulting', start: '2021-06', end: '2023-11', about: 'Backend engineer.' };
const letter = {
  referee: { kind: 'client', name: 'Priya Shah', title: 'Engineering Manager', company: 'Acme Fintech', email: 'priya@example.com', relationship: 'My manager 2022–2023' },
  emphasis: 'Owning the invoicing rewrite', text: '', generatedAt: null,
};

test('facts: only public material, with the referee and what to emphasise', () => {
  const facts = letterFacts(record, details, letter);
  const all = JSON.stringify(facts);
  assert.match(all, /Priya Shah, Engineering Manager, Acme Fintech/);
  assert.match(all, /2,025 commits/);
  assert.match(all, /Owning the invoicing rewrite/);
  assert.match(all, /Rebuilt invoice generation/);                // a timeline note
  for (const c of record.commits.slice(0, 50)) {
    if (c.hash) assert.ok(!all.includes(c.hash), 'no commit hashes');
    if (c.salt) assert.ok(!all.includes(c.salt), 'no salts');
  }
});

test('relationship wording follows the referee choice', () => {
  const line = (kind) => letterFacts(record, details, { ...letter, referee: { ...letter.referee, kind } }).find((f) => f.label === 'Relationship').text;
  assert.match(line('client'), /client where the candidate worked/);
  assert.match(line('client'), /employed by Northwind Consulting/);
  assert.match(line('employer'), /own employer, Acme Fintech, which placed the candidate/);
  assert.match(line('colleague'), /worked alongside them/);
});

test('prompt: facts only, placeholders for the rest, no sign-off', () => {
  const { system, user } = letterPrompt(letterFacts(record, details, letter), letter);
  assert.match(system, /ONLY the facts/);
  assert.match(system, /square brackets/);
  assert.match(system, /first person as the referee, Priya Shah/);
  assert.match(user, /^Facts:\n- Candidate: Alex Morgan/);
});

test('template and placeholders', () => {
  const t = templateLetter(record, details, letter);
  assert.match(t, /^To whom it may concern,/);
  assert.match(t, /2,025 commits/);
  assert.ok(placeholders(t).length >= 3);
  assert.deepEqual(placeholders('No gaps here.'), []);
  assert.deepEqual(placeholders('A [one] and [two].'), ['[one]', '[two]']);
  assert.deepEqual(placeholders("[An example of [name]'s work]"), ['[name]']);
});

test('template without a name: placeholders never nest, and repeat for "Replace all"', () => {
  const t = templateLetter(record, { ...details, name: '' }, letter);
  assert.ok(!/\[[^\]]*\[/.test(t), 'no placeholder inside another');
  const ph = placeholders(t);
  assert.ok(ph.filter((x) => x === '[candidate’s first name]').length >= 2);
  const filled = t.split('[candidate’s first name]').join('Alex').split('[candidate’s name]').join('Alex Morgan');
  assert.ok(!placeholders(filled).some((x) => /candidate/.test(x)));
});

test('pdfSafe and wrapLines', () => {
  assert.equal(pdfSafe('José – “quote” −12 → ★'), 'José – “quote” -12 -> *');
  assert.equal(pdfSafe('東京'), '??');
  const measure = (t) => t.length * 5;
  const lines = wrapLines('one two three four five\n\nsix', 50, measure);
  assert.deepEqual(lines, ['one two', 'three four', 'five', '', 'six']);
  assert.ok(wrapLines('x'.repeat(40), 50, measure).every((l) => measure(l) <= 50));
});

async function letterBytes(text) {
  const verification = await verifyRecord(record, []);
  return buildLetterPdf({ text, referee: letter.referee, details, record, verification, siteUrl: 'https://commitledger.dev', date: new Date('2026-12-14') });
}

test('letter PDF has one empty signature field and the record reference', async () => {
  const bytes = await letterBytes('To whom it may concern,\n\nAlex was great.\n\nI recommend Alex.');
  const pdf = await PDFDocument.load(bytes);
  const acro = pdf.catalog.lookup(PDFName.of('AcroForm'));
  const fields = acro.lookup(PDFName.of('Fields')).asArray().map((ref) => pdf.context.lookup(ref));
  assert.equal(fields.length, 1);
  assert.equal(fields[0].get(PDFName.of('FT')).toString(), '/Sig');
  assert.equal(fields[0].get(PDFName.of('V')), undefined, 'not signed yet');
  assert.equal(pdf.getTitle(), 'Recommendation for Alex Morgan');
  assert.equal(pdf.getAuthor(), 'Priya Shah');
});

test('a long letter flows onto a second page', async () => {
  const long = Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1}. ${'Alex did careful, thorough work on invoicing. '.repeat(4)}`).join('\n\n');
  const pdf = await PDFDocument.load(await letterBytes(long));
  assert.ok(pdf.getPageCount() >= 2);
});

test('the footer ties the letter to the seal roots', async () => {
  const verification = await verifyRecord(record, []);
  const ref = recordReference({ record, details, verification, siteUrl: 'https://commitledger.dev' });
  assert.match(ref, /B2B billing platform/);
  assert.match(ref, /sealed in 2 batches/);
  assert.ok(ref.includes(record.seal.batches[0].root.slice(0, 12)));
});

test('rtf: escapes braces and keeps accents', () => {
  const rtf = letterRtf({ text: 'Hi {there}\n\nJosé', referee: letter.referee, date: new Date('2026-12-14') });
  assert.ok(rtf.startsWith('{\\rtf1'));
  assert.ok(rtf.includes('Hi \\{there\\}'));
  assert.ok(rtf.includes('Jos\\u233?'));
  assert.ok(rtf.trim().endsWith('}'));
});
