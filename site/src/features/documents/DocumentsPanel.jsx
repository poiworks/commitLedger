/**
 * DocumentsPanel.jsx – "Turn this into proof of work": the documents for this
 * project, made in the browser.
 *
 *   Your referee         who will sign: the "who is writing it" choice
 *                        (REFEREE_KINDS), name, title, company, email, how
 *                        they know you. Used by both PDFs.
 *   Work record PDF      details, verification, the charts below as you set
 *                        them up, notes, and a signature field (recordPdf.js)
 *   Recommendation letter optional; drafted by on-device AI or from a
 *                        template, edited here, exported with a signature
 *                        field (LetterEditor + letterPdf.js)
 *   Get them signed      what to send and how the referee signs
 *
 * The PDF libraries are imported on first click (dynamic import), so the page
 * itself stays light.
 */
import { useState } from 'react';
import Icon from '../../core/Icon.jsx';
import { downloadBlob } from '../../core/download.js';
import { SITE_URL } from '../../config.js';
import { useRecord } from '../../state/RecordContext.jsx';
import { useSettings } from '../../state/SettingsContext.jsx';
import LetterEditor from '../letter/LetterEditor.jsx';
import { REFEREE_KINDS } from '../letter/prompt.js';
import { effectiveDetails } from '../profile/details.js';
import { slug } from './pdfText.js';

const field = 'w-full rounded-lg border border-line-strong px-3 py-2 text-sm focus:border-brand-500 focus:outline-none';

/** The charts as shown on the page: title, description and the largest <svg> in each card. */
function chartsOnPage() {
  return [...document.querySelectorAll('section[data-chart]')].map((section) => {
    const svgs = [...section.querySelectorAll('svg')];
    const svg = svgs.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    })[0];
    return {
      title: section.querySelector('h2')?.textContent?.trim() || '',
      description: section.querySelector('h2 + p')?.textContent?.trim() || '',
      svg,
    };
  }).filter((c) => c.svg && c.svg.getBoundingClientRect().width > 50);
}

function RefereeForm() {
  const { letter, setLetter } = useSettings();
  const r = letter.referee;
  const set = (k) => (e) => setLetter({ referee: { [k]: e.target.value } });
  return (
    <div className="grid gap-4">
      <fieldset>
        <legend className="text-sm font-bold text-ink">Who will sign?</legend>
        <div className="mt-2 grid gap-2 md:grid-cols-3">
          {REFEREE_KINDS.map((k) => (
            <label key={k.id} className={`cursor-pointer rounded-lg border p-3 text-sm ${r.kind === k.id ? 'border-brand-500 bg-brand-50' : 'border-line hover:border-line-strong'}`}>
              <span className="flex items-center gap-2 font-bold text-ink">
                <input type="radio" name="referee-kind" checked={r.kind === k.id} onChange={() => setLetter({ referee: { kind: k.id } })} />
                {k.label}
              </span>
              <span className="mt-1 block text-muted">{k.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="grid gap-1"><span className="text-sm font-bold text-body">Name</span>
          <input className={field} value={r.name} onChange={set('name')} placeholder="Priya Shah" /></label>
        <label className="grid gap-1"><span className="text-sm font-bold text-body">Title</span>
          <input className={field} value={r.title} onChange={set('title')} placeholder="Engineering Manager" /></label>
        <label className="grid gap-1"><span className="text-sm font-bold text-body">Company</span>
          <input className={field} value={r.company} onChange={set('company')} placeholder={r.kind === 'employer' ? 'Your employer' : 'The client'} /></label>
        <label className="grid gap-1"><span className="text-sm font-bold text-body">Email <span className="font-normal text-muted">(optional)</span></span>
          <input className={field} type="email" value={r.email} onChange={set('email')} placeholder="priya@example.com" /></label>
        <label className="grid gap-1 md:col-span-2"><span className="text-sm font-bold text-body">How they know you <span className="font-normal text-muted">(optional)</span></span>
          <input className={field} value={r.relationship} onChange={set('relationship')} placeholder="My manager from 2022 to 2026; we shipped the billing rewrite together" /></label>
      </div>
      <p className="text-sm text-muted">Printed on both PDFs, under the signature field. Saved in this browser for this project only.</p>
    </div>
  );
}

function Step({ n, title, text, children }) {
  return (
    <div className="flex flex-col rounded-xl border border-line p-5">
      <p className="text-sm font-bold text-brand-600">{n}</p>
      <h3 className="mt-1 font-bold text-ink">{title}</h3>
      <p className="mt-1.5 flex-1 text-sm leading-relaxed text-body">{text}</p>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}

export default function DocumentsPanel() {
  const { record, recordBytes, otsFiles, verification } = useRecord();
  const { details: saved, letter, viewFile } = useSettings();
  const details = effectiveDetails(saved, record);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [letterOpen, setLetterOpen] = useState(Boolean(letter.text));
  const base = `${slug(details.name || 'work')}-${slug(record.project?.name)}`;

  async function recordPdf() {
    setBusy('record');
    setError(null);
    try {
      const { buildRecordPdf } = await import('./recordPdf.js');
      const bytes = await buildRecordPdf({ record, recordBytes, otsFiles, verification, view: viewFile(), details, referee: letter.referee, charts: chartsOnPage(), siteUrl: SITE_URL });
      downloadBlob(bytes, `${base}-work-record.pdf`, 'application/pdf');
    } catch (e) {
      setError(`Couldn’t make the PDF: ${e.message}`);
    } finally {
      setBusy(null);
    }
  }

  async function letterPdf() {
    setBusy('letter');
    setError(null);
    try {
      const { buildLetterPdf } = await import('./letterPdf.js');
      const bytes = await buildLetterPdf({ text: letter.text, referee: letter.referee, details, record, recordBytes, otsFiles, verification, view: viewFile(), siteUrl: SITE_URL });
      downloadBlob(bytes, `${base}-recommendation-letter.pdf`, 'application/pdf');
    } catch (e) {
      setError(`Couldn’t make the PDF: ${e.message}`);
    } finally {
      setBusy(null);
    }
  }

  async function letterRtf() {
    const { letterRtf: build } = await import('./letterRtf.js');
    downloadBlob(build({ text: letter.text, referee: letter.referee }), `${base}-recommendation-letter.rtf`, 'application/rtf');
  }

  return (
    <section className="card overflow-hidden" id="documents">
      <div className="border-b border-line bg-brand-50/60 p-6">
        <p className="eyebrow">Proof of work</p>
        <h2 className="mt-1 text-xl font-black tracking-tight text-ink">Turn this record into signed documents</h2>
        <p className="mt-2 max-w-3xl text-sm text-body">
          Download the work record as a PDF, add an optional recommendation letter, and have your referee sign both.
          A signed letter and record, backed by a sealed and timestamped history anyone can check here, is proof of work.
          Everything is made in your browser.
        </p>
      </div>

      <div className="grid gap-6 p-6">
        <RefereeForm />

        <div className="grid gap-4 md:grid-cols-3">
          <Step n="1" title="Work record PDF"
            text="Your details, the verification with every seal batch, the charts below as you’ve set them up, your notes, and a referee confirmation with a signature field. The record and its proofs travel inside the PDF, so the PDF alone can be checked here.">
            <button type="button" className="btn-primary" disabled={Boolean(busy)} onClick={recordPdf}>
              <Icon name="download" className="size-4" /> {busy === 'record' ? 'Making the PDF…' : 'Download work record PDF'}
            </button>
          </Step>
          <Step n="2" title="Recommendation letter (optional)"
            text="Drafted on your computer by Chrome’s built-in AI from this project’s facts, or from a template. You edit it; your referee signs it.">
            <button type="button" className="btn-secondary" onClick={() => setLetterOpen(!letterOpen)}>
              <Icon name="sparkle" className="size-4" /> {letterOpen ? 'Hide the letter' : letter.text ? 'Open the letter' : 'Write the letter'}
            </button>
          </Step>
          <Step n="3" title="Get them signed"
            text="Send the PDFs to your referee. They open them in Adobe Acrobat Reader (free) or their company’s signing tool and sign in the signature field. Signing locks each file: any later change shows the signature as broken." />
        </div>

        {error && <p className="rounded-lg bg-err-soft px-4 py-3 text-sm text-err">{error}</p>}

        {letterOpen && (
          <div className="rounded-xl border border-line p-5">
            <h3 className="flex items-center gap-2 font-bold text-ink"><Icon name="sign" className="size-5" /> Recommendation letter</h3>
            <p className="mt-1 text-sm text-muted">A draft in your referee’s voice. They should read it, change anything that isn’t how they’d say it, then sign.</p>
            <div className="mt-4">
              <LetterEditor busy={Boolean(busy)} onDownloadPdf={letterPdf} onDownloadRtf={letterRtf} />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
