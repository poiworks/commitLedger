/**
 * letterPdf.js – the recommendation letter as a one- or two-page A4 PDF
 * (pdf-lib), with an empty signature field for the referee.
 *
 *   buildLetterPdf({ text, referee, details, record, recordBytes, otsFiles, verification, siteUrl, date }) → Uint8Array
 *
 * Layout: the referee's name, title, company and email at the top (as on
 * letterhead), the date, the letter, "Sincerely," and the signature field
 * with the referee's name under it. A footer on every page ties the letter
 * to the work record it refers to: the project, the numbers, the seal roots
 * and where to check them.
 *
 * If the text still has [placeholders], the pages carry a light "DRAFT"
 * mark, so an unfinished letter can't pass for a finished one.
 *
 * The letter carries the evidence it refers to (evidence.js): public.json and
 * the .ots proofs are attached, so dropping the letter on the site checks the
 * record, and the referee's signature covers them too.
 */
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { placeholders } from '../letter/prompt.js';
import { attachEvidence } from './evidence.js';
import { addSignatureField } from './signature.js';
import { pdfSafe, wrapLines } from './pdfText.js';

const A4 = [595.28, 841.89];
const M = 64;                      // margin
const INK = rgb(0.06, 0.11, 0.18);
const BODY = rgb(0.2, 0.25, 0.33);
const MUTED = rgb(0.39, 0.45, 0.55);
const BRAND = rgb(0.11, 0.31, 0.85);

const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** "Refers to the work record …" – the link between this letter and the verifiable record. */
export function recordReference({ record, details, verification, siteUrl }) {
  const s = record.summary || {};
  const batches = verification?.batches || [];
  const roots = batches.map((b) => b.root).join(', ');
  const first = s.firstCommit ? day(s.firstCommit) : '';
  const last = s.lastCommit ? day(s.lastCommit) : '';
  return `This letter refers to the work record "${record.project?.name || 'Work record'}"${details.name ? ` of ${details.name}` : ''}: `
    + `${Number(s.commits || 0).toLocaleString('en-GB')} commits from ${first} to ${last}, sealed in ${batches.length} batch${batches.length === 1 ? '' : 'es'} `
    + `(root${batches.length === 1 ? '' : 's'} ${roots}) and timestamped with OpenTimestamps. `
    + `The record and its proofs are attached to this PDF: to check them, drop this file on ${siteUrl}.`;
}

export async function buildLetterPdf({ text, referee, details, record, recordBytes, otsFiles, verification, view, siteUrl, date = new Date() }) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = A4[0] - 2 * M;
  const draft = placeholders(text).length > 0;
  const footer = pdfSafe(recordReference({ record, details, verification, siteUrl }));
  const footerLines = wrapLines(footer, width, (t) => regular.widthOfTextAtSize(t, 7.5));
  const bottom = M + footerLines.length * 10 + 18;      // body text stays above the footer

  pdf.setTitle(pdfSafe(`Recommendation for ${details.name || 'the candidate'}`));
  pdf.setAuthor(pdfSafe(referee.name || ''));
  pdf.setSubject(pdfSafe(`Recommendation letter · ${record.project?.name || ''}`));
  pdf.setCreator('commitLedger');
  pdf.setProducer('commitLedger (pdf-lib)');

  let page;
  let y;
  const newPage = () => {
    page = pdf.addPage(A4);
    y = A4[1] - M;
    if (draft) {
      page.drawText('DRAFT', { x: 150, y: 300, size: 110, font: bold, color: rgb(0.9, 0.92, 0.96), rotate: degrees(35) });
    }
  };
  const line = (str, { font = regular, size = 11, color = BODY, gap = 16 } = {}) => {
    if (y - gap < bottom) newPage();
    page.drawText(str, { x: M, y: y - size, size, font, color });
    y -= gap;
  };

  newPage();
  // Letterhead: the referee
  const head = [
    [referee.name, bold, 13, INK],
    [referee.title, regular, 10, BODY],
    [referee.company, regular, 10, BODY],
    [referee.email, regular, 10, BRAND],
  ].filter(([t]) => t && t.trim());
  for (const [t, font, size, color] of head) line(pdfSafe(t), { font, size, color, gap: size + 5 });
  if (head.length) {
    y -= 8;
    page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 0.6, color: rgb(0.85, 0.88, 0.92) });
    y -= 18;
  }
  line(pdfSafe(day(date)), { color: MUTED, size: 10, gap: 30 });

  // The letter
  const measure = (t) => regular.widthOfTextAtSize(t, 11);
  for (const l of wrapLines(pdfSafe(text.trim()), width, measure)) line(l);

  // Sign-off and the signature field
  y -= 10;
  if (y - 120 < bottom) newPage();
  line('Sincerely,', { gap: 14 });
  const box = { x: M, y: y - 62, width: 220, height: 56 };
  addSignatureField(pdf, page, box, { name: 'RefereeSignature', tooltip: `Signature of ${referee.name || 'the referee'}` });
  y = box.y - 8;
  for (const [t, font, size] of [[referee.name, bold, 11], [referee.title, regular, 10], [referee.company, regular, 10]]) {
    if (t && t.trim()) line(pdfSafe(t), { font, size, color: INK, gap: size + 4 });
  }

  // Footer on every page
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    let fy = M + (footerLines.length - 1) * 10;
    p.drawLine({ start: { x: M, y: fy + 14 }, end: { x: A4[0] - M, y: fy + 14 }, thickness: 0.5, color: rgb(0.88, 0.9, 0.93) });
    for (const fl of footerLines) {
      p.drawText(fl, { x: M, y: fy, size: 7.5, font: regular, color: MUTED });
      fy -= 10;
    }
    if (pages.length > 1) p.drawText(`${i + 1} / ${pages.length}`, { x: A4[0] - M - 20, y: M - 18, size: 7.5, font: regular, color: MUTED });
  });
  await attachEvidence(pdf, { recordBytes, record, otsFiles, verification, view, date });
  return pdf.save();
}
