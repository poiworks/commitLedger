/**
 * chartBase.js – the parts of every ECharts option that come from the theme:
 * font, text and axis colours. Charts merge their own option on top.
 *
 * Kept next to colors.css on purpose: if the site's greys change, change them
 * here too (ECharts draws in SVG and can't read Tailwind classes).
 */
export const CHART_TEXT = '#334155';   // = --color-body
export const CHART_MUTED = '#64748b';  // = --color-muted
export const CHART_LINE = '#e2e8f0';   // = --color-line
export const CHART_FONT = 'Lato, ui-sans-serif, system-ui, sans-serif';

export function baseOption(palette) {
  return {
    color: palette.series,
    textStyle: { fontFamily: CHART_FONT, color: CHART_TEXT },
    grid: { left: 8, right: 16, top: 24, bottom: 8, containLabel: true },
    tooltip: {
      backgroundColor: '#0f1b2d',
      borderWidth: 0,
      textStyle: { color: '#fff', fontFamily: CHART_FONT, fontSize: 12 },
      extraCssText: 'border-radius:8px; box-shadow:0 6px 24px rgba(15,27,45,.18); max-width:340px; white-space:normal;',
    },
    animationDuration: 500,
  };
}

/** Axis styling shared by bar / line charts. */
export const axisStyle = {
  axisLine: { lineStyle: { color: CHART_LINE } },
  axisTick: { show: false },
  axisLabel: { color: CHART_MUTED, fontFamily: CHART_FONT },
  splitLine: { lineStyle: { color: CHART_LINE, type: 'dashed' } },
};
