/**
 * LetterEditor.jsx – the optional recommendation letter for this project.
 *
 *   1. What should it emphasise? (your words, sent with the facts)
 *   2. "What the AI will read": every fact, listed, before anything runs
 *   3. Draft with on-device AI (asks consent once – ConsentDialog) or start
 *      from a template. The draft streams into the text box.
 *   4. Edit freely. [Placeholders] left for the referee are listed once each,
 *      with how often they appear. Click one to fill it in everywhere at once
 *      ("Replace all"), or to find it in the text. The PDF carries a "DRAFT"
 *      mark until none are left.
 *   5. Download the PDF (with a signature field), an .rtf for Word, or copy.
 *
 * Everything is saved per project in this browser (SettingsContext.letter).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../core/Icon.jsx';
import { readStored, writeStored } from '../../core/storage.js';
import { useRecord } from '../../state/RecordContext.jsx';
import { useSettings } from '../../state/SettingsContext.jsx';
import { effectiveDetails } from '../profile/details.js';
import ConsentDialog from './ConsentDialog.jsx';
import { aiStatus, draftWithAi } from './localAi.js';
import { letterFacts, letterPrompt, placeholders, templateLetter } from './prompt.js';

const field = 'w-full rounded-lg border border-line-strong px-3 py-2 text-sm focus:border-brand-500 focus:outline-none';

export default function LetterEditor({ onDownloadPdf, onDownloadRtf, busy }) {
  const { record } = useRecord();
  const { details: saved, letter, setLetter } = useSettings();
  const details = effectiveDetails(saved, record);
  const facts = useMemo(() => letterFacts(record, details, letter), [record, details, letter]);
  const [consent, setConsent] = useState(() => readStored('aiConsent', null));
  const [dialog, setDialog] = useState(false);
  const [status, setStatus] = useState(null);
  const [run, setRun] = useState(null);           // { phase: 'download' | 'writing', progress }
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const abort = useRef(null);
  const box = useRef(null);
  const left = placeholders(letter.text);
  const unique = [...left.reduce((m, ph) => m.set(ph, (m.get(ph) || 0) + 1), new Map())];
  const [filling, setFilling] = useState(null);   // the placeholder being filled in
  const [fillWith, setFillWith] = useState('');
  const found = useRef(0);                         // where "Find" looks next

  useEffect(() => { aiStatus().then(setStatus); }, []);

  const confirmReplace = () => !letter.text.trim() || window.confirm('Replace the current letter? Your edits will be lost.');

  async function draft() {
    if (!confirmReplace()) return;
    setError(null);
    const { system, user } = letterPrompt(facts, letter);
    const controller = new AbortController();
    abort.current = controller;
    setRun({ phase: status === 'available' ? 'writing' : 'download', progress: 0 });
    let first = true;
    try {
      const text = await draftWithAi({
        system, user, signal: controller.signal,
        onProgress: (p) => setRun({ phase: p >= 1 ? 'writing' : 'download', progress: p }),
        onText: (t) => {
          if (first) { setRun({ phase: 'writing', progress: 1 }); first = false; }
          setLetter({ text: t });
        },
      });
      setLetter({ text, generatedAt: new Date().toISOString() });
      setStatus('available');
    } catch (e) {
      if (e.name !== 'AbortError') setError(`The on-device AI stopped: ${e.message}. You can try again, or start from the template.`);
    } finally {
      setRun(null);
      abort.current = null;
    }
  }

  function start() {
    if (consent && (status === 'available' || status === 'downloadable' || status === 'downloading')) draft();
    else setDialog(true);
  }

  function agree() {
    const value = { at: new Date().toISOString() };
    writeStored('aiConsent', value);
    setConsent(value);
    setDialog(false);
    draft();
  }

  function useTemplate() {
    setDialog(false);
    if (confirmReplace()) setLetter({ text: templateLetter(record, details, letter), generatedAt: null });
  }

  /** Select the next occurrence of a placeholder in the text box (wraps around). */
  function findNext(ph) {
    let i = letter.text.indexOf(ph, found.current);
    if (i < 0) i = letter.text.indexOf(ph);
    if (i < 0 || !box.current) return;
    found.current = i + ph.length;
    box.current.focus();
    box.current.setSelectionRange(i, i + ph.length);
  }

  function openFill(ph) {
    setFilling(filling === ph ? null : ph);
    setFillWith('');
    found.current = 0;
  }

  /** Fill one placeholder in everywhere it appears. */
  function replaceAll(e) {
    e.preventDefault();
    if (!filling || !fillWith.trim()) return;
    setLetter({ text: letter.text.split(filling).join(fillWith.trim()) });
    setFilling(null);
    setFillWith('');
  }

  async function copy() {
    await navigator.clipboard.writeText(letter.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="grid gap-5">
      <label className="grid gap-1.5">
        <span className="text-sm font-bold text-ink">What should the letter emphasise? <span className="font-normal text-muted">(optional)</span></span>
        <textarea className={field} rows={2} value={letter.emphasis} onChange={(e) => setLetter({ emphasis: e.target.value })}
          placeholder="Owning the invoicing rewrite end to end; mentoring two juniors; calm during the 2023 migration" />
      </label>

      <details className="rounded-lg border border-line bg-subtle px-4 py-3 text-sm">
        <summary className="cursor-pointer font-bold text-ink">What the AI will read ({facts.length} facts)</summary>
        <p className="mt-2 text-muted">Only this, from this project’s public.json and what you typed here. No commits, hashes or anything you hid in the local tool.</p>
        <dl className="mt-3 grid gap-1.5 md:grid-cols-[max-content_1fr] md:gap-x-4">
          {facts.map((f, i) => (
            <div key={`${f.label}-${i}`} className="contents">
              <dt className="font-bold text-body">{f.label}</dt>
              <dd className="text-body">{f.text}</dd>
            </div>
          ))}
        </dl>
      </details>

      <div className="flex flex-wrap items-center gap-3">
        {run ? (
          <>
            <span className="flex items-center gap-2 text-sm font-bold text-brand-800">
              <Icon name="sparkle" className="size-4 animate-pulse" />
              {run.phase === 'download' ? `Chrome is downloading the model… ${Math.round((run.progress || 0) * 100)}%` : 'Writing on your computer…'}
            </span>
            <button type="button" className="btn-secondary py-1.5" onClick={() => abort.current?.abort()}>Stop</button>
          </>
        ) : (
          <>
            <button type="button" className="btn-primary" onClick={start}>
              <Icon name="sparkle" className="size-4" /> {letter.text.trim() ? 'Draft again with on-device AI' : 'Draft with on-device AI'}
            </button>
            <button type="button" className="btn-secondary" onClick={useTemplate}>Start from a template</button>
            {consent && (
              <button type="button" className="text-sm font-bold text-brand-700 hover:underline" onClick={() => setDialog(true)}>
                About the on-device AI
              </button>
            )}
          </>
        )}
      </div>
      {error && <p className="rounded-lg bg-err-soft px-4 py-3 text-sm text-err">{error}</p>}

      <label className="grid gap-1.5">
        <span className="flex flex-wrap items-baseline justify-between gap-2 text-sm font-bold text-ink">
          The letter, in your referee’s voice
          <span className="font-normal text-muted">{letter.text ? `${letter.text.trim().split(/\s+/).length} words` : ''}</span>
        </span>
        <textarea ref={box} className={`${field} font-serif text-[15px] leading-relaxed`} rows={16} value={letter.text}
          onChange={(e) => setLetter({ text: e.target.value })} readOnly={Boolean(run)}
          placeholder="Draft it with the on-device AI, start from the template, or write it here." />
      </label>

      {left.length > 0 && (
        <div className="rounded-lg bg-warn-soft px-4 py-3 text-sm text-warn">
          <p className="font-bold">
            {left.length} placeholder{left.length === 1 ? '' : 's'} to fill in
            {unique.length < left.length ? ` (${unique.length} different)` : ''}. The PDF is marked DRAFT until there are none.
          </p>
          <p className="mt-0.5 text-body">Click one to fill it in everywhere at once. Leave any that only your referee can answer.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {unique.map(([ph, n]) => (
              <button key={ph} type="button" aria-expanded={filling === ph}
                className={`rounded-md border px-2 py-0.5 text-left text-body hover:border-warn ${filling === ph ? 'border-warn bg-surface ring-2 ring-warn/20' : 'border-warn/30 bg-surface'}`}
                onClick={() => openFill(ph)}>
                {ph}{n > 1 && <span className="ml-1.5 rounded bg-warn-soft px-1 text-xs font-bold text-warn">×{n}</span>}
              </button>
            ))}
          </div>
          {filling && unique.some(([ph]) => ph === filling) && (   // hidden once it's gone from the text
            <form className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-warn/30 bg-surface p-3" onSubmit={replaceAll}>
              <label className="flex min-w-0 flex-1 items-center gap-2 text-body">
                <span className="shrink-0">Replace <span className="font-bold">{filling}</span>{(unique.find(([ph]) => ph === filling) || [])[1] > 1 ? ` (${(unique.find(([ph]) => ph === filling) || [])[1]} places)` : ''} with</span>
                <input autoFocus className={`${field} min-w-40 flex-1`} value={fillWith} onChange={(e) => setFillWith(e.target.value)}
                  placeholder="Type the text that should go here" />
              </label>
              <button type="submit" className="btn-primary py-1.5" disabled={!fillWith.trim()}>Replace all</button>
              <button type="button" className="btn-secondary py-1.5" onClick={() => findNext(filling)}>Find in text</button>
              <button type="button" className="text-sm font-bold text-muted hover:text-ink" onClick={() => setFilling(null)}>Cancel</button>
            </form>
          )}
        </div>
      )}

      {letter.text.trim() && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary" disabled={busy || Boolean(run)} onClick={onDownloadPdf}>
            <Icon name="download" className="size-4" /> Letter PDF (with signature field)
          </button>
          <button type="button" className="btn-secondary" disabled={Boolean(run)} onClick={onDownloadRtf}>
            <Icon name="file" className="size-4" /> Editable copy for Word (.rtf)
          </button>
          <button type="button" className="btn-secondary" disabled={Boolean(run)} onClick={copy}>
            <Icon name="copy" className="size-4" /> {copied ? 'Copied' : 'Copy text'}
          </button>
        </div>
      )}

      {dialog && <ConsentDialog status={status} onAgree={agree} onCancel={() => setDialog(false)} onTemplate={useTemplate} />}
    </div>
  );
}
