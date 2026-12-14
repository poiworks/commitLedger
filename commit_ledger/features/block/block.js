/**
 * block.js – block terms: anything confidential (client name, codenames…).
 * A term removes every word, phrase and ticket containing it, and the
 * server refuses to publish if it appears anywhere in the output.
 * Per project: each project has its own list (ps().blockTerms).
 */
import { $, el } from '../../core/web/dom.js';
import { lc } from '../../core/web/format.js';
import { changed, ps, view } from '../../core/web/review-store.js';

/** How much a term would remove – shown before and after adding it. */
function matchesOf(term) {
  const t = lc(term);
  const { phrases, words, tickets } = view();    // the selected project
  const count = (list) => list.filter((x) => lc(x.text ?? x.id).includes(t)).length;
  const inExamples = (list) => list.reduce((n, x) => n + (x.examples || []).filter((e) => lc(e).includes(t)).length, 0);
  return {
    phrases: count(phrases),
    words: count(words),
    tickets: tickets.filter((x) => lc(x.id).includes(t)).length,
    messages: inExamples(tickets) + inExamples(phrases),
    files: inExamples(words),
  };
}

const summary = (m) => `${m.phrases} phrases, ${m.words} words, ${m.tickets} tickets`;

function add() {
  const value = $('blockInput').value.trim();
  if (value && !ps().blockTerms.some((t) => lc(t) === lc(value))) ps().blockTerms.push(value);
  $('blockInput').value = '';
  $('blockPreview').textContent = '';
  changed();
}

function preview() {
  const value = $('blockInput').value.trim();
  if (!value) { $('blockPreview').textContent = ''; return; }
  const m = matchesOf(value);
  $('blockPreview').textContent = `would remove ${summary(m)} · seen in ${m.messages} example messages, ${m.files} example files`;
}

export function render() {
  $('blockChips').replaceChildren(...ps().blockTerms.map((term) => {
    const m = matchesOf(term);
    return el('span', { class: 'chip block', title: `removes ${summary(m)}` },
      `${term} · ${summary(m)}`,
      el('button', { text: '×', title: 'Remove', onclick: () => {
        ps().blockTerms = ps().blockTerms.filter((x) => x !== term);
        changed();
      } }));
  }));
  $('navBlock').textContent = ps().blockTerms.length || '';
}

export function init() {
  $('blockInput').addEventListener('input', preview);
  $('blockInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  $('blockAdd').addEventListener('click', add);
}
