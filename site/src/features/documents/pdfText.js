/**
 * pdfText.js – text helpers shared by both PDFs.
 *
 *   pdfSafe(text)                 text the standard PDF fonts can draw
 *   wrapLines(text, width, measure) → [line]   (measure(str) → width in points)
 *   slug(text)                    'Payments API' → 'payments-api' (file names)
 *   shortRoot(hex)                '1ab915413657…'
 *
 * Both PDFs use Helvetica, which every PDF reader has built in, so nothing is
 * embedded and the files stay small. It covers Western European text
 * (Windows-1252); other characters become their nearest ASCII form, or "?".
 */
const WIN1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const REPLACE = { '−': '-', '→': '->', '←': '<-', '★': '*', '✓': 'v', '✗': 'x', ' ': ' ', ' ': ' ', ' ': ' ', '≈': '~' };

export function pdfSafe(text) {
  let out = '';
  for (const ch of String(text ?? '').normalize('NFC')) {
    const code = ch.codePointAt(0);
    if (ch === '\n' || ch === '\t' || (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WIN1252_EXTRA.includes(ch)) out += ch;
    else if (REPLACE[ch]) out += REPLACE[ch];
    else {
      const plain = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
      out += /^[\x20-\x7e]$/.test(plain) ? plain : '?';
    }
  }
  return out;
}

/** Greedy word wrap. Keeps explicit line breaks; very long words are split. */
export function wrapLines(text, width, measure) {
  const lines = [];
  for (const raw of String(text ?? '').split('\n')) {
    const words = raw.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let line = '';
    for (let word of words) {
      while (measure(word) > width && word.length > 1) {        // a URL or hash wider than the page
        let cut = word.length - 1;
        while (cut > 1 && measure(word.slice(0, cut)) > width) cut -= 1;
        if (line) { lines.push(line); line = ''; }
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const next = line ? `${line} ${word}` : word;
      if (measure(next) <= width) line = next;
      else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}

export const slug = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'record';

export const shortRoot = (hex) => (hex ? `${hex.slice(0, 12)}…` : '');
