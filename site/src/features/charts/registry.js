/**
 * registry.js – the charts on the record page, in order. To add a chart:
 * write the component (wrap it in <ChartCard id="…">) and add a line here.
 * The id is what settings and the PDF use to refer to it.
 */
import ActivityCalendar from './ActivityCalendar.jsx';
import LinesChart from './LinesChart.jsx';
import TimelineChart from './TimelineChart.jsx';
import WordCloud from './WordCloud.jsx';

export const CHARTS = [
  { id: 'timeline', name: 'Work over time', Component: TimelineChart },
  { id: 'cloud', name: 'What I worked on', Component: WordCloud },
  { id: 'activity', name: 'Activity calendar', Component: ActivityCalendar },
  { id: 'lines', name: 'Code changed', Component: LinesChart },
];
