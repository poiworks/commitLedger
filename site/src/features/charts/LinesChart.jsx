/**
 * LinesChart.jsx – month by month: lines added (up) and removed (down), or
 * commits per month. Built from the commit rows in public.json.
 *
 * Each view has its own default title and description (TEXT). The chosen
 * view is saved with the chart's settings, so it's still there after a
 * reload and the PDF prints the view you picked. A title or description
 * you write yourself is used for both views.
 */
import { useMemo } from 'react';
import { escapeHtml } from '../../core/escape.js';
import { num } from '../../core/format.js';
import { useRecord } from '../../state/RecordContext.jsx';
import { useSettings } from '../../state/SettingsContext.jsx';
import { axisStyle, baseOption } from '../../theme/chartBase.js';
import ChartCard from './ChartCard.jsx';
import { monthly } from './data.js';
import EChart from './EChart.jsx';
import Segmented from './Segmented.jsx';

const TEXT = {
  lines: {
    title: 'Code changed, month by month',
    description: 'Lines I added (up) and removed (down) each month. Removing code is often as valuable as adding it.',
  },
  commits: {
    title: 'Commits, month by month',
    description: 'How many commits I made each month: a steady rhythm of small, reviewable changes.',
  },
};

const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export default function LinesChart() {
  const { record } = useRecord();
  const { paletteFor, chart, setChart } = useSettings();
  const palette = paletteFor('lines');
  const mode = chart('lines').mode === 'commits' ? 'commits' : 'lines';
  const setMode = (m) => setChart('lines', { mode: m });
  const months = useMemo(() => monthly(record.commits || []), [record]);

  const option = useMemo(() => {
    const xAxis = {
      type: 'category', data: months.map((m) => m.month), ...axisStyle,
      axisLabel: {
        ...axisStyle.axisLabel,
        interval: (i, m) => m.endsWith('-01') || i === 0,
        formatter: (m) => m.slice(0, 4),
        fontWeight: 700,
      },
    };
    const tip = (i) => {
      const m = months[i];
      return `<b>${escapeHtml(monthName(m.month))}</b><br/>${num(m.commits)} commits<br/>+${num(m.added)} added · −${num(m.removed)} removed`;
    };
    const base = baseOption(palette);
    const common = {
      ...base,
      grid: { left: 8, right: 8, top: 36, bottom: 8, containLabel: true },
      tooltip: { ...base.tooltip, trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps) => tip(ps[0].dataIndex) },
      xAxis,
      yAxis: { type: 'value', ...axisStyle, axisLine: { show: false }, axisLabel: { ...axisStyle.axisLabel, formatter: (v) => num(Math.abs(v)) } },
    };
    if (mode === 'commits') {
      return { ...common, series: [{ type: 'bar', name: 'Commits', data: months.map((m) => m.commits), itemStyle: { color: palette.accent, borderRadius: [3, 3, 0, 0] } }] };
    }
    return {
      ...common,
      legend: { top: 0, right: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 12, textStyle: { color: base.textStyle.color, fontFamily: base.textStyle.fontFamily } },
      series: [
        { type: 'bar', name: 'Added', stack: 'lines', data: months.map((m) => m.added), itemStyle: { color: palette.accent, borderRadius: [3, 3, 0, 0] } },
        { type: 'bar', name: 'Removed', stack: 'lines', data: months.map((m) => -m.removed), itemStyle: { color: palette.series[1], borderRadius: [0, 0, 3, 3] } },
      ],
    };
  }, [months, palette, mode]);

  return (
    <ChartCard
      id="lines"
      defaultTitle={TEXT[mode].title}
      defaultDescription={TEXT[mode].description}
      toolbar={<Segmented label="Show" value={mode} onChange={setMode}
        options={[{ value: 'lines', label: 'Lines' }, { value: 'commits', label: 'Commits' }]} />}
    >
      <EChart option={option} height={300} />
    </ChartCard>
  );
}
