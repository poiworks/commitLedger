/** format.js – numbers and dates as people read them. */
const nf = new Intl.NumberFormat('en-US');
export const num = (n) => (n == null ? '–' : nf.format(n));

/** 12400 → "12.4k", 2100000 → "2.1M". */
export function compact(n) {
  if (n == null) return '–';
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

export function day(iso) {
  if (!iso) return '–';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function monthYear(iso) {
  if (!iso) return '–';
  return new Date(iso).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
}

/** Time between two ISO dates as "4 yr 5 mo". */
export function span(fromIso, toIso) {
  if (!fromIso || !toIso) return '–';
  const a = new Date(fromIso), b = new Date(toIso);
  let months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) months -= 1;
  const y = Math.floor(months / 12), m = months % 12;
  return [y && `${y} yr`, m && `${m} mo`].filter(Boolean).join(' ') || 'under a month';
}
