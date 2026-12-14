/**
 * ActivityCalendar.jsx – one square per day, darker = more commits, one row of
 * weeks per year (like GitHub's contribution graph). Built from the commit
 * rows in public.json, so it covers merges too.
 */
import { useMemo } from 'react';
import { day, num } from '../../core/format.js';
import { useRecord } from '../../state/RecordContext.jsx';
import { useSettings } from '../../state/SettingsContext.jsx';
import { baseOption, CHART_FONT, CHART_MUTED } from '../../theme/chartBase.js';
import ChartCard from './ChartCard.jsx';
import { activityStats, dailyCounts, mixHex, yearsBetween } from './data.js';
import EChart from './EChart.jsx';

const YEAR_HEIGHT = 150;   // px per year row (7 day rows + month labels)
const EMPTY = '#eef2f6';

export default function ActivityCalendar() {
  const { record } = useRecord();
  const palette = useSettings().paletteFor('activity');
  const counts = useMemo(() => dailyCounts(record.commits || []), [record]);
  const stats = useMemo(() => activityStats(counts), [counts]);
  const s = record.summary || {};
  const years = useMemo(() => (s.firstCommit ? yearsBetween(s.firstCommit, s.lastCommit) : []), [s.firstCommit, s.lastCommit]);

  const option = useMemo(() => {
    const entries = Object.entries(counts);
    const max = Math.max(1, ...entries.map(([, n]) => n));
    const steps = [1, Math.ceil(max * 0.25), Math.ceil(max * 0.5), Math.ceil(max * 0.75)].filter((v, i, a) => a.indexOf(v) === i);
    const pieces = steps.map((min, i) => ({
      min,
      max: i + 1 < steps.length ? steps[i + 1] - 1 : max,
      color: mixHex(palette.soft, palette.accent, steps.length === 1 ? 1 : i / (steps.length - 1)),
    })).filter((p) => p.max >= p.min);
    return {
      ...baseOption(palette),
      tooltip: { ...baseOption(palette).tooltip, formatter: (p) => `<b>${day(p.value[0])}</b><br/>${num(p.value[1])} commit${p.value[1] === 1 ? '' : 's'}` },
      visualMap: {
        type: 'piecewise', pieces, orient: 'horizontal', right: 8, bottom: 0, itemWidth: 12, itemHeight: 12, itemGap: 6,
        textStyle: { color: CHART_MUTED, fontFamily: CHART_FONT, fontSize: 11 },
      },
      calendar: years.map((y, i) => ({
        top: 24 + i * YEAR_HEIGHT, left: 56, right: 8, cellSize: ['auto', 15], range: String(y),
        splitLine: { show: false },
        itemStyle: { color: EMPTY, borderColor: '#fff', borderWidth: 2 },
        yearLabel: { position: 'left', margin: 30, color: '#0f1b2d', fontFamily: CHART_FONT, fontWeight: 900, fontSize: 13 },
        dayLabel: { firstDay: 1, nameMap: ['S', 'M', 'T', 'W', 'T', 'F', 'S'], color: CHART_MUTED, fontFamily: CHART_FONT, fontSize: 10 },
        monthLabel: { color: CHART_MUTED, fontFamily: CHART_FONT, fontSize: 11 },
      })),
      series: years.map((y, i) => ({
        type: 'heatmap', coordinateSystem: 'calendar', calendarIndex: i,
        data: entries.filter(([d]) => d.startsWith(String(y))),
      })),
    };
  }, [counts, years, palette]);

  return (
    <ChartCard
      id="activity"
      defaultTitle="Activity calendar"
      defaultDescription="Every day I committed code, darker on busier days."
      footer={(
        <p className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted">
          <span><b className="text-ink">{num(stats.activeDays)}</b> active days</span>
          <span><b className="text-ink">{num(stats.longestStreak)}</b> days in a row at most</span>
          {stats.busiestDay && <span>busiest: <b className="text-ink">{day(stats.busiestDay)}</b> ({num(stats.busiestCount)} commits)</span>}
        </p>
      )}
    >
      <EChart option={option} height={years.length * YEAR_HEIGHT + 40} />
    </ChartCard>
  );
}
