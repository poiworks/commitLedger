/**
 * data.js – turn public.json's commit rows into what the charts need.
 * Pure functions (no React, no DOM), so they're easy to test: data.test.js.
 *
 *   dailyCounts(commits)   → { 'YYYY-MM-DD': commits }        activity calendar
 *   monthly(commits)       → [{ month, commits, added, removed, files }], gaps filled
 *   yearsBetween(a, b)     → [2021, 2022, …]
 *   mixHex(a, b, t)        → colour between two hex colours (0 = a, 1 = b)
 *
 * Dates are taken as written in public.json (UTC), first 10 characters.
 */

export function dailyCounts(commits) {
  const out = {};
  for (const c of commits) {
    const d = c.date.slice(0, 10);
    out[d] = (out[d] || 0) + 1;
  }
  return out;
}

const nextMonth = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
};

export function monthly(commits) {
  const by = new Map();
  for (const c of commits) {
    const m = c.date.slice(0, 7);
    const row = by.get(m) || { month: m, commits: 0, added: 0, removed: 0, files: 0 };
    row.commits += 1;
    row.added += c.added || 0;
    row.removed += c.removed || 0;
    row.files += c.files || 0;
    by.set(m, row);
  }
  if (!by.size) return [];
  const months = [...by.keys()].sort();
  const out = [];
  for (let m = months[0]; m <= months[months.length - 1]; m = nextMonth(m)) {
    out.push(by.get(m) || { month: m, commits: 0, added: 0, removed: 0, files: 0 });
  }
  return out;
}

export function yearsBetween(fromIso, toIso) {
  const out = [];
  for (let y = Number(fromIso.slice(0, 4)); y <= Number(toIso.slice(0, 4)); y++) out.push(y);
  return out;
}

export function mixHex(a, b, t) {
  const pa = a.match(/\w\w/g).map((x) => parseInt(x, 16));
  const pb = b.match(/\w\w/g).map((x) => parseInt(x, 16));
  const k = Math.min(1, Math.max(0, t));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * k).toString(16).padStart(2, '0')).join('');
}

/**
 * Activity stats from dailyCounts(): active days, busiest day, longest run of
 * consecutive active days.
 */
export function activityStats(counts) {
  const days = Object.keys(counts).sort();
  let longest = 0, run = 0, prev = null, busiest = null;
  for (const d of days) {
    const t = Date.parse(`${d}T00:00:00Z`);
    run = prev !== null && t - prev === 86400000 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = t;
    if (!busiest || counts[d] > counts[busiest]) busiest = d;
  }
  return { activeDays: days.length, longestStreak: longest, busiestDay: busiest, busiestCount: busiest ? counts[busiest] : 0 };
}
