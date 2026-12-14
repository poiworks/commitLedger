/**
 * ProfileHeader.jsx – the top of the record: the project (its public name
 * and description, from public.json), then name, role at employer, dates,
 * location and links, with "Edit details" opening a form in place.
 *
 * Everything typed here is saved in this browser and goes into the settings
 * file (and later the PDF). Nothing is added to public.json.
 */
import { useState } from 'react';
import Icon from '../../core/Icon.jsx';
import { useRecord } from '../../state/RecordContext.jsx';
import { useSettings } from '../../state/SettingsContext.jsx';
import { effectiveDetails, monthLabel, safeLink } from './details.js';

function Field({ label, hint, children }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-bold text-ink">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

const input = 'w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink focus:border-brand-500 focus:outline-none';

function DetailsForm({ shown, onDone }) {
  const { setDetails } = useSettings();
  const bind = (k) => ({ value: shown[k], onChange: (e) => setDetails({ [k]: e.target.value }) });
  return (
    <div className="card mt-4 p-6">
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Full name"><input className={input} {...bind('name')} placeholder="Alex Morgan" /></Field>
        <Field label="Role"><input className={input} {...bind('role')} placeholder="Senior Software Engineer" /></Field>
        <Field label="Employer" hint="Shown on your record and the PDF. Check your NDA allows naming them.">
          <input className={input} {...bind('employer')} placeholder="Company name, or e.g. “A fintech client”" />
        </Field>
        <Field label="Location"><input className={input} {...bind('location')} placeholder="City, Country" /></Field>
        <Field label="Started" hint="Defaults to your first commit."><input type="month" className={input} {...bind('start')} /></Field>
        <Field label="Finished" hint="Defaults to your last commit."><input type="month" className={input} {...bind('end')} /></Field>
        <Field label="Email"><input type="email" className={input} {...bind('email')} placeholder="you@example.com" /></Field>
        <Field label="Link" hint="LinkedIn, website or GitHub."><input className={input} {...bind('link')} placeholder="linkedin.com/in/you" /></Field>
        <div className="md:col-span-2">
          <Field label="About"><textarea rows={3} className={input} {...bind('about')} placeholder="Two or three sentences about you and this role." /></Field>
        </div>
      </div>
      <div className="mt-5 flex items-center gap-3">
        <button type="button" className="btn-primary" onClick={onDone}>Done</button>
        <p className="text-xs text-muted">Saved in this browser as you type. Use “Save settings” to keep a copy as a file.</p>
      </div>
    </div>
  );
}

export default function ProfileHeader() {
  const { record } = useRecord();
  const { details, readOnly } = useSettings();       // readOnly: viewing someone's PDF
  const [editing, setEditing] = useState(false);
  const d = effectiveDetails(details, record);
  const link = safeLink(d.link);
  const dates = [monthLabel(d.start), monthLabel(d.end)].filter(Boolean).join(' – ');
  const roleLine = [d.role, d.employer && `at ${d.employer}`].filter(Boolean).join(' ');

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow">Work record{record?.project?.name ? ` · ${record.project.name}` : ''}</p>
          <h1 className="mt-1 text-3xl font-black tracking-tight text-ink">{d.name || (readOnly ? 'Work record' : 'Your work record')}</h1>
          {roleLine && <p className="mt-1 text-lg text-body">{roleLine}</p>}
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            {dates && <span>{dates}</span>}
            {d.location && <span>{d.location}</span>}
            {d.email && <a className="text-brand-700 hover:underline" href={`mailto:${d.email}`}>{d.email}</a>}
            {link && <a className="text-brand-700 hover:underline" href={link} target="_blank" rel="noreferrer">{link.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>}
          </p>
          {record?.project?.description && <p className="mt-2 text-sm font-bold text-brand-800">{record.project.description}</p>}
          {d.about && !editing && <p className="mt-3 max-w-3xl text-body">{d.about}</p>}
        </div>
        {!editing && !readOnly && (
          <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setEditing(true)}>
            <Icon name="pencil" className="size-4" /> {d.name ? 'Edit details' : 'Add your details'}
          </button>
        )}
      </div>
      {editing && <DetailsForm shown={d} onDone={() => setEditing(false)} />}
    </div>
  );
}
