/**
 * tickets.js – the ticket table (public name, note, keywords) and the
 * timeline of the biggest tickets.
 */
import { $, el } from '../../core/web/dom.js';
import { lc, num, span } from '../../core/web/format.js';
import { pageSlice, pager } from '../../core/web/pager.js';
import { hideTip, showTip } from '../../core/web/tooltip.js';
import { changed, st, toggleIn } from '../../core/web/review-store.js';
import { isBlocked, publicSets, ticketAliases, ticketIsPublic } from '../terms/rules.js';

const PAGE_SIZE = 100;
const SVG = 'http://www.w3.org/2000/svg';

let page = 0;
let expanded = false;

const SORTS = {
  first: (a, b) => a.first.localeCompare(b.first),
  commits: (a, b) => b.commits - a.commits,
  days: (a, b) => b.days - a.days,
  lines: (a, b) => (b.linesAdded + b.linesRemoved) - (a.linesAdded + a.linesRemoved),
};

/** Your public name + note for a ticket. Reading never stores anything… */
const noteOf = (id) => st.R.ticketNotes[id] || { label: '', note: '' };

/** …only typing does: save one field, and drop the note again once both are empty. */
function setNote(id, field, value) {
  const note = { ...noteOf(id), [field]: value };
  if (note.label || note.note) st.R.ticketNotes[id] = note;
  else delete st.R.ticketNotes[id];
  changed({ rerender: false });   // typing doesn't redraw (it would steal the cursor) – it only saves
}

function matches(t, q) {
  return !q || lc(t.id).includes(q) || [...(t.phrases || []), ...(t.words || [])].some((k) => k.includes(q)) ||
    t.examples.some((x) => lc(x).includes(q)) || lc(noteOf(t.id).label).includes(q);
}

function publicNameLine(t, pub, aliases) {
  if (!pub) return isBlocked(t.id) ? 'blocked' : 'hidden';
  return st.R.showTicketIds ? 'published as-is' : 'public: ' + aliases.get(t.id);
}

/** Keyword tags: phrases, then file-name words (monospace); struck through if not public. */
function keywordTags(t, sets) {
  const tag = (text, isPublicTerm, kind) => el('span', {
    class: 'tag' + (kind === 'word' ? ' mono' : ''), text,
    // title: isPublicTerm ? 'public' : 'not public',
    // style: isPublicTerm ? '' : 'text-decoration:line-through;opacity:.6',
  });
  return [...(t.phrases || []).map((p) => tag(p, sets.phrases.has(p), 'phrase')),
  ...(t.words || []).map((w) => tag(w, sets.words.has(w), 'word'))];
}

function ticketRow(t, sets, aliases) {
  const pub = ticketIsPublic(t);
  const note = noteOf(t.id);
  const box = el('input', {
    type: 'checkbox', checked: pub, disabled: !st.R.includeTickets || isBlocked(t.id),
    onchange: () => { toggleIn(st.R.hiddenTickets, t.id); changed(); }
  });
  const label = el('input', {
    type: 'text', placeholder: 'e.g. Invoice PDF export', value: note.label,
    oninput: (e) => setNote(t.id, 'label', e.target.value)
  });
  const noteBox = el('textarea', {
    rows: 3, placeholder: 'What you built, your role, the outcome… (public)',
    oninput: (e) => setNote(t.id, 'note', e.target.value)
  });
  noteBox.value = note.note;

  return el('tr', { class: pub ? '' : 'off' },
    el('td', {}, box),
    el('td', {}, el('div', { class: 'mono word', text: t.id }), el('div', { class: 'alias', text: publicNameLine(t, pub, aliases) })),
    el('td', {}, label),
    el('td', { class: 'num', text: num(t.commits) }),
    el('td', { text: span(t.first, t.last) }),
    el('td', { class: 'num', text: num(t.days) }),
    el('td', { class: 'num' },
      el('span', { style: 'color:var(--ok)', text: '+' + num(t.linesAdded) }), ' ',
      el('span', { style: 'color:var(--err)', text: '−' + num(t.linesRemoved) })),
    el('td', {}, keywordTags(t, sets)),
    el('td', {}, el('details', { open: expanded }, el('summary', { text: 'Note & Messages' }),
      el('div', { style: 'min-width:280px;margin-top:6px' }, noteBox,
        el('div', { class: 'muted', style: 'font-size:12px;margin-top:6px', text: 'Your commit messages (private, for context):' }),
        el('ul', { class: 'examples' }, t.examples.map((x) => el('li', { text: x })))))));
}

/** Timeline: the 40 public tickets with the most commits, as bars across your whole period. */
function renderTimeline() {
  const box = $('gantt');
  const list = st.A.tickets.filter(ticketIsPublic).sort(SORTS.commits).slice(0, 40).sort(SORTS.first);
  if (!list.length) { box.replaceChildren(); return; }

  const t0 = Date.parse(st.A.summary.firstCommit);
  const t1 = Math.max(Date.parse(st.A.summary.lastCommit), t0 + 86400000);
  const W = box.clientWidth || 900, ROW = 14, LABEL_W = 110, H = list.length * ROW + 24;
  const x = (iso) => LABEL_W + ((Date.parse(iso) - t0) / (t1 - t0)) * (W - LABEL_W - 10);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('height', H);
  const add = (tag, attrs, text) => {
    const n = document.createElementNS(SVG, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text) n.textContent = text;
    svg.append(n);
    return n;
  };

  for (let y = new Date(t0).getFullYear() + 1; Date.parse(`${y}-01-01`) < t1; y++) {   // year lines
    const gx = x(`${y}-01-01T00:00:00Z`);
    add('line', { x1: gx, x2: gx, y1: 0, y2: H - 16, stroke: '#ebe9e3' });
    add('text', { x: gx + 3, y: H - 4, 'font-size': 10, fill: '#8a877f' }, String(y));
  }
  const aliases = ticketAliases();
  list.forEach((t, i) => {
    const y = i * ROW + 2;
    const name = noteOf(t.id).label || (st.R.showTicketIds ? t.id : aliases.get(t.id));
    add('text', { x: 0, y: y + 9, 'font-size': 10, fill: '#6b6a66' }, name.length > 18 ? name.slice(0, 17) + '…' : name);
    const bar = add('rect', { x: x(t.first), y, width: Math.max(3, x(t.last) - x(t.first)), height: 9, rx: 2, fill: '#2f5d50', opacity: 0.8 });
    bar.addEventListener('mousemove', (e) => showTip(e, `${name} · ${t.commits} commits · ${t.days} days · ${span(t.first, t.last)}`));
    bar.addEventListener('mouseleave', hideTip);
  });
  box.replaceChildren(el('div', {
    class: 'muted', style: 'font-size:12px;margin-bottom:4px',
    text: `Timeline of your ${list.length} biggest public tickets (by commits)`
  }), svg);
}

export function render() {
  const q = lc($('ticketSearch').value.trim());
  const sorted = st.A.tickets.filter((t) => matches(t, q)).sort(SORTS[$('ticketSort').value]);
  const view = pageSlice(sorted, page, PAGE_SIZE);
  page = view.page;
  const sets = publicSets(), aliases = ticketAliases();
  $('ticketRows').replaceChildren(...view.rows.map((t) => ticketRow(t, sets, aliases)));
  pager($('ticketPager'), sorted.length, page, view.pages, (p) => { page = p; render(); });
  $('navTickets').textContent = st.R.includeTickets ? st.A.tickets.filter(ticketIsPublic).length : 'off';
  renderTimeline();
  $('ticketExpand').textContent = expanded ? 'Collapse all' : 'Expand all';
}

export { renderTimeline };

export function init() {
  $('ticketSearch').addEventListener('input', () => { page = 0; render(); });
  $('ticketSort').addEventListener('change', () => { page = 0; render(); });
  $('includeTickets').addEventListener('change', (e) => { st.R.includeTickets = e.target.checked; changed(); });
  $('showTicketIds').addEventListener('change', (e) => {
    if (e.target.checked && !confirm('Publish the real ticket ids (e.g. ENC-20938)? Many NDAs treat these as internal. Aliases like T-001 are safer.')) {
      e.target.checked = false;
      return;
    }
    st.R.showTicketIds = e.target.checked;
    changed();
  });
  $('ticketExpand').addEventListener('click', () => { expanded = !expanded; render(); });
}
