/**
 * details.js – the person's details as shown: what they typed on the site,
 * falling back to what public.json carries (profile, first/last commit).
 *
 *   effectiveDetails(saved, record) → { name, role, employer, start, end, location, email, link, about }
 *   start / end are 'YYYY-MM' strings.
 */
export function effectiveDetails(saved, record) {
  const p = record?.profile || {};
  const s = record?.summary || {};
  const pick = (k, fallback) => (saved[k] != null && saved[k] !== '' ? saved[k] : fallback || '');
  return {
    name: pick('name', p.name),
    role: pick('role', p.headline),
    employer: pick('employer'),
    start: pick('start', s.firstCommit && s.firstCommit.slice(0, 7)),
    end: pick('end', s.lastCommit && s.lastCommit.slice(0, 7)),
    location: pick('location'),
    email: pick('email'),
    link: pick('link'),
    about: pick('about', p.about),
  };
}

/** '2021-06' → 'Jun 2021'. */
export function monthLabel(ym) {
  if (!/^\d{4}-\d{2}$/.test(ym || '')) return '';
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Only http(s) links are shown as links (no javascript: or other schemes). */
export function safeLink(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  const withScheme = /^https?:\/\//i.test(u) ? u : `https://${u}`;
  try {
    const parsed = new URL(withScheme);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : '';
  } catch {
    return '';
  }
}
