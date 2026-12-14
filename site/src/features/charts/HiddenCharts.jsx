/** HiddenCharts.jsx – "Hidden: Activity calendar ↺" – brings hidden charts back. */
import { useSettings } from '../../state/SettingsContext.jsx';
import { CHARTS } from './registry.js';

export default function HiddenCharts() {
  const { chart, setChart } = useSettings();
  const hidden = CHARTS.filter((c) => chart(c.id).hidden);
  if (!hidden.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-line-strong px-4 py-3 text-sm">
      <span className="text-muted">Hidden charts (left out of the PDF):</span>
      {hidden.map((c) => (
        <button key={c.id} type="button" className="rounded-full border border-line-strong bg-surface px-3 py-1 font-bold text-brand-700 hover:border-brand-400 cursor-pointer"
          onClick={() => setChart(c.id, { hidden: false })}>
          Show “{chart(c.id).title || c.name}”
        </button>
      ))}
    </div>
  );
}
