/**
 * EChart.jsx – a minimal React wrapper around ECharts.
 *
 *   <EChart option={option} height={320} />
 *
 * Renders as SVG (crisp in the PDF later, and on any screen), re-applies the
 * option when it changes, follows the container's width, and cleans up on
 * unmount. Only the chart types we use are imported, which keeps the bundle small.
 * Add a chart type: import it below and add it to echarts.use([...]).
 */
import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, HeatmapChart, LineChart } from 'echarts/charts';
import {
  CalendarComponent, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent, VisualMapComponent,
} from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';

echarts.use([
  BarChart, HeatmapChart, LineChart,
  CalendarComponent, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent, VisualMapComponent,
  SVGRenderer,
]);

export default function EChart({ option, height = 320 }) {
  const el = useRef(null);
  const chart = useRef(null);

  useEffect(() => {
    chart.current = echarts.init(el.current, null, { renderer: 'svg' });
    const ro = new ResizeObserver(() => chart.current && chart.current.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      chart.current.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current.setOption(option, { notMerge: true });
  }, [option]);

  useEffect(() => {
    if (chart.current) chart.current.resize();
  }, [height]);

  return <div ref={el} style={{ height, width: '100%' }} />;
}
