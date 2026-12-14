/**
 * escape.js – make user text safe inside HTML strings.
 * ECharts tooltips are HTML, and notes in public.json are typed by a person:
 * always escape them before putting them in a tooltip.
 */
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => MAP[c]);
