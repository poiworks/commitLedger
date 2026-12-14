/**
 * DropZone.jsx – the box where people drop a project's export folder (or
 * public.json and its .ots files, or click to choose them), plus "Try the
 * demo". Used on the landing page.
 */
import { useRef, useState } from 'react';
import { filesFromDrop } from './readFiles.js';
import Icon from '../../core/Icon.jsx';
import { useRecord } from '../../state/RecordContext.jsx';

export default function DropZone() {
  const { load, loadDemo, status, problems } = useRecord();
  const [over, setOver] = useState(false);
  const input = useRef(null);

  const onDrop = async (e) => {
    e.preventDefault();
    setOver(false);
    const files = await filesFromDrop(e.dataTransfer);
    if (files.length) load(files);
  };

  return (
    <div id="drop" className="card p-6 shadow-lg shadow-brand-900/5">
      <p className="text-sm font-bold text-ink">Already have your files?</p>
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        onClick={() => input.current.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current.click()}
        role="button"
        tabIndex={0}
        className={`mt-3 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors
          ${over ? 'border-brand-500 bg-brand-50' : 'border-line-strong bg-subtle hover:border-brand-400 hover:bg-brand-50/50'}`}
      >
        <div className="flex size-12 items-center justify-center rounded-full bg-brand-100 text-brand-700">
          <Icon name="upload" className="size-6" />
        </div>
        <p className="mt-3 font-bold text-ink">{status === 'loading' ? 'Checking…' : 'Drop a project’s export folder'}</p>
        <p className="mt-1 text-sm text-muted"><span className="font-mono text-xs">export/&lt;project&gt;/</span>, or its public.json and the .ots files in <span className="font-mono text-xs">seals/</span>, or a PDF made here (signed or not). Click to choose files.</p>
        <input ref={input} type="file" multiple accept=".json,.ots,.pdf,application/json,application/pdf" className="hidden"
          onChange={(e) => e.target.files.length && load(e.target.files)} />
      </div>

      {problems.length > 0 && (
        <div className="mt-3 rounded-lg bg-err-soft px-4 py-3 text-sm text-err">
          {problems.map((p) => <p key={p}>{p}</p>)}
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-xs text-muted">
          <Icon name="lock" className="size-4 shrink-0 text-brand-600" />
          Read in your browser. Never uploaded.
        </p>
        <button type="button" className="btn-secondary shrink-0 px-3 py-1.5" onClick={loadDemo}>Try the demo</button>
      </div>
    </div>
  );
}
