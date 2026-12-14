/**
 * recordPdf.js – the work record as an A4 PDF: one project, ready to sign.
 *
 *   buildRecordPdf({ record, recordBytes, otsFiles, verification, details, referee, charts, siteUrl, date }) → Uint8Array
 *   charts: [{ title, description, svg: SVGElement }] – the charts as they are
 *           on the page (DocumentsPanel collects them), so hidden charts and
 *           your titles, descriptions and colours carry over.
 *
 * Pages:
 *   1  project, your details, the headline numbers, and the verification:
 *      every seal batch with its root and timestamp, and how to check it
 *   2+ the charts (drawn as vectors by svg2pdf, so they stay sharp), the
 *      notes per period, highlights
 *   …  "Referee confirmation": a short statement, the referee's name, title
 *      and company, and a real signature field
 *
 * jsPDF draws the pages; pdf-lib then adds the signature field (jsPDF can't
 * make /Sig fields) and attaches the evidence: public.json and the .ots
 * proofs (evidence.js). Dropping this PDF on the site checks it, and the
 * referee's signature covers the attachments too. The libraries are loaded
 * only when you click Download.
 */
import { jsPDF } from 'jspdf';
import 'svg2pdf.js';
import { PDFDocument } from 'pdf-lib';
import { monthLabel } from '../profile/details.js';
import { attachEvidence } from './evidence.js';
import { addSignatureField } from './signature.js';
import { pdfSafe, shortRoot } from './pdfText.js';

const W = 595.28;
const H = 841.89;
const M = 48;
const CW = W - 2 * M;           // content width
const FOOT = 40;                // space kept for the footer
const C = {
  ink: [15, 27, 45], body: [51, 65, 85], muted: [100, 116, 139], line: [226, 232, 240],
  brand: [29, 78, 216], brandSoft: [239, 245, 255], ok: [21, 128, 61], warn: [161, 98, 7], err: [185, 28, 28],
};

const num = (n) => Number(n || 0).toLocaleString('en-GB');
const compact = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : num(n));
const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const month = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

const SEAL_TEXT = (v) => (v.seal.ok
  ? `All ${num(v.seal.rows)} commit rows, in ${v.seal.batches} seal batch${v.seal.batches === 1 ? '' : 'es'}, recompute to their sealed roots.`
  : v.seal.error || 'Some rows don’t match their sealed root.');
const STAMP_TEXT = {
  bitcoin: 'Every batch is anchored in Bitcoin through OpenTimestamps.',
  pending: 'Every batch was sent to OpenTimestamps calendars when it was sealed; Bitcoin confirmation follows.',
  partial: 'Some batches have no timestamp proof with this record.',
  none: 'No timestamp proofs were provided with this record.',
  invalid: 'A timestamp proof could not be read.',
};

/**
 * A copy of a chart's <svg> that svg2pdf scales instead of cropping: a viewBox
 * of its on-screen size, and fonts mapped to the ones every PDF reader has
 * (Helvetica; Courier for the monospace file-name words, through svg2pdf's
 * generic aliases, which match any weight).
 */
function printable(svg) {
  const { width, height } = svg.getBoundingClientRect();
  const copy = svg.cloneNode(true);
  if (!copy.getAttribute('viewBox')) copy.setAttribute('viewBox', `0 0 ${width} ${height}`);
  copy.setAttribute('width', width);
  copy.setAttribute('height', height);
  for (const el of copy.querySelectorAll('text, tspan, g')) {
    // PDF fonts come in normal and bold only; a weight like 500 would fall back to Times.
    const weight = el.getAttribute('font-weight') || el.style.fontWeight;
    if (weight) {
      const bold = weight === 'bold' || weight === 'bolder' || Number(weight) >= 600;
      el.setAttribute('font-weight', bold ? 'bold' : 'normal');
      if (el.style.fontWeight) el.style.fontWeight = bold ? 'bold' : 'normal';
    }
    const family = `${el.getAttribute('font-family') || ''} ${el.style.fontFamily || ''} ${el.style.font || ''}`.toLowerCase();
    if (!family.trim()) continue;
    const pdfFont = /mono|courier|consolas|menlo/.test(family) ? 'monospace' : 'sans-serif';   // svg2pdf's aliases: Courier, Helvetica
    el.setAttribute('font-family', pdfFont);
    if (el.style.fontFamily || el.style.font) el.style.fontFamily = pdfFont;
  }
  return { copy, width, height };
}

export async function buildRecordPdf({ record, recordBytes, otsFiles, verification, view, details, referee, charts, siteUrl, date = new Date() }) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const s = record.summary || {};
  const project = record.project?.name || 'Work record';
  let y = M;

  const color = (c) => doc.setTextColor(...c);
  const font = (style, size) => { doc.setFont('helvetica', style); doc.setFontSize(size); };
  const space = (h) => { if (y + h > H - M - FOOT) { doc.addPage(); y = M; } };
  /** Wrapped paragraph; returns its height. */
  const para = (text, { size = 10, style = 'normal', c = C.body, width = CW, x = M, gap = 1.45 } = {}) => {
    font(style, size);
    color(c);
    const lines = doc.splitTextToSize(pdfSafe(text), width);
    for (const l of lines) {
      space(size * gap);
      doc.text(l, x, y + size);
      y += size * gap;
    }
  };
  const heading = (text) => {
    space(40);
    y += 10;
    font('bold', 14);
    color(C.ink);
    doc.text(pdfSafe(text), M, y + 14);
    y += 22;
  };
  const dot = (c, x, yy) => { doc.setFillColor(...c); doc.circle(x, yy, 3, 'F'); };

  doc.setProperties({
    title: pdfSafe(`${project} · work record${details.name ? ` · ${details.name}` : ''}`),
    subject: 'Proof of work: a sealed, timestamped record of commits',
    author: pdfSafe(details.name || ''),
    creator: 'commitLedger',
  });

  // ── Page 1: who, what, how much ─────────────────────────────────────────
  doc.setFillColor(...C.brandSoft);
  doc.rect(0, 0, W, 6, 'F');
  font('bold', 8.5);
  color(C.brand);
  doc.text('PROOF OF WORK  ·  WORK RECORD', M, y + 8);
  y += 18;
  para(project, { size: 22, style: 'bold', c: C.ink, gap: 1.2 });
  if (record.project?.description) para(record.project.description, { size: 11, c: C.brand });
  y += 10;

  if (details.name) para(details.name, { size: 15, style: 'bold', c: C.ink, gap: 1.3 });
  const roleLine = [details.role, details.employer && `at ${details.employer}`].filter(Boolean).join(' ');
  const period = [monthLabel(details.start), monthLabel(details.end)].filter(Boolean).join(' – ');
  for (const t of [roleLine, [period, details.location].filter(Boolean).join('  ·  '), [details.email, details.link].filter(Boolean).join('  ·  ')]) {
    if (t) para(t, { size: 10 });
  }
  if (details.about) { y += 4; para(details.about, { size: 10 }); }
  y += 14;

  // Headline numbers
  const tiles = [
    ['Commits', num(s.commits), `${num(s.repos)} repo${s.repos === 1 ? '' : 's'}`],
    ['Period', `${month(s.firstCommit)} – ${month(s.lastCommit)}`, ''],
    s.tickets != null && ['Tickets', num(s.tickets), 'worked on'],
    ['Files changed', compact(s.filesChanged), 'across all commits'],
    ['Lines', `+${compact(s.linesAdded)}`, `-${compact(s.linesRemoved)} removed`],
  ].filter(Boolean);
  const tw = (CW - (tiles.length - 1) * 8) / tiles.length;
  space(58);
  tiles.forEach(([label, value, sub], i) => {
    const x = M + i * (tw + 8);
    doc.setDrawColor(...C.line);
    doc.roundedRect(x, y, tw, 52, 4, 4, 'S');
    font('bold', 7.5); color(C.muted); doc.text(label.toUpperCase(), x + 8, y + 13);
    font('bold', value.length > 12 ? 10 : 15); color(C.ink); doc.text(pdfSafe(value), x + 8, y + 32);
    if (sub) { font('normal', 7.5); color(C.muted); doc.text(pdfSafe(sub), x + 8, y + 45); }
  });
  y += 66;

  // Verification
  heading('Verification');
  const ts = verification.timestamp;
  const rows = [
    [C.brand, 'Self-reported', 'Collected by the person from their own Bitbucket / GitHub history.'],
    [verification.seal.ok ? C.ok : C.err, verification.seal.ok ? 'Sealed' : 'Seal does not match', SEAL_TEXT(verification)],
    [ts.status === 'bitcoin' ? C.ok : ts.status === 'pending' ? C.brand : C.warn,
      ts.status === 'bitcoin' ? 'Timestamped in Bitcoin' : ts.status === 'pending' ? 'Timestamped (pending)' : 'Timestamp incomplete',
      STAMP_TEXT[ts.status] || ''],
  ];
  for (const [c, title, text] of rows) {
    space(30);
    dot(c, M + 4, y + 6);
    font('bold', 10); color(C.ink); doc.text(title, M + 14, y + 9);
    y += 13;
    para(text, { size: 9, x: M + 14, width: CW - 14 });
    y += 4;
  }

  // One row per seal batch
  y += 4;
  const cols = [[M, 'Seal batch'], [M + 120, 'Commits'], [M + 172, 'Covers'], [M + 300, 'Sealed'], [M + 370, 'Root'], [M + 452, 'Timestamp']];
  space(30);
  font('bold', 7.5); color(C.muted);
  for (const [x, t] of cols) doc.text(t.toUpperCase(), x, y + 8);
  y += 13;
  for (const b of verification.batches) {
    space(16);
    doc.setDrawColor(...C.line); doc.line(M, y, M + CW, y);
    font('normal', 8.5); color(C.body);
    const proof = !b.proof ? 'none' : b.proof.status === 'bitcoin' ? `Bitcoin ${b.proof.blocks.join(', ')}` : b.proof.status;
    const cells = [b.repo ? `${b.repo} · batch ${b.batch}` : 'All commits', num(b.rows), `${day(b.firstCommit)} – ${day(b.lastCommit)}`,
      day(b.createdAt), `${shortRoot(b.root)}${b.ok ? '' : ' (no match)'}`, proof];
    cells.forEach((t, i) => doc.text(pdfSafe(t), cols[i][0], y + 11));
    y += 16;
  }
  y += 8;
  // The full roots, so they can be matched exactly (the table shows the start of each)
  y += 2;
  font('bold', 7.5); color(C.muted); space(12); doc.text('SEAL ROOTS', M, y + 8); y += 12;
  for (const b of verification.batches) {
    space(12);
    doc.setFont('courier', 'normal'); doc.setFontSize(7.5); color(C.body);
    doc.text(pdfSafe(`${b.repo ? `${b.repo} #${b.batch}` : 'all'}  ${b.root}`), M, y + 8);
    y += 11;
  }
  y += 6;
  para(`How to check: this PDF carries its own evidence. The record (public.json) and the timestamp proof of every batch are attached to it. `
    + `Drop this file on ${siteUrl}: every row is hashed again in the browser and compared with the roots above, and each proof shows when its batch was sealed. `
    + 'Once signed, the signature covers the attachments too.', { size: 8.5, c: C.muted });

  // ── Charts ──────────────────────────────────────────────────────────────
  for (const chart of charts) {
    const { copy, width, height } = printable(chart.svg);
    const h = Math.min(CW * (height / Math.max(width, 1)), H - 2 * M - FOOT - 70);
    const w = h < CW * (height / Math.max(width, 1)) ? h * (width / height) : CW;    // very tall charts: keep the shape
    space(h + 60);
    y += 12;
    para(chart.title, { size: 13, style: 'bold', c: C.ink, gap: 1.3 });
    if (chart.description) para(chart.description, { size: 9, c: C.body });
    y += 6;
    await doc.svg(copy, { x: M, y, width: w, height: h });
    y += h + 8;
  }

  // ── Notes per period and highlights ─────────────────────────────────────
  const notes = (record.timeline || []).filter((t) => t.note && t.note.trim());
  if (notes.length) {
    heading('In their words, by period');
    for (const t of notes) {
      space(30);
      font('bold', 9.5); color(C.ink); doc.text(pdfSafe(t.label), M, y + 10);
      const before = y;
      para(t.note, { size: 9.5, x: M + 92, width: CW - 92 });
      y = Math.max(y, before + 14) + 4;
    }
  }
  if ((record.highlights || []).length) {
    heading('Highlights');
    for (const h of record.highlights) {
      para(`${h.title}${h.from ? `  (${[h.from, h.to].filter(Boolean).join(' – ')})` : ''}`, { size: 10, style: 'bold', c: C.ink });
      if (h.description) para(h.description, { size: 9.5 });
      y += 4;
    }
  }

  // ── Referee confirmation ────────────────────────────────────────────────
  space(250);
  heading('Referee confirmation');
  const who = details.name || 'the person named above';
  const kind = referee.kind === 'employer' ? 'while placed with a client by' : referee.kind === 'colleague' ? 'alongside me at' : 'with us at';
  para(`I confirm that ${who} worked on ${project} ${kind} ${referee.company || '____________________'}`
    + `${period ? ` (${period})` : ''}, and that this record reflects the work I know them to have done.`, { size: 10 });
  y += 10;
  const fields = [['Name', referee.name], ['Title', referee.title], ['Company', referee.company], ['Email', referee.email], ['Date', '']];
  for (const [label, value] of fields) {
    space(20);
    font('normal', 8.5); color(C.muted); doc.text(label, M, y + 12);
    doc.setDrawColor(...C.line); doc.line(M + 60, y + 15, M + 300, y + 15);
    if (value) { font('normal', 10); color(C.ink); doc.text(pdfSafe(value), M + 64, y + 12); }
    y += 22;
  }
  y += 8;
  const sig = { page: doc.getNumberOfPages(), x: M, y, width: 240, height: 60 };
  y += 70;

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...C.line); doc.line(M, H - M + 6, W - M, H - M + 6);
    font('normal', 7.5); color(C.muted);
    doc.text(pdfSafe(`${details.name ? `${details.name}  ·  ` : ''}${project}  ·  Proof of work generated ${day(date)}  ·  Check it: drop this PDF on ${siteUrl}`), M, H - M + 18);
    doc.text(`${i} / ${pages}`, W - M, H - M + 18, { align: 'right' });
  }

  // pdf-lib: the signature field (PDF y runs bottom-up)
  const out = await PDFDocument.load(doc.output('arraybuffer'));
  const page = out.getPage(sig.page - 1);
  addSignatureField(out, page, { x: sig.x, y: H - sig.y - sig.height, width: sig.width, height: sig.height },
    { name: 'RefereeConfirmation', tooltip: `Signature of ${referee.name || 'the referee'}` });
  await attachEvidence(out, { recordBytes, record, otsFiles, verification, view, date });
  return out.save();
}
