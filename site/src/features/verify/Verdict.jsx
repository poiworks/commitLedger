/**
 * Verdict.jsx – the big answer at the top of a record dropped as a PDF (the
 * recruiter's view): Verified (and signed by …), Sealed but not fully
 * timestamped, or Not verified, with the checks behind it. Not shown for
 * your own export folder or the demo: VerifyPanel already covers those.
 * Logic: verdict.js.
 */
import Icon from '../../core/Icon.jsx';
import { useRecord } from '../../state/RecordContext.jsx';
import { verdict } from './verdict.js';

const TONE = {
  ok: { box: 'border-ok bg-ok-soft', icon: 'bg-ok text-white', title: 'text-ok', name: 'shield' },
  warn: { box: 'border-warn bg-warn-soft', icon: 'bg-warn text-white', title: 'text-warn', name: 'clock' },
  fail: { box: 'border-err bg-err-soft', icon: 'bg-err text-white', title: 'text-err', name: 'alert' },
};

export default function Verdict() {
  const { verification, pdfs, record } = useRecord();
  if (!verification || !pdfs?.length) return null;
  const v = verdict(verification, pdfs);
  const t = TONE[v.level];
  return (
    <section className={`rounded-2xl border-2 p-6 ${t.box}`} aria-live="polite">
      <div className="flex flex-wrap items-center gap-4">
        <span className={`flex size-14 shrink-0 items-center justify-center rounded-full ${t.icon}`}>
          <Icon name={v.level === 'ok' ? 'check' : t.name} className="size-8" strokeWidth={2.4} />
        </span>
        <div className="min-w-0">
          <h2 className={`text-3xl font-black tracking-tight ${t.title}`}>{v.title}</h2>
          <p className="mt-0.5 text-body">
            {record.project?.name ? `“${record.project.name}”` : 'This record'}
            {pdfs?.length ? `, checked from ${pdfs.map((p) => p.name).join(' and ')}` : ''}, in your browser.
          </p>
        </div>
      </div>
      <ul className="mt-4 grid gap-1.5 text-sm text-body">
        {v.checks.map((c) => (
          <li key={c.text} className="flex gap-2">
            <span className={`font-bold ${c.ok ? 'text-ok' : c.warn ? 'text-warn' : 'text-err'}`}>{c.ok ? '✓' : c.warn ? '•' : '✗'}</span>
            <span>{c.text}</span>
          </li>
        ))}
        <li className="flex gap-2 text-muted"><span>·</span><span>The commits themselves are self-reported, like a CV: the seal and timestamp prove the record hasn’t changed, not who wrote the code.</span></li>
      </ul>
    </section>
  );
}
