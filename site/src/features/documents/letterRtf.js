/**
 * letterRtf.js – the letter as an .rtf file: opens in Word, Pages, Google
 * Docs and LibreOffice, so a referee can change the wording before signing.
 *
 *   letterRtf({ text, referee, date }) → string
 *
 * Plain RTF, no library: paragraphs, the referee's block and the date.
 * Non-ASCII characters are written as \uN? escapes, so names keep their accents.
 */
const esc = (t) => String(t ?? '').replace(/[\\{}]/g, (c) => `\\${c}`)
  .replace(/[^\x00-\x7f]/gu, (c) => [...c].map((ch) => {
    const code = ch.codePointAt(0);
    if (code <= 0xffff) return `\\u${code > 32767 ? code - 65536 : code}?`;
    const hi = Math.floor((code - 0x10000) / 0x400) + 0xd800;
    const lo = ((code - 0x10000) % 0x400) + 0xdc00;
    return `\\u${hi - 65536}?\\u${lo - 65536}?`;
  }).join(''));

export function letterRtf({ text, referee, date = new Date() }) {
  const par = (t, style = '') => `{\\pard\\sa200${style} ${esc(t)}\\par}`;
  const head = [referee.name && `{\\pard\\b\\fs26 ${esc(referee.name)}\\par}`,
    ...[referee.title, referee.company, referee.email].filter(Boolean).map((t) => `{\\pard ${esc(t)}\\par}`)].filter(Boolean);
  const body = String(text || '').trim().split(/\n{2,}/).map((p) => par(p.replace(/\n/g, ' ')));
  const when = new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return [
    '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Helvetica;}}\\f0\\fs22',
    ...head,
    head.length ? '{\\pard\\sa300\\par}' : '',
    par(when),
    ...body,
    par('Sincerely,'),
    '{\\pard\\sa600\\par}',
    ...[referee.name, referee.title, referee.company].filter(Boolean).map((t) => `{\\pard ${esc(t)}\\par}`),
    '}',
  ].join('\n');
}
