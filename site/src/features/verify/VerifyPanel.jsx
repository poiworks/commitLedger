/**
 * VerifyPanel.jsx – the three badges, one line per seal batch, and details.
 *
 *   Self-reported  always: the person collected these commits themselves
 *   Sealed         every batch's root, recomputed in this browser, matches the published one
 *   Timestamped    every batch has a .ots proof for its root (pending → confirmed in Bitcoin)
 *
 * A batch is one repo's commits sealed in one run of the local tool. Commits
 * collected months later get their own batch with its own, later timestamp,
 * so older work keeps its older proof.
 *
 * When the record came out of a commitLedger PDF, PdfCheck adds what can be
 * said about that PDF: the roots printed in it match the attached record (or
 * not), and for each signature field: signed or not, by whom, when, and
 * whether anything was appended after signing. The certificate itself is
 * checked in Acrobat Reader – the panel says so rather than pretend.
 */
import { useState } from 'react';
import Icon from '../../core/Icon.jsx';
import { day, num } from '../../core/format.js';
import { useRecord } from '../../state/RecordContext.jsx';

const TONES = {
  ok: 'border-ok/25 bg-ok-soft text-ok',
  info: 'border-brand-200 bg-brand-50 text-brand-800',
  warn: 'border-warn/25 bg-warn-soft text-warn',
  err: 'border-err/25 bg-err-soft text-err',
};

function Badge({ tone, icon, title, text }) {
  return (
    <div className={`flex gap-3 rounded-xl border p-4 ${TONES[tone]}`}>
      <Icon name={icon} className="mt-0.5 size-5 shrink-0" />
      <div>
        <p className="font-bold">{title}</p>
        <p className="mt-0.5 text-sm text-body">{text}</p>
      </div>
    </div>
  );
}

const batches = (n) => `${num(n)} seal batch${n === 1 ? '' : 'es'}`;

function sealBadge(seal) {
  if (seal.ok) {
    return { tone: 'ok', icon: 'shield', title: 'Sealed',
      text: `All ${num(seal.rows)} commit rows, in ${batches(seal.batches)}, recompute in your browser to the sealed roots.` };
  }
  if (seal.error) return { tone: 'err', icon: 'alert', title: 'Seal not checked', text: seal.error };
  return { tone: 'err', icon: 'alert', title: 'Seal does not match',
    text: 'Some rows in this file don’t produce their published root (see the batches below). The file was changed after sealing.' };
}

function stampBadge(ts) {
  const when = 'Bitcoin confirmation follows within hours; running “ots upgrade” on the .ots files adds it (see the tool’s README).';
  switch (ts.status) {
    case 'none':
      return { tone: 'warn', icon: 'clock', title: 'No timestamp',
        text: 'Add the .ots files from the export’s seals/ folder to check when each batch was sealed.' };
    case 'invalid':
      return { tone: 'err', icon: 'alert', title: 'Timestamp unreadable', text: 'A .ots file for this record could not be read (see the batches below).' };
    case 'partial':
      return { tone: 'warn', icon: 'clock', title: `Timestamped: ${ts.stamped} of ${ts.total}`,
        text: 'Some batches have no proof here. Add the missing .ots files from seals/.' };
    case 'bitcoin':
      return { tone: 'ok', icon: 'clock', title: 'Timestamped in Bitcoin',
        text: `Every batch’s proof is anchored in Bitcoin block${ts.blocks.length === 1 ? '' : 's'} ${ts.blocks.map(num).join(', ')}. `
          + 'To confirm that against the blockchain itself, drop a .ots file on opentimestamps.org.' };
    default:
      return { tone: 'info', icon: 'clock', title: ts.confirmed ? `Timestamped: ${ts.confirmed} of ${ts.total} in Bitcoin` : 'Timestamped (pending)',
        text: `Each batch was sent to OpenTimestamps calendars when it was sealed. ${when}` };
  }
}

function proofCell(b) {
  const p = b.proof;
  if (!p) return <span className="text-warn">No .ots file</span>;
  if (p.status === 'invalid') return <span className="text-err">Unreadable</span>;
  if (p.status === 'bitcoin') return <span className="text-ok">✓ Bitcoin block {p.blocks.map(num).join(', ')}</span>;
  return <span className="text-brand-800">✓ Pending{b.timestampCreatedAt ? ` · ${day(b.timestampCreatedAt)}` : ''}</span>;
}

/** One row per batch: what it covers, whether its root matches, and its proof. */
function BatchTable({ list }) {
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-muted">
          <tr className="border-b border-line">
            <th className="py-2 pr-4 font-bold">Seal batch</th>
            <th className="py-2 pr-4 text-right font-bold">Commits</th>
            <th className="py-2 pr-4 font-bold">Covers</th>
            <th className="py-2 pr-4 font-bold">Sealed</th>
            <th className="py-2 pr-4 font-bold">Root</th>
            <th className="py-2 font-bold">Timestamp</th>
          </tr>
        </thead>
        <tbody>
          {list.map((b) => (
            <tr key={b.key} className="border-b border-line/70">
              <td className="py-2 pr-4 font-bold text-ink">{b.repo ? `${b.repo} · batch ${b.batch}` : 'All commits'}</td>
              <td className="py-2 pr-4 text-right tabular-nums">{num(b.rows)}</td>
              <td className="py-2 pr-4">{day(b.firstCommit)} – {day(b.lastCommit)}</td>
              <td className="py-2 pr-4">{b.createdAt ? day(b.createdAt) : '–'}</td>
              <td className="py-2 pr-4">{b.ok ? <span className="text-ok">✓ Matches</span> : <span className="text-err">✗ {b.error || 'Does not match'}</span>}</td>
              <td className="py-2">{proofCell(b)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const sameRoots = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

function Line({ ok, warn, children }) {
  const tone = ok ? 'text-ok' : warn ? 'text-warn' : 'text-err';
  return <li className="flex gap-2"><span className={`font-bold ${tone}`}>{ok ? '✓' : warn ? '•' : '✗'}</span><span>{children}</span></li>;
}

/** What can be said about the PDF(s) the record came from. */
function PdfCheck({ pdfs, batches }) {
  if (!pdfs?.length) return null;
  const roots = batches.map((b) => b.root);
  return (
    <div className="mt-5 grid gap-3">
      {pdfs.map((p) => {
        const proofs = p.attached.filter((n) => !/\.json$/i.test(n)).length;
        const printedOk = p.roots.length > 0 && sameRoots(p.roots, roots);
        return (
          <div key={p.name} className="rounded-xl border border-line bg-subtle p-4 text-sm">
            <p className="flex items-center gap-2 font-bold text-ink"><Icon name="file" className="size-4" /> Checked from {p.name}</p>
            <ul className="mt-2 grid gap-1.5 text-body">
              <Line ok>The record and {proofs} timestamp proof{proofs === 1 ? '' : 's'} are attached inside this PDF, and were checked above.</Line>
              <Line ok={printedOk}>
                {printedOk ? 'The seal roots printed in this PDF are the roots of its attached record.'
                  : 'The seal roots printed in this PDF don’t match its attached record.'}
              </Line>
              {p.signatures.length === 0 && <Line warn>This PDF has no signature field.</Line>}
              {p.signatures.map((sig) => (sig.signed ? (
                <div key={sig.field} className="contents">
                  <Line ok>Signed{sig.name ? ` by ${sig.name}` : ''}{sig.time ? ` on ${when(sig.time)}` : ''}{sig.reason ? ` (“${sig.reason}”)` : ''}.</Line>
                  <Line ok={sig.coversWholeFile}>
                    {sig.coversWholeFile ? 'Nothing was added to the file after it was signed, so the signature covers the attached record too.'
                      : 'The file was changed after it was signed: the signature doesn’t cover all of it.'}
                  </Line>
                </div>
              ) : (
                <Line key={sig.field} warn>Not signed yet (signature field “{sig.field}”).</Line>
              )))}
            </ul>
            {p.signatures.some((sig) => sig.signed) && (
              <p className="mt-3 text-muted">
                Who a signature belongs to, and whether its certificate can be trusted, is checked by opening the PDF in Adobe Acrobat
                Reader (or your company’s signing tool). A browser can’t make that call, so this page doesn’t try.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function VerifyPanel() {
  const { record, verification, names, pdfs } = useRecord();
  const [open, setOpen] = useState(false);
  if (!verification) return null;
  const { seal, timestamp, unmatched } = verification;
  const list = verification.batches;

  return (
    <section className="card p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-ink">Verification</h2>
        <button type="button" className="text-sm font-bold text-brand-700 hover:underline" onClick={() => setOpen(!open)}>
          {open ? 'Hide details' : 'Show details'}
        </button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <Badge tone="info" icon="user" title="Self-reported" text="Collected by the person from their own Bitbucket / GitHub history." />
        <Badge {...sealBadge(seal)} />
        <Badge {...stampBadge(timestamp)} />
      </div>
      <BatchTable list={list} />
      <PdfCheck pdfs={pdfs} batches={list} />
      {unmatched.length > 0 && (
        <p className="mt-3 text-sm text-warn">
          Not for this record: {unmatched.join(', ')}. These .ots files fit none of its seal batches.
        </p>
      )}
      {open && (
        <dl className="mt-5 grid gap-x-6 gap-y-2 rounded-lg bg-subtle p-4 text-sm md:grid-cols-[max-content_1fr]">
          <dt className="text-muted">Files</dt><dd>{[names.json, ...(names.ots || [])].filter(Boolean).join(', ')}</dd>
          {list.map((b) => (
            <div key={b.key} className="contents">
              <dt className="text-muted">{b.repo ? `${b.repo} · batch ${b.batch}` : 'Root'}</dt>
              <dd className="break-all font-mono text-xs">
                published {b.root}<br />recomputed {b.computed || '–'}
                {b.proof && <><br />proof {b.proof.name}{b.proof.calendars.length ? ` · calendars: ${b.proof.calendars.join(', ')}` : ''}</>}
              </dd>
            </div>
          ))}
          <dt className="text-muted">Leaf format</dt><dd className="font-mono text-xs">{record.seal?.leaf}</dd>
          <dt className="text-muted">Check it yourself</dt>
          <dd>Drop a batch’s .ots file on <a className="font-bold text-brand-700 underline" href="https://opentimestamps.org" target="_blank" rel="noreferrer">opentimestamps.org</a> with its root above, or run <code className="font-mono text-xs">ots verify</code>.</dd>
        </dl>
      )}
    </section>
  );
}
