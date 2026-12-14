/**
 * features/projects/projects.js – which project you're reviewing, and how
 * repos are grouped into projects.
 *
 * Three places on the review page:
 *   - the project bar (always visible): one tab per project with its export
 *     status – not exported yet / up to date / changed since export / left out.
 *     Clicking a tab scopes the whole page to that project (store.selectScope).
 *   - Project details (first section): the selected project's public name and
 *     description, its repos, dates, where it's exported, and "leave out".
 *   - "Manage projects" (side panel): group repos into projects (Move to).
 *
 * Data (see projects.py):
 *   st.A.repos      every repo with commits (local names, counts, dates)
 *   st.A.projects   the grouping the analysis was built with, each with its
 *                   own phrases, tickets and periods
 *   st.R.projects   what you set: [{id, name, description, repos, hidden}]
 *                   (repos not listed there are their own project, id "repo:<repo>")
 *   st.R.projectSettings   {project id: {minCommits, hiddenPhrases, …, profile, highlights}}
 *
 * Export status comes from the server (GET /api/exports), which builds each
 * project's file in memory from the saved review.json and compares it with
 * export/<project>/public.json. It's refreshed after every save and export.
 *
 * Renaming or describing a project just saves. Moving a repo changes the
 * grouping, so it also re-runs the analysis (store.reanalyse()).
 *
 * In React terms: render() rebuilds these parts from st; typing in a name or
 * description updates st.R without a redraw (so the cursor stays put).
 */
import { $, el, put } from '../../core/web/dom.js';
import { getJSON } from '../../core/web/api.js';
import { num, span, when } from '../../core/web/format.js';
import { changed, reanalyse, selectScope, st } from '../../core/web/review-store.js';
import { forget } from '../timeline/drawer.js';

const AUTO = 'repo:';

const entries = () => (st.R.projects ||= []);
const entryOf = (id) => entries().find((e) => e.id === id);
const newId = () => 'p-' + Math.random().toString(36).slice(2, 8);
const repoInfo = (repo) => (st.A.repos || []).find((r) => r.repo === repo) || { repo, label: repo, commits: 0 };

/**
 * Projects as shown and published, in order: the analysis grouping with your
 * current names / descriptions / hidden flags. `index` counts published
 * projects only, like projects.py's display_name().
 */
export function projectList() {
  let shown = 0;
  return (st.A.projects || []).map((p) => {
    const e = entryOf(p.id) || {};
    const hidden = !!e.hidden;
    const index = hidden ? -1 : shown++;
    const defaultName = st.A.exportRepoNames
      ? p.repos.map((r) => repoInfo(r).label.split('/').pop()).join(' + ')
      : hidden ? p.repos.map((r) => repoInfo(r).label.split('/').pop()).join(' + ')   // local only: never exported
        : `Project ${index + 1}`;
    return { ...p, name: (e.name || '').trim(), description: e.description || '', hidden, defaultName,
      display: (e.name || '').trim() || defaultName };
  });
}

/**
 * The review.json entry for a project, created if it's still an automatic
 * one-repo project. It keeps the automatic id ("repo:<repo>"), so naming it
 * doesn't change the grouping and needs no new analysis.
 */
function materialise(p) {
  let e = entryOf(p.id);
  if (!e) {
    e = { id: p.id, name: '', description: '', repos: [...p.repos], hidden: false };
    entries().push(e);
  }
  return e;
}

/**
 * After repos move: an entry with a "repo:X" id must hold exactly X. If it now
 * holds anything else it gets a fresh id, and its settings go with it.
 */
function normalise() {
  st.R.projects = entries().filter((e) => (e.repos || []).length);
  for (const e of st.R.projects) {
    if (e.id.startsWith(AUTO) && !(e.repos.length === 1 && e.id === AUTO + e.repos[0])) {
      const id = newId();
      for (const store of [st.R.projectSettings || {}, st.R.projectNotes || {}]) {
        if (store[e.id]) {
          store[id] = store[e.id];
          delete store[e.id];
        }
      }
      if (st.scope === e.id) st.scope = id;
      e.id = id;
    }
  }
}

/** Move a repo to another project ('new' = a project of its own with a fresh id, 'own' = automatic). */
function moveRepo(repo, target) {
  const list = projectList();
  for (const e of entries()) e.repos = (e.repos || []).filter((r) => r !== repo);
  if (target === 'new') {
    entries().push({ id: newId(), name: '', description: '', repos: [repo], hidden: false });
  } else if (target !== 'own') {
    const p = list.find((x) => x.id === target);
    const e = materialise({ ...p, repos: p.repos.filter((r) => r !== repo) });
    if (!e.repos.includes(repo)) e.repos.push(repo);
  }
  normalise();
  forget();          // the drawer's cached commits were for the old grouping
  reanalyse().then(() => refreshStatuses(0));
}

/** Typing in a name / description: store it and save, without a redraw (keeps the cursor). */
function edit(p, field, value) {
  materialise(p)[field] = value;
  changed({ rerender: false });
}

function repoRow(repo, p, list) {
  const info = repoInfo(repo);
  const select = el('select', { 'aria-label': `Project for ${info.label}` },
    list.map((x) => el('option', { value: x.id, text: x.id === p.id ? `${x.display} (here)` : x.display })),
    p.repos.length > 1 && el('option', { value: 'own', text: 'A project of its own' }),
    el('option', { value: 'new', text: 'New project…' }));
  select.value = p.id;
  select.addEventListener('change', () => select.value !== p.id && moveRepo(repo, select.value));
  return el('tr', {},
    el('td', { class: 'mono', text: info.label }),
    el('td', { class: 'num', text: num(info.commits) }),
    el('td', { text: span(info.first, info.last) }),
    el('td', {}, el('label', { class: 'move' }, 'Move to ', select)));
}

// ─── Export status (the tabs) ────────────────────────────────────────────

let statuses = {};          // {projectId: {status, modified, folder}} from GET /api/exports
let statusTimer = null;

const STATUS_TEXT = {
  none: 'Not exported yet',
  current: 'Exported · up to date',
  changed: 'Changed since export',
  'left-out': 'Left out',
};

/** Ask the server again (debounced): after a save, after an export, after regrouping. */
export function refreshStatuses(delay = 300) {
  clearTimeout(statusTimer);
  statusTimer = setTimeout(async () => {
    try {
      statuses = await getJSON('/api/exports');
    } catch { return; }
    renderTabs();
    renderDetails();
  }, delay);
}

export const statusOf = (id) => statuses[id] || null;

function renderTabs() {
  const list = projectList();
  put($('projectTabs'), list.map((p) => {
    const st8 = statusOf(p.id);
    const on = p.id === st.scope;
    const kind = p.hidden ? 'left-out' : st8 ? st8.status : '';
    return el('button', { class: 'ptab' + (on ? ' on' : '') + (p.hidden ? ' out' : ''), role: 'tab',
      'aria-selected': String(on), title: STATUS_TEXT[kind] || '',
      onclick: () => !on && selectScope(p.id) },
      el('span', { class: 'ptab-name', text: p.display }),
      el('span', { class: `ptab-status s-${kind || 'unknown'}`, text: STATUS_TEXT[kind] || '…' }));
  }));
  const s = statusOf(st.scope);
  $('navPublish').textContent = s ? { none: 'to do', current: '✓', changed: 'redo', 'left-out': '' }[s.status] : '';
  $('publishSummary').textContent = s ? STATUS_TEXT[s.status] + (s.modified ? ` · ${when(s.modified)}` : '') : '';
}

// ─── Project details (first section) ─────────────────────────────────────

function renderDetails() {
  const list = projectList();
  const p = list.find((x) => x.id === st.scope);
  const box = $('details');
  if (!p) { box.replaceChildren(); return; }
  // Don't rebuild while you're typing in it: that would move the cursor.
  if (box.contains(document.activeElement) && box.dataset.project === p.id) {
    const status = box.querySelector('.pd-status');
    if (status) status.replaceWith(statusLine(p));
    return;
  }
  box.dataset.project = p.id;

  const name = el('input', { type: 'text', value: p.name, placeholder: p.defaultName, 'aria-label': 'Public name', class: 'pd-name' });
  name.addEventListener('input', () => { edit(p, 'name', name.value); renderTabs(); });
  name.addEventListener('change', () => changed());
  const description = el('input', { type: 'text', value: p.description, 'aria-label': 'Description',
    placeholder: 'One line: what it is, e.g. “Customer-facing billing web app”' });
  description.addEventListener('input', () => edit(p, 'description', description.value));
  const hidden = el('input', { type: 'checkbox' });
  hidden.checked = p.hidden;
  hidden.addEventListener('change', () => { materialise(p).hidden = hidden.checked; changed(); refreshStatuses(800); });

  const repos = p.repos.map((r) => repoInfo(r).label);
  box.replaceChildren(
    el('div', { class: 'pd-top' },
      el('label', { class: 'pd-field grow' }, el('span', { text: 'Public name' }), name),
      el('label', { class: 'switch pd-out' }, hidden, 'Leave out of the export')),
    el('label', { class: 'pd-field' }, el('span', { text: 'Description (optional, published)' }), description),
    el('div', { class: 'pd-meta' },
      el('span', {}, el('b', { text: `${repos.length} repo${repos.length === 1 ? '' : 's'}: ` }),
        el('span', { class: 'mono', text: repos.join(', ') }), ' (repo names stay on this computer)'),
      el('span', { text: `${num(p.summary.commits)} commits · ${span(p.summary.firstCommit, p.summary.lastCommit)} · ${num(p.summary.tickets)} tickets` })),
    statusLine(p));
}

function statusLine(p) {
  const s = statusOf(p.id);
  const kind = p.hidden ? 'left-out' : s ? s.status : '';
  return el('div', { class: 'pd-status' },
    el('span', { class: `ptab-status s-${kind || 'unknown'}`, text: STATUS_TEXT[kind] || 'Checking export…' }),
    s && s.folder && !p.hidden && el('span', { class: 'mono', text: ` ${s.folder}/public.json` }),
    s && s.modified && !p.hidden && el('span', { class: 'muted', text: ` · written ${when(s.modified)}` }),
    p.hidden
      ? el('span', { class: 'muted', text: ' Its commits stay in the seal, but it gets no export.' })
      : el('a', { href: '#publish', class: 'pd-go', text: 'Go to Review & export →',
        onclick: () => document.querySelector('nav a[href="#publish"]').click() }));
}

// ─── "Manage projects" side panel ─────────────────────────────────────────

function openPanel(open) {
  $('projectsPanel').hidden = !open;
  $('projectsBackdrop').hidden = !open;
  if (open) render();
}

function card(p, list) {
  const name = el('input', { type: 'text', value: p.name, placeholder: p.defaultName, 'aria-label': 'Project name' });
  name.addEventListener('input', () => edit(p, 'name', name.value));
  name.addEventListener('change', () => changed());   // on leaving the box: redraw, so "Move to" lists and the Timeline's View show the new name
  const description = el('input', { type: 'text', value: p.description, 'aria-label': 'Project description',
    placeholder: 'One line: what it is, e.g. “Customer-facing billing web app”' });
  description.addEventListener('input', () => edit(p, 'description', description.value));
  const hidden = el('input', { type: 'checkbox' });
  hidden.checked = p.hidden;
  hidden.addEventListener('change', () => { materialise(p).hidden = hidden.checked; changed(); });
  const settings = (st.R.projectSettings || {})[p.id] || {};
  const notes = Object.values(settings.periodNotes || {}).filter((n) => String(n).trim()).length;

  return el('div', { class: 'proj' + (p.hidden ? ' proj-hidden' : '') + (st.scope === p.id ? ' proj-selected' : ''), id: `proj-${p.id}` },
    el('div', { class: 'proj-head' },
      el('label', { class: 'proj-name' }, el('span', { text: 'Public name' }), name),
      el('label', { class: 'switch' }, hidden, 'Leave out of the export'),
      el('button', { class: st.scope === p.id ? 'primary' : '', text: st.scope === p.id ? 'Reviewing' : 'Review this project',
        onclick: () => { openPanel(false); if (st.scope !== p.id) selectScope(p.id); } })),
    el('label', { class: 'proj-desc' }, el('span', { text: 'Description (optional)' }), description),
    el('table', { class: 'proj-repos' },
      el('thead', {}, el('tr', {}, el('th', { text: 'Repo (stays local)' }), el('th', { class: 'num', text: 'Commits' }),
        el('th', { text: 'Active' }), el('th', { text: '' }))),
      el('tbody', {}, p.repos.map((r) => repoRow(r, p, list)))),
    el('div', { class: 'proj-foot' },
      `${num(p.summary.commits)} commits · ${span(p.summary.firstCommit, p.summary.lastCommit)}`
      + ` · ${num(p.summary.tickets)} tickets · ${notes} timeline note${notes === 1 ? '' : 's'}`,
      p.hidden && el('span', { class: 'proj-out', text: 'Left out: its commits stay in the seal, but it gets no page and no name.' })));
}

export function render() {
  if (!st.A.projects) {
    put($('details'), el('div', { class: 'notice', text: 'This analysis is from an older version. Go back to Steps and open the review again to rebuild it.' }));
    return;
  }
  const list = projectList();
  renderTabs();
  renderDetails();
  if ($('projectsPanel').hidden) return;          // the panel is drawn only while open
  const repos = (st.A.repos || []).length;
  $('projectSummary').textContent = `${repos} repo${repos === 1 ? '' : 's'} in ${list.length} project${list.length === 1 ? '' : 's'}`
    + (list.some((p) => p.hidden) ? ` · ${list.filter((p) => p.hidden).length} left out` : '');
  put($('projectList'), list.map((p) => card(p, list)));
}

export function init() {
  $('manageProjects').addEventListener('click', () => openPanel(true));
  $('projectsClose').addEventListener('click', () => openPanel(false));
  $('projectsBackdrop').addEventListener('click', () => openPanel(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('projectsPanel').hidden) openPanel(false); });
  refreshStatuses(0);
}
