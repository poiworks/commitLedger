/**
 * features/timeline/drawer.js – the panel that slides in on the right of a
 * period card and lists commits in full: date, repo, the whole message, and
 * the files changed. Opened by clicking a ticket, "Commits without a ticket"
 * or "Browse all commits" under "Jog my memory".
 *
 * The commits come from GET /api/period?key=2023-Q1 (server.py → timeline.py),
 * fetched once per period and kept in memory. Local only, like the rest of
 * "Jog my memory": nothing here is published.
 *
 *   loadPeriod(key, project?)  → Promise of {period, label, commits: [...]}
 *   loaded(key, project?)      → that data if it's already here, else undefined
 *       project = a project id (only its repos' commits) or '' for all work
 *   drawerView(view, data, onClose) → the drawer element
 *       view = {key, kind: 'ticket' | 'none' | 'all', id?}
 */
import { el } from '../../core/web/dom.js';
import { getJSON } from '../../core/web/api.js';
import { day, num } from '../../core/web/format.js';

const promises = new Map();
const data = new Map();

export function loadPeriod(key, project = '') {
  const id = `${project}|${key}`;
  if (!promises.has(id)) {
    const q = `key=${encodeURIComponent(key)}` + (project ? `&project=${encodeURIComponent(project)}` : '');
    promises.set(id, getJSON(`/api/period?${q}`)
      .then((d) => { data.set(id, d); return d; })
      .catch((e) => { promises.delete(id); throw e; }));
  }
  return promises.get(id);
}

export const loaded = (key, project = '') => data.get(`${project}|${key}`);

/** Forget fetched commits (after the projects were regrouped). */
export function forget() {
  promises.clear();
  data.clear();
}

/** The commits a view shows. */
export function commitsFor(view, d) {
  if (view.kind === 'ticket') return d.commits.filter((c) => c.tickets.includes(view.id));
  if (view.kind === 'none') return d.commits.filter((c) => !c.tickets.length);
  return d.commits;
}

/** Tickets of a period from its full commit list: [{id, commits, message}], most commits first. */
export function ticketsOf(d) {
  const by = new Map();
  for (const c of d.commits) {
    for (const id of c.tickets) {
      const t = by.get(id) || { id, commits: 0, message: c.message.split('\n')[0] };
      t.commits += 1;
      by.set(id, t);
    }
  }
  return [...by.values()].sort((a, b) => b.commits - a.commits || (a.id < b.id ? -1 : 1));
}

function commitView(c) {
  const [subject, ...rest] = c.message.split('\n');
  const body = rest.join('\n').trim();
  return el('div', { class: 'dc' },
    el('div', { class: 'dc-head' },
      el('span', { class: 'dc-date', text: day(c.date) }),
      el('span', { class: 'mono dc-repo', text: c.repo }),
      el('span', { class: 'dc-lines' },
        el('span', { class: 'plus', text: `+${num(c.linesAdded)}` }), ' ',
        el('span', { class: 'minus', text: `−${num(c.linesRemoved)}` }))),
    el('div', { class: 'dc-subject', text: subject }),
    body && el('div', { class: 'dc-body', text: body }),
    c.files.length > 0 && el('details', { class: 'dc-files' },
      el('summary', { text: `${c.files.length} file${c.files.length === 1 ? '' : 's'}` }),
      el('ul', {}, c.files.map((f) => el('li', {},
        el('span', { class: 'mono', text: f.path }),
        el('span', { class: 'dc-flines', text: ` +${f.added} −${f.removed}` }))))));
}

export function drawerView(view, d, onClose) {
  const head = (title) => el('div', { class: 'drawer-head' },
    el('strong', { text: title }),
    el('button', { class: 'drawer-close', title: 'Close', text: '×', onclick: onClose }));

  if (!d) return el('aside', { class: 'drawer' }, head('Loading…'), el('div', { class: 'drawer-empty', text: 'Loading commits…' }));

  const list = commitsFor(view, d);
  const title = view.kind === 'ticket' ? `${view.id} · ${list.length} commit${list.length === 1 ? '' : 's'}`
    : view.kind === 'none' ? `Without a ticket · ${list.length}` : `All commits · ${list.length}`;
  const items = list.map(commitView);

  // Filter in place (no redraw, so the search box keeps focus).
  const search = el('input', { type: 'search', placeholder: 'Filter messages and files…' });
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    list.forEach((c, i) => {
      const hay = (c.message + ' ' + c.files.map((f) => f.path).join(' ')).toLowerCase();
      items[i].hidden = q !== '' && !hay.includes(q);
    });
  });

  return el('aside', { class: 'drawer' },
    head(title),
    list.length > 5 && el('div', { class: 'drawer-search' }, search),
    el('div', { class: 'drawer-list' }, items.length ? items : el('div', { class: 'drawer-empty', text: 'No commits.' })));
}
