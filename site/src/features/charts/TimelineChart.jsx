/**
 * TimelineChart.jsx – work per quarter (or half-year), from public.json's
 * timeline. Each bar is one period; periods with a note use the palette's
 * accent colour, and the note shows in the tooltip and in the list below.
 *
 * The metric is switchable: commits, lines changed, tickets or files.
 */
import { useMemo, useState } from 'react';
import { escapeHtml } from '../../core/escape.js';
import { num } from '../../core/format.js';
import { useRecord } from '../../state/RecordContext.jsx';
import { useSettings } from '../../state/SettingsContext.jsx';
import { axisStyle, baseOption } from '../../theme/chartBase.js';
import ChartCard from './ChartCard.jsx';
import EChart from './EChart.jsx';
import Segmented from './Segmented.jsx';

const METRICS = {
  commits: { label: 'Commits', value: (p) => p.commits },
  lines: { label: 'Lines changed', value: (p) => p.linesAdded + p.linesRemoved },
  tickets: { label: 'Tickets', value: (p) => p.tickets ?? 0 },
  files: { label: 'Files', value: (p) => p.files },
};

/** '2023-Q3' → 'Q3 2023'. */
const shortName = (key) => `${key.slice(5)} ${key.slice(0, 4)}`;

function tooltip(p) {
  const rows = [
    `<b>${num(p.commits)}</b> commits`,
    p.tickets != null && `<b>${num(p.tickets)}</b> tickets (${num(p.newTickets)} new)`,
    `<b>${num(p.files)}</b> files · <b>+${num(p.linesAdded)}</b> −${num(p.linesRemoved)} lines`,
  ].filter(Boolean);
  return `<div style="font-weight:700;margin-bottom:4px">${escapeHtml(shortName(p.period))} · ${escapeHtml(p.label)}</div>
    ${rows.join('<br/>')}
    ${p.note ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,.2)">${escapeHtml(p.note)}</div>` : ''}`;
}

export default function TimelineChart() {
  const { record } = useRecord();
  const palette = useSettings().paletteFor('timeline');
  const [metric, setMetric] = useState('commits');
  const periods = record.timeline || [];
  const hasTickets = periods.some((p) => p.tickets != null);
  const unit = record.periodSize === 'half' ? 'half-year' : 'quarter';

  const option = useMemo(() => {
    const m = METRICS[metric];
    return {
      ...baseOption(palette),
      grid: { left: 8, right: 8, top: 16, bottom: 8, containLabel: true },
      tooltip: { ...baseOption(palette).tooltip, trigger: 'item', formatter: (x) => tooltip(periods[x.dataIndex]) },
      xAxis: {
        type: 'category',
        data: periods.map((p) => p.period),
        ...axisStyle,
        axisLabel: {
          ...axisStyle.axisLabel,
          interval: 0,
          formatter: (key, i) => (i === 0 || /Q1|H1/.test(key) ? `${key.slice(5)}\n{year|${key.slice(0, 4)}}` : key.slice(5)),
          rich: { year: { fontWeight: 900, color: '#0f1b2d', padding: [4, 0, 0, 0] } },
        },
      },
      yAxis: { type: 'value', ...axisStyle, axisLine: { show: false } },
      series: [{
        type: 'bar',
        name: m.label,
        barMaxWidth: 46,
        data: periods.map((p) => ({
          value: m.value(p),
          itemStyle: { color: p.note ? palette.accent : palette.soft, borderRadius: [4, 4, 0, 0] },
        })),
        emphasis: { itemStyle: { opacity: 0.85 } },
      }],
    };
  }, [periods, palette, metric]);

  const noted = periods.filter((p) => p.note);
  const metricOptions = Object.entries(METRICS)
    .filter(([k]) => k !== 'tickets' || hasTickets)
    .map(([value, m]) => ({ value, label: m.label }));

  return (
    <ChartCard
      id="timeline"
      defaultTitle="Work over time"
      defaultDescription={`What I worked on, ${unit} by ${unit}. Darker bars have a note describing that period.`}
      toolbar={<Segmented label="Metric" options={metricOptions} value={metric} onChange={setMetric} />}
    >
      <EChart option={option} height={320} />
      <div className="mt-2 flex items-center gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm" style={{ background: palette.accent }} /> with a note</span>
        <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm" style={{ background: palette.soft }} /> no note</span>
      </div>
      {noted.length > 0 && (
        <ol className="mt-6 grid gap-3 md:grid-cols-2">
          {noted.map((p) => (
            <li key={p.period} className="rounded-lg border border-line bg-subtle p-4">
              <p className="text-sm font-bold text-ink">
                <span style={{ color: palette.accent }}>{shortName(p.period)}</span>
                <span className="font-normal text-muted"> · {p.label} · {num(p.commits)} commits</span>
              </p>
              <p className="mt-1 text-sm text-body">{p.note}</p>
            </li>
          ))}
        </ol>
      )}
    </ChartCard>
  );
}
