/**
 * format.js – turning numbers and dates into short display text.
 */

/** 12345 → "12,345" (in the browser's locale). */
export const num = (n) => Number(n || 0).toLocaleString();

/** ISO date → local date and time, or "—". */
export const when = (iso) => (iso ? new Date(iso).toLocaleString() : '—');

/** ISO date → "Mar 2023". */
export const month = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

/** ISO date → "14 Mar 2023". */
export const day = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** Two ISO dates → "Mar 2023 → Nov 2024" (or one month if they match). */
export const span = (first, last) => (month(first) === month(last) ? month(first) : `${month(first)} → ${month(last)}`);

/** Seconds → "1h 30m" (for ETAs). */
export function eta(seconds) {
  const m = Math.round(seconds / 60);
  if (m < 1) return '<1m';
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

/** Days → "12 d", "8 mo" or "2.5 yr". */
export function days(n) {
  if (n < 45) return `${n} d`;
  const months = Math.round(n / 30.4);
  return months < 24 ? `${months} mo` : `${(n / 365.25).toFixed(1)} yr`;
}

/** Lower-case any value. */
export const lc = (s) => String(s).toLowerCase();
