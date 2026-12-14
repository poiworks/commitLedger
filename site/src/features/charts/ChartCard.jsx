/**
 * ChartCard.jsx – the frame around every chart.
 *
 *   <ChartCard id="timeline" defaultTitle="…" defaultDescription="…" toolbar={…} footer={…}>
 *     <EChart … />
 *   </ChartCard>
 *
 * Gives every chart, the same way:
 *   - a title and a description the user can edit (printed above it in the PDF)
 *   - its own colours, or "same as the other charts"
 *   - Hide (the chart moves to the "Hidden charts" bar and stays out of the PDF)
 * All saved per chart id in SettingsContext.
 */
import { useState } from 'react';
import Icon from '../../core/Icon.jsx';
import { useSettings } from '../../state/SettingsContext.jsx';
import { PALETTES } from '../../theme/palettes.js';

const field = 'w-full rounded-lg border border-line-strong px-3 py-2 focus:border-brand-500 focus:outline-none';

export default function ChartCard({ id, defaultTitle, defaultDescription, toolbar, footer, children }) {
  const { chart, setChart, readOnly } = useSettings();   // readOnly: viewing someone's PDF – no Edit / Hide
  const saved = chart(id);
  const title = saved.title ?? defaultTitle;
  const description = saved.description ?? defaultDescription;
  const [editing, setEditing] = useState(false);

  if (saved.hidden) return null;

  return (
    <section className="card p-6" data-chart={id}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          {editing ? (
            <div className="grid max-w-3xl gap-2">
              <input className={`${field} text-lg font-bold text-ink`} value={title}
                onChange={(e) => setChart(id, { title: e.target.value })} placeholder="Chart title" aria-label="Chart title" />
              <textarea className={`${field} text-sm text-body`} rows={2} value={description}
                onChange={(e) => setChart(id, { description: e.target.value })}
                placeholder="A sentence or two about what this chart shows" aria-label="Chart description" />
              <label className="flex items-center gap-2 text-sm text-body">
                Colours
                <select className="rounded-lg border border-line-strong px-2 py-1.5" value={saved.palette || ''}
                  onChange={(e) => setChart(id, { palette: e.target.value || undefined })}>
                  <option value="">Same as the other charts</option>
                  {PALETTES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <div className="flex gap-2">
                <button type="button" className="btn-primary py-1.5" onClick={() => setEditing(false)}>Done</button>
                <button type="button" className="btn-secondary py-1.5"
                  onClick={() => setChart(id, { title: undefined, description: undefined, palette: undefined })}>Reset to default</button>
              </div>
            </div>
          ) : (
            <>
              <h2 className="text-lg font-bold text-ink">{title || <span className="text-muted">Untitled chart</span>}</h2>
              {description && <p className="mt-1 max-w-3xl text-sm text-body">{description}</p>}
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toolbar}
          {!editing && !readOnly && (
            <>
              <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setEditing(true)} title="Edit title, description and colours">
                <Icon name="pencil" className="size-4" /> Edit
              </button>
              <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setChart(id, { hidden: true })} title="Hide this chart (and leave it out of the PDF)">
                Hide
              </button>
            </>
          )}
        </div>
      </div>
      <div className="mt-4">{children}</div>
      {footer && <div className="mt-3">{footer}</div>}
    </section>
  );
}
