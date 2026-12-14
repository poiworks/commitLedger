/**
 * features/timeline/timeline.js – the "Timeline" section of the review page.
 *
 * Your work by quarter or half-year (ps().periodSize). Each period has a note
 * box: what you write there is published together with the period's totals.
 * Everything under "Jog my memory" (ticket ids, messages, keywords) stays on
 * this page – it's only there to help you write the note.
 *
 * In React terms: render() is the component's render; it rebuilds the chart and
 * the cards from st (the store) every time something changes. Typing in a note
 * does NOT re-render (that would steal the cursor) – it just updates the store,
 * the chart bar's colour and the nav count directly.
 *
 * The periods themselves are built by timeline.py during analysis
 * (st.A.periods.quarter / .half). The project selected at the top of the page
 * (store.view()) scopes it: periods, notes, tickets and the drawer's commits
 * all come from that project, and so do its settings: notes, grouping and
 * the ticket-count switch (ps()). Two helpers live next to this file:
 *   drawer.js  the right-hand panel with a period's commits in full
 *              (fetched on demand: GET /api/period?key=2023-Q1)
 *   ai.js      "Draft with AI" – Chrome's on-device model, only if available
 */
import { $, el, put } from '../../core/web/dom.js';
import { num } from '../../core/web/format.js';
import { hideTip, showTip } from '../../core/web/tooltip.js';
import { changed, ps, st, view } from '../../core/web/review-store.js';
import { publicSets } from '../terms/rules.js';
import { drawerView, loaded, loadPeriod, ticketsOf } from './drawer.js';
import * as ai from './ai.js';

const MAX_TICKETS_SHOWN = 12;      // per period in "Jog my memory"; the rest as "+N more"

// UI-only state (not saved – it resets when you reload the page):
const open = new Set();          // periods whose "Jog my memory" is open
let allOpen = false;
const showAll = new Set();       // periods showing every ticket, not only the top ones
let drawer = null;               // {key, kind: 'ticket' | 'none' | 'all', id?} – at most one open
const drafts = new Map();        // period → {busy, progress, text, error}: AI drafts waiting for you
let aiState = 'missing';         // ai.status()
let ctx = null;                  // what render() worked out, reused when one card is redrawn
let shownScope = null;           // the project the UI state above belongs to

const scope = () => view();      // all work, or the project selected at the top of the page
const size = () => (ps().periodSize === 'half' ? 'half' : 'quarter');
const periods = () => (scope().periods && scope().periods[size()]) || [];
const notes = () => (ps().periodNotes ||= {});   // the selected project's notes
const noteOf = (key) => notes()[key] || '';

/** '2023-Q3' → 'Q3 2023', '2023-H1' → 'H1 2023'. */
const shortName = (key) => `${key.slice(5)} ${key.slice(0, 4)}`;

/** A period's totals as [label, value] pairs (tickets only when included). */
function stats(p) {
  return [
    ['commits', num(p.commits)],
    ps().includeTickets && ['tickets', `${num(p.tickets)} (${num(p.newTickets)} new)`],
    ['files', num(p.files)],
    ['lines', `+${num(p.linesAdded)} −${num(p.linesRemoved)}`],
  ].filter(Boolean);
}

/** "212 commits · 41 tickets (28 new) · …" – for the chart tooltip. */
const statsLine = (p) => stats(p).map(([k, v]) => `${v} ${k}`).join(' · ');

/** The same totals as small labelled boxes, for the card header. */
const statBoxes = (p) => el('div', { class: 'pstats' },
  stats(p).map(([k, v]) => el('span', { class: 'pstat' }, el('b', { text: v }), ` ${k}`)));

// ─── Chart: one column per period, height = commits, green = has a note ───

function renderChart() {
  const list = periods();
  const max = Math.max(1, ...list.map((p) => p.commits));
  put($('periodChart'), list.map((p) => {
    const bar = el('div', { class: 'pbar' + (noteOf(p.period).trim() ? ' noted' : ''), id: `bar-${p.period}` });
    bar.style.height = `${Math.max(p.commits ? 3 : 0, Math.round((p.commits / max) * 100))}%`;
    const showYear = /Q1|H1/.test(p.period) || p === list[0];
    return el('div', {
      class: 'pcol',
      onmousemove: (e) => showTip(e, `${shortName(p.period)} · ${p.label} · ${statsLine(p)}`),
      onmouseleave: hideTip,
      onclick: () => $(`period-${p.period}`).scrollIntoView({ behavior: 'smooth', block: 'center' }),
    },
    el('div', { class: 'pbarbox' }, bar),
    el('div', { class: 'plabel', text: p.period.slice(5) }),
    el('div', { class: 'pyear', text: showYear ? p.period.slice(0, 4) : '' }));
  }));
}

/** Update what depends on notes without a full redraw (used while typing). */
function syncNoteMarks() {
  const list = periods().filter((p) => p.commits);
  const written = list.filter((p) => noteOf(p.period).trim()).length;
  $('navTimeline').textContent = list.length ? `${written}/${list.length}` : '';
  $('periodNoteCount').textContent = `· ${written} of ${list.length} with a note`;
  $('timelineSummary').textContent = list.length ? `${written} of ${list.length} periods have a note` : 'No periods yet';
  for (const p of periods()) {
    const bar = $(`bar-${p.period}`);
    if (bar) bar.classList.toggle('noted', !!noteOf(p.period).trim());
  }
}

// ─── Cards ──────────────────────────────────────────────────────────────

/** Redraw one card in place (drawer opened, draft arrived…) without touching the others. */
function refreshCard(key) {
  const node = $(`period-${key}`);
  const p = periods().find((x) => x.period === key);
  if (node && p) node.replaceWith(card(p));
}

function openDrawer(key, view) {
  const same = drawer && drawer.key === key && drawer.kind === view.kind && drawer.id === view.id;
  const before = drawer && drawer.key;
  drawer = same ? null : { key, ...view };
  if (before && before !== key) refreshCard(before);
  refreshCard(key);
  if (!same && !loaded(key, st.scope)) loadPeriod(key, st.scope).then(() => refreshCard(key)).catch((e) => alertCard(key, e));
}

function closeDrawer() {
  const key = drawer && drawer.key;
  drawer = null;
  if (key) refreshCard(key);
}

function alertCard(key, e) {
  drafts.set(key, { error: `Could not load commits: ${e.message}` });
  refreshCard(key);
}

const isActive = (key, kind, id) => drawer && drawer.key === key && drawer.kind === kind && drawer.id === id;

/** Local-only context for writing the note: keywords, tickets, messages – each opens the drawer. */
function memory(p) {
  const { sets, generic, ticketById } = ctx;
  const keep = (set) => (t) => set.has(t) && !generic.has(t);
  const phrases = p.phrases.filter(keep(sets.phrases));
  const areas = p.areas.filter(keep(sets.words));
  const words = p.words.filter((w) => keep(sets.words)(w) && !areas.includes(w));
  const full = showAll.has(p.period) && loaded(p.period, st.scope);
  const tickets = full ? ticketsOf(full) : p.ticketList.slice(0, MAX_TICKETS_SHOWN);
  const more = p.tickets - tickets.length;
  const withoutTicket = full ? full.commits.filter((c) => !c.tickets.length).length : null;

  const ticketRow = (t) => {
    const info = ticketById.get(t.id);
    const hint = info && [...info.phrases.filter(keep(sets.phrases)), ...info.words.filter(keep(sets.words))][0];
    const example = t.message || (info && info.examples[0]);
    return el('li', {
      class: 'clickable' + (isActive(p.period, 'ticket', t.id) ? ' active' : ''),
      title: 'Show these commits',
      onclick: () => openDrawer(p.period, { kind: 'ticket', id: t.id }),
    },
    el('span', { class: 'mono', text: t.id }),
    el('span', { class: 'tcount', text: ` · ${t.commits} commit${t.commits === 1 ? '' : 's'}` }),
    hint && el('span', { class: 'tag', text: hint }),
    example && el('div', { class: 'msg', text: example }));
  };

  const showAllTickets = () => {
    showAll.add(p.period);
    loadPeriod(p.period, st.scope).then(() => refreshCard(p.period)).catch((e) => alertCard(p.period, e));
  };

  const details = el('details', { class: 'memory' },
    el('summary', { text: 'Jog my memory · stays on this page' }),
    el('div', { class: 'mem-actions' },
      el('button', { class: 'link' + (isActive(p.period, 'all') ? ' active' : ''), text: `Browse all ${num(p.commits - p.merges)} commits →`,
        onclick: () => openDrawer(p.period, { kind: 'all' }) })),
    (phrases.length > 0 || areas.length > 0 || words.length > 0) && el('div', { class: 'mem-terms' },
      areas.map((a) => el('span', { class: 'tag area', text: a, title: 'folder' })),
      phrases.map((t) => el('span', { class: 'tag', text: t })),
      words.map((w) => el('span', { class: 'tag mono', text: w }))),
    tickets.length > 0 && el('ul', { class: 'mem-tickets' }, tickets.map(ticketRow)),
    more > 0 && el('button', { class: 'link mem-more', text: `Show all ${num(p.tickets)} tickets`, onclick: showAllTickets }),
    (p.examples.length > 0 || withoutTicket > 0) && el('div', { class: 'mem-none' },
      el('button', { class: 'link' + (isActive(p.period, 'none') ? ' active' : ''),
        text: withoutTicket ? `Commits without a ticket (${withoutTicket}) →` : 'Commits without a ticket →',
        onclick: () => openDrawer(p.period, { kind: 'none' }) }),
      el('ul', { class: 'examples' }, p.examples.map((m) => el('li', { text: m })))));
  details.open = allOpen || open.has(p.period) || (drawer && drawer.key === p.period);
  details.addEventListener('toggle', () => { if (details.open) open.add(p.period); else open.delete(p.period); });
  return details;
}

// ─── AI drafts (only shown when Chrome's on-device model is usable) ─────

const aiReady = () => ['available', 'downloadable', 'downloading'].includes(aiState);

/** Ask the model for one period. Returns when the draft (or an error) is stored. */
async function runDraft(p) {
  const key = p.period;
  drafts.set(key, { busy: true, progress: '' });
  refreshCard(key);
  const progress = (loaded01) => {
    const d = drafts.get(key);
    if (d && d.busy) d.progress = `downloading the model ${Math.round(loaded01 * 100)}%`;
    const tag = $(`ai-status-${key}`);
    if (tag) tag.textContent = `Writing… (${d.progress})`;
  };
  try {
    const data = await loadPeriod(key, st.scope);
    const text = await ai.draft(ai.buildInput(p, data.commits), noteOf(key), progress);
    drafts.set(key, { text });
    aiState = 'available';
  } catch (e) {
    drafts.set(key, { error: `AI draft failed: ${e.message}` });
  }
  refreshCard(key);
}

function aiBox(p) {
  if (!aiReady() && !drafts.get(p.period)) return null;
  const key = p.period;
  const d = drafts.get(key) || {};
  const button = el('button', {
    class: 'ai-btn',
    disabled: !!d.busy,
    text: noteOf(key).trim() ? '✨ Improve my note with AI' : '✨ Draft with AI',
    title: aiState === 'available' ? 'Runs on this computer' : 'The first click on an AI button will make Chrome download its model, which is a few GB.',
    onclick: () => runDraft(p),
  });
  const row = el('div', { class: 'ai-row' }, aiReady() && button,
    d.busy && el('span', { class: 'ai-status', id: `ai-status-${key}`, text: `Writing…${d.progress ? ` (${d.progress})` : ''}` }),
    d.error && el('span', { class: 'ai-error', text: d.error }));
  if (!d.text) return row;

  const problems = ai.draftProblems(d.text);
  const use = () => {
    notes()[key] = d.text;
    drafts.delete(key);
    changed({ rerender: false });
    syncNoteMarks();
    refreshCard(key);
  };
  return el('div', {}, row,
    el('div', { class: 'ai-draft' },
      el('div', { class: 'ai-label', text: 'AI draft, from your commits on this computer. Read it before using it.' }),
      el('p', { text: d.text }),
      problems.length > 0 && el('div', { class: 'ai-error', text: `Contains ${problems.join(', ')}: the leak check will refuse it. Edit it after using it.` }),
      el('div', { class: 'ai-actions' },
        el('button', { class: 'primary', text: noteOf(key).trim() ? 'Replace my note' : 'Use this', onclick: use }),
        el('button', { text: 'Try again', onclick: () => runDraft(p) }),
        el('button', { text: 'Discard', onclick: () => { drafts.delete(key); refreshCard(key); } }))));
}

/** "Draft every empty period": one after another, so the model isn't overloaded. */
async function draftAll() {
  const todo = periods().filter((p) => p.commits && !noteOf(p.period).trim() && !(drafts.get(p.period) || {}).text);
  const btn = $('aiDraftAll');
  btn.disabled = true;
  for (let i = 0; i < todo.length; i++) {
    $('aiAllState').textContent = `Drafting ${i + 1} of ${todo.length}…`;
    await runDraft(todo[i]);
  }
  $('aiAllState').textContent = todo.length ? `${todo.length} drafts ready – review each one below.` : 'Every period already has a note or a draft.';
  btn.disabled = false;
}

// What the hint under the Timeline controls says, per ai.status(). Until the
// model is on this computer the hint is a yellow notice, so the download
// (a few GB) never comes as a surprise.
const AI_HINTS = {
  available: ['hint', 'AI drafts are written by Chrome\'s on-device model. Nothing leaves this computer.'],
  downloadable: ['notice', 'The first click on an AI button will make Chrome download its model, which is a few GB. After that, drafts are written on this computer and nothing leaves it. Your commit text is never sent: only the model is downloaded, from Google.'],
  downloading: ['notice', 'Chrome is downloading its on-device model (a few GB). AI drafts work once it has finished; nothing you write is sent.'],
  missing: ['hint', 'AI drafts need Chrome 148 or later on a desktop that can run Chrome\'s on-device model. Everything else works without it.'],
  unavailable: ['hint', 'Chrome\'s on-device model can\'t run here (not enough memory, disk space or GPU, or turned off by policy). Everything else works without it.'],
};

function renderAiControls() {
  $('aiDraftAll').hidden = !aiReady();
  const [cls, text] = AI_HINTS[aiState] || AI_HINTS.unavailable;
  $('aiHint').className = cls;
  $('aiHint').textContent = text;
}

// ─── Card ───────────────────────────────────────────────────────────────

function card(p) {
  const head = el('div', { class: 'phead' },
    el('strong', { class: 'pname', text: shortName(p.period) }),
    el('span', { class: 'prange', text: p.label }),
    p.commits ? statBoxes(p) : el('span', { class: 'pstats', text: 'No commits' }));
  if (!p.commits && !noteOf(p.period)) return el('div', { class: 'period empty', id: `period-${p.period}` }, head);

  const note = el('textarea', {
    rows: 3,
    placeholder: 'What did you build, ship, fix or lead in these months? Published with this period.',
  });
  note.value = noteOf(p.period);
  note.addEventListener('input', () => {
    if (note.value.trim()) notes()[p.period] = note.value;
    else delete notes()[p.period];
    changed({ rerender: false });
    syncNoteMarks();
  });

  const main = el('div', { class: 'pmain' }, note, p.commits > 0 && aiBox(p), p.commits > 0 && memory(p));
  const hasDrawer = drawer && drawer.key === p.period;
  return el('div', { class: 'period' + (hasDrawer ? ' with-drawer' : ''), id: `period-${p.period}` }, head,
    el('div', { class: 'pbody' }, main, hasDrawer && drawerView(drawer, loaded(p.period, st.scope), closeDrawer)));
}

export function render() {
  if (shownScope !== st.scope) {    // another project selected: its own cards, drawer and drafts
    shownScope = st.scope;
    drawer = null;
    drafts.clear();
    open.clear();
    showAll.clear();
  }
  $('periodSize').value = size();
  $('includeTickets').checked = !!ps().includeTickets;
  $('periodExpand').textContent = allOpen ? 'Collapse all' : 'Expand all';
  renderAiControls();

  if (!st.A.periods) {
    put($('periodList'), el('div', { class: 'notice', text: 'This analysis is from an older version. Go back to Steps and open the review again to rebuild it.' }));
    return;
  }
  ctx = {
    sets: publicSets(),
    generic: new Set([...scope().phrases, ...scope().words].filter((i) => i.generic).map((i) => i.text)),
    ticketById: new Map(scope().tickets.map((t) => [t.id, t])),
  };
  if (drawer && !periods().some((p) => p.period === drawer.key)) drawer = null;   // grouping changed
  renderChart();
  put($('periodList'), periods().map(card));
  syncNoteMarks();
}

export function init() {
  $('periodSize').addEventListener('change', (e) => { ps().periodSize = e.target.value; changed(); });
  $('includeTickets').addEventListener('change', (e) => { ps().includeTickets = e.target.checked; changed(); });
  $('periodExpand').addEventListener('click', () => {
    allOpen = !allOpen;
    open.clear();
    render();
  });
  $('aiDraftAll').addEventListener('click', draftAll);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer) closeDrawer(); });
  ai.status().then((s) => { aiState = s; render(); });
}
