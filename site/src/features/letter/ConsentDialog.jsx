/**
 * ConsentDialog.jsx – asked once, before the on-device AI is used: what it is,
 * that the first use downloads the model (around 4 GB, by Chrome), what the
 * computer needs, and how to remove the model later. Nothing happens until
 * "I agree and continue". The answer is remembered in this browser (all
 * projects), and the dialog can be opened again from the letter step.
 *
 *   <ConsentDialog status={aiStatus()} onAgree onCancel onTemplate />
 */
import { useEffect, useRef } from 'react';
import Icon from '../../core/Icon.jsx';

const FACTS = [
  ['Runs on your computer', 'Chrome’s built-in model (Gemini Nano) writes the draft on this computer. The facts and the letter are never sent to a server, and this site still can’t upload anything.'],
  ['A large one-time download', 'The first time any site uses it, Chrome downloads the model: around 4 GB. Chrome keeps one copy for all sites, so it’s only downloaded once.'],
  ['What your computer needs', 'Chrome 148 or newer on Windows, macOS, Linux or a Chromebook Plus; 22 GB free on the drive with your Chrome profile; a graphics card with more than 4 GB of memory, or 16 GB of RAM and 4 CPU cores; an unmetered connection for the download.'],
  ['Removing it later', 'In Chrome, open Settings → System and turn off “On-device AI”. Chrome then deletes the model. Deleting the file by hand doesn’t work: Chrome downloads it again.'],
];

const STATUS = {
  available: { tone: 'bg-ok-soft text-ok', text: 'The model is already on this computer: nothing to download.' },
  downloadable: { tone: 'bg-warn-soft text-warn', text: 'The model isn’t on this computer yet. Continuing starts the download (around 4 GB).' },
  downloading: { tone: 'bg-warn-soft text-warn', text: 'Chrome is already downloading the model. Continuing waits for it to finish.' },
  unavailable: { tone: 'bg-err-soft text-err', text: 'This computer doesn’t meet the requirements for Chrome’s on-device AI. Start from the template instead.' },
  unsupported: { tone: 'bg-err-soft text-err', text: 'This browser doesn’t have on-device AI (it needs Chrome 148 or newer on a desktop). Start from the template instead.' },
};

export default function ConsentDialog({ status, onAgree, onCancel, onTemplate }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const can = status === 'available' || status === 'downloadable' || status === 'downloading';
  const state = STATUS[status];

  return (
    <dialog ref={ref} onCancel={onCancel} aria-labelledby="ai-consent-title"
      className="m-auto w-[min(640px,94vw)] rounded-2xl border border-line bg-surface p-0 text-body shadow-xl backdrop:bg-ink/40">
      <div className="p-6">
        <p className="eyebrow flex items-center gap-1.5"><Icon name="sparkle" className="size-4" /> Optional</p>
        <h2 id="ai-consent-title" className="mt-1 text-xl font-black tracking-tight text-ink">Draft the letter with Chrome’s on-device AI?</h2>
        <dl className="mt-5 grid gap-4">
          {FACTS.map(([title, text]) => (
            <div key={title}>
              <dt className="font-bold text-ink">{title}</dt>
              <dd className="mt-0.5 text-sm leading-relaxed">{text}</dd>
            </div>
          ))}
        </dl>
        <p className={`mt-5 rounded-lg px-4 py-3 text-sm font-bold ${state ? state.tone : 'bg-subtle text-muted'}`}>
          {state ? state.text : 'Checking this browser…'}
        </p>
        <p className="mt-3 text-sm text-muted">
          The draft is a starting point in your referee’s voice: you edit it, and they read and sign it. You can always write the letter yourself instead.
        </p>
      </div>
      <div className="flex flex-wrap justify-end gap-3 border-t border-line bg-subtle px-6 py-4">
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-secondary" onClick={onTemplate}>Write it myself (template)</button>
        <button type="button" className="btn-primary" disabled={!can} onClick={onAgree}>
          I agree and continue
        </button>
      </div>
    </dialog>
  );
}
