/**
 * SettingsMenu.jsx – "Settings" in the header: save your settings as a file,
 * load them back (on another computer, or after clearing the browser), or
 * reset. The file holds your details, colours and chart texts – no commit data.
 */
import { useEffect, useRef, useState } from 'react';
import Icon from '../../core/Icon.jsx';
import { useRecord } from '../../state/RecordContext.jsx';
import { useSettings } from '../../state/SettingsContext.jsx';
import { effectiveDetails } from '../profile/details.js';

function download(obj, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function SettingsMenu() {
  const { record } = useRecord();
  const { toFile, fromFile, reset, details } = useSettings();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState(null);
  const fileInput = useRef(null);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  useEffect(() => {
    if (!message) return undefined;
    const t = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(t);
  }, [message]);

  const save = () => {
    const name = (effectiveDetails(details, record).name || 'my').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'my';
    download(toFile(record), `${name}-commitledger-settings.json`);
    setOpen(false);
    setMessage({ ok: true, text: 'Settings saved as a file in your downloads.' });
  };

  const load = async (file) => {
    try {
      const result = fromFile(JSON.parse(await file.text()), record);
      setMessage({ ok: result.ok, text: result.message });
    } catch {
      setMessage({ ok: false, text: 'That file is not valid JSON.' });
    }
    setOpen(false);
  };

  const item = 'flex w-full items-start gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-subtle cursor-pointer';
  return (
    <div className="relative" ref={box}>
      <button type="button" className="btn-secondary px-3 py-1.5" aria-expanded={open} onClick={() => setOpen(!open)}>Settings</button>
      {open && (
        <div className="card absolute right-0 z-20 mt-2 w-72 p-1.5 shadow-xl">
          <button type="button" className={item} onClick={save}>
            <Icon name="file" className="mt-0.5 size-4 text-brand-600" />
            <span><b className="text-ink">Save settings to a file</b><br /><span className="text-muted">Details, colours and chart texts. No commit data.</span></span>
          </button>
          <button type="button" className={item} onClick={() => fileInput.current.click()}>
            <Icon name="upload" className="mt-0.5 size-4 text-brand-600" />
            <span><b className="text-ink">Load settings from a file</b><br /><span className="text-muted">Replaces what’s here now.</span></span>
          </button>
          <button type="button" className={item} onClick={() => { reset(); setOpen(false); setMessage({ ok: true, text: 'Settings reset to defaults.' }); }}>
            <Icon name="x" className="mt-0.5 size-4 text-err" />
            <span><b className="text-ink">Reset everything</b><br /><span className="text-muted">Clears details, colours and chart texts in this browser.</span></span>
          </button>
        </div>
      )}
      <input ref={fileInput} type="file" accept=".json,application/json" className="hidden"
        onChange={(e) => { if (e.target.files[0]) load(e.target.files[0]); e.target.value = ''; }} />
      {message && (
        <div role="status" className={`absolute right-0 z-20 mt-2 w-72 rounded-lg px-4 py-3 text-sm shadow-lg ${message.ok ? 'bg-ok-soft text-ok' : 'bg-err-soft text-err'}`}>
          {message.text}
        </div>
      )}
    </div>
  );
}
