/**
 * verdict.js – the one-line answer at the top of the page: can this record
 * be trusted, and how far?
 *
 *   verdict(verification, pdfs) → { level: 'ok' | 'warn' | 'fail', title, checks: [{ ok, warn?, text }] }
 *
 *   fail  the rows don't match their seal, the roots printed in a PDF don't
 *         match its attached record, a proof is unreadable, or a signed PDF
 *         was changed after signing
 *   warn  sealed, but not (fully) timestamped
 *   ok    sealed and timestamped. The title adds "and signed by …" when a
 *         PDF's signature field is filled and covers the whole file.
 *
 * A signature is reported as the file states it (who, when); its certificate
 * is checked in Acrobat Reader, not here. The checks say so.
 */
const num = (n) => Number(n || 0).toLocaleString('en-GB');
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export function verdict(verification, pdfs = []) {
  const { seal, timestamp: ts } = verification;
  const roots = verification.batches.map((b) => b.root).sort().join();
  const checks = [];
  const fails = [];

  if (seal.ok) checks.push({ ok: true, text: `Sealed: all ${num(seal.rows)} commit rows match their ${seal.batches === 1 ? 'seal' : `${seal.batches} seals`}.` });
  else { checks.push({ ok: false, text: 'The commit rows don’t match their seal: the record was changed after it was sealed.' }); fails.push(1); }

  if (ts.status === 'bitcoin') checks.push({ ok: true, text: 'Timestamped: every seal is anchored in Bitcoin.' });
  else if (ts.status === 'pending') checks.push({ ok: true, text: `Timestamped: every seal has an OpenTimestamps proof${ts.confirmed ? ` (${ts.confirmed} of ${ts.total} confirmed in Bitcoin)` : ''}.` });
  else if (ts.status === 'invalid') { checks.push({ ok: false, text: 'A timestamp proof can’t be read.' }); fails.push(1); }
  else checks.push({ ok: false, warn: true, text: ts.status === 'partial' ? `Timestamped: only ${ts.stamped} of ${ts.total} seals have a proof.` : 'Not timestamped: no proofs came with this record.' });

  let signer = null;
  for (const p of pdfs) {
    const printed = [...p.roots].sort().join();
    if (!p.roots.length || printed !== roots) { checks.push({ ok: false, text: `${p.name}: the roots printed in it don’t match its attached record.` }); fails.push(1); }
    for (const sig of p.signatures) {
      if (!sig.signed) {
        checks.push({ ok: false, warn: true, text: `${p.name}: not signed yet.` });
      } else if (!sig.coversWholeFile) {
        checks.push({ ok: false, text: `${p.name}: changed after it was signed${sig.name ? ` by ${sig.name}` : ''}.` }); fails.push(1);
      } else {
        checks.push({ ok: true, text: `${p.name}: signed${sig.name ? ` by ${sig.name}` : ''}${sig.time ? ` on ${day(sig.time)}` : ''}, and unchanged since. Check the signer’s certificate in Adobe Acrobat Reader.` });
        signer = signer || sig.name || 'the referee';
      }
    }
  }

  if (fails.length) return { level: 'fail', title: 'Not verified', checks };
  if (ts.status !== 'pending' && ts.status !== 'bitcoin') return { level: 'warn', title: 'Sealed, but not fully timestamped', checks };
  return { level: 'ok', title: signer ? `Verified and signed by ${signer}` : 'Verified', checks };
}
