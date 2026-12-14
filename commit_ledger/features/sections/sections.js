/**
 * features/sections/sections.js – the collapsible sections of the review page.
 *
 * Every section has a head (chevron + title + a one-line summary) and a body.
 * Clicking the head folds the body away; the summary stays, so a folded
 * section still tells you where it stands ("3 public · ★ 2 · 14 crossed out").
 *
 * Which sections are folded is remembered per project, in this browser
 * (localStorage "commitLedger.folded": {projectId: [sectionId, …]}), so each
 * client's review keeps its own shape. Clicking a nav link unfolds its section.
 *
 * Summaries are written here for every section except the timeline (its
 * module updates its own while you type) and Review & export (projects.js,
 * from the export status).
 *
 * In React terms: render() is the effect that syncs the DOM to st.scope;
 * folding is local UI state kept outside st.R, because it's never published.
 */
import { $ } from '../../core/web/dom.js';
import { num, span } from '../../core/web/format.js';
import { ps, st, view } from '../../core/web/review-store.js';
import { publicItems } from '../terms/rules.js';

const KEY = 'commitLedger.folded';
const IDS = ['overview', 'words', 'block', 'timeline', 'about', 'publish'];
const listeners = [];

function load() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
}

function store(all) {
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private mode: not remembered */ }
}

const foldedHere = () => new Set(load()[st.scope] || []);

export const isOpen = (id) => !foldedHere().has(id);

/** Fold or unfold one section of the selected project. */
export function setOpen(id, open) {
  const all = load();
  const set = new Set(all[st.scope] || []);
  if (open) set.delete(id); else set.add(id);
  all[st.scope] = [...set];
  store(all);
  apply();
  if (open) for (const fn of listeners) fn(id);
}

/** Called with a section id whenever it's unfolded (publish.js checks when its section opens). */
export function onOpen(fn) {
  listeners.push(fn);
}

function apply() {
  const folded = foldedHere();
  for (const id of IDS) {
    const section = $(id);
    if (!section) continue;
    const open = !folded.has(id);
    section.classList.toggle('folded', !open);
    section.querySelector('.sec-toggle').setAttribute('aria-expanded', String(open));
  }
}

const plural = (n, word) => `${num(n)} ${word}${n === 1 ? '' : 's'}`;

function summaries() {
  const a = view();
  const s = ps();
  const sum = a.summary || {};
  const crossed = (s.hiddenPhrases || []).length + (s.hiddenWords || []).length;
  const featured = (s.featuredPhrases || []).length + (s.featuredWords || []).length;
  const highlights = (s.highlights || []).filter((h) => (h.title || '').trim()).length;
  return {
    overview: `${plural(sum.commits || 0, 'commit')} · ${span(sum.firstCommit, sum.lastCommit)}`,
    words: `${num(publicItems('phrase').length + publicItems('word').length)} public · ★ ${featured} · ${num(crossed)} crossed out`,
    block: s.blockTerms.length ? plural(s.blockTerms.length, 'term') : 'None yet',
    about: [(s.profile.name || '').trim() || 'No name yet', plural(highlights, 'highlight')].join(' · '),
  };
}

/** Redraw: folding for the selected project, and the summaries. */
export function render() {
  apply();
  for (const [id, text] of Object.entries(summaries())) {
    const node = $(`${id}Summary`);
    if (node) node.textContent = text;
  }
}

export function init() {
  for (const id of IDS) {
    const toggle = $(id) && $(id).querySelector('.sec-toggle');
    if (toggle) toggle.addEventListener('click', () => setOpen(id, !isOpen(id)));
  }
  // A nav link unfolds the section it points to.
  for (const a of document.querySelectorAll('nav a[href^="#"]')) {
    a.addEventListener('click', () => {
      const id = a.getAttribute('href').slice(1);
      if (IDS.includes(id) && !isOpen(id)) setOpen(id, true);
    });
  }
  $('expandAll').addEventListener('click', () => {
    const all = load();
    all[st.scope] = [];
    store(all);
    apply();
    for (const fn of listeners) for (const id of IDS) fn(id);
  });
  $('collapseAll').addEventListener('click', () => {
    const all = load();
    all[st.scope] = [...IDS];
    store(all);
    apply();
  });
}


