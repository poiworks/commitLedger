/**
 * features/terms/tables.js – the two tables under the cloud:
 *
 *   Phrases                from commit messages; examples = messages
 *   Words from file names  from changed files;   examples = file paths
 *
 * Each row: Public checkbox (hide/show), ★ (feature), counts and dates.
 * One search box filters both. Examples are local only – never exported.
 *
 * "Hide all" / "Show all" per table act on every row that matches the search
 * (all rows when the search is empty). Hide all keeps ★ terms and turns on
 * "show hidden", so you can tick back just the ones you want – easier than
 * unticking 300 file-name words one by one.
 */
import { $, el } from '../../core/web/dom.js';
import { days, lc, num, span } from '../../core/web/format.js';
import { pageSlice, pager } from '../../core/web/pager.js';
import { changed, ps, st, view } from '../../core/web/review-store.js';
import {
  hideMany, isBlocked, isFeatured, isHidden, isPublic, publicItems, reasonNotPublic, showMany, toggleFeatured, toggleHidden,
} from './rules.js';

const PAGE_SIZE = 100;
const pages = { phrase: 0, word: 0 };
const expanded = { phrase: false, word: false };   // "Expand all" per table

function examplesCell(examples, kind) {
  if (!examples || !examples.length) return el('td', { class: 'muted', text: '—' });
  return el('td', {}, el('details', { open: expanded[kind] },
    el('summary', { text: `${examples.length} example${examples.length > 1 ? 's' : ''}` }),
    el('ul', { class: kind === 'word' ? 'paths' : 'examples' }, examples.map((x) => el('li', { text: x })))));
}

function starButton(kind, item) {
  const on = isFeatured(kind, item.text);
  return el('button', {
    class: 'star' + (on ? ' on' : ''), text: on ? '★' : '☆', disabled: isBlocked(item.text),
    title: on ? 'Featured – click to un-feature' : 'Feature: always published, shown prominently',
    onclick: () => { toggleFeatured(kind, item.text); changed(); },
  });
}

function row(kind, item) {
  const reason = reasonNotPublic(kind, item);
  const featured = isFeatured(kind, item.text);
  const box = el('input', {
    type: 'checkbox', title: reason || 'Public', checked: !reason,
    disabled: isBlocked(item.text) || (item.commits < ps().minCommits && !featured),
    onchange: () => { toggleHidden(kind, item.text); changed(); },
  });
  const cells = [
    el('td', {}, box),
    el('td', {}, starButton(kind, item)),
    el('td', {}, el('span', { class: kind === 'word' ? 'word mono' : 'word', text: item.text }),
      reason && el('div', { class: 'muted', style: 'font-size:11px', text: reason })),
    el('td', { class: 'num', text: num(item.commits) }),
  ];
  if (kind === 'phrase') cells.push(el('td', { class: 'num', text: num(item.count) }));
  cells.push(
    el('td', { text: span(item.first, item.last) }),
    el('td', { class: 'num', text: days(item.days) }),
    examplesCell(item.examples, kind));
  return el('tr', { class: (reason ? 'off' : '') + (featured ? ' featured' : '') }, cells);
}

/** The rows "Hide all" / "Show all" act on: everything matching the search, hidden or not. */
function matchingSearch(kind) {
  const q = lc($('termSearch').value.trim());
  const items = kind === 'phrase' ? view().phrases : view().words;
  return { q, texts: items.filter((i) => !q || i.text.includes(q)).map((i) => i.text) };
}

function bulkLabels(kind) {
  const { q, texts } = matchingSearch(kind);
  const visible = texts.filter((t) => !isHidden(kind, t) && !isFeatured(kind, t)).length;
  const hidden = texts.filter((t) => isHidden(kind, t)).length;
  $(kind + 'HideAll').textContent = q ? `Hide ${num(visible)} matching` : 'Hide all';
  $(kind + 'HideAll').disabled = !visible;
  $(kind + 'ShowAll').textContent = q ? `Show ${num(hidden)} matching` : 'Show all';
  $(kind + 'ShowAll').disabled = !hidden;
}

function renderTable(kind, items, rowsId, pagerId, countId) {
  const q = lc($('termSearch').value.trim());
  const showHidden = $('termShowHidden').checked;
  const matching = items.filter((i) => (!q || i.text.includes(q)) && (showHidden || isPublic(kind, i)));
  const view = pageSlice(matching, pages[kind], PAGE_SIZE);
  pages[kind] = view.page;
  $(rowsId).replaceChildren(...view.rows.map((i) => row(kind, i)));
  pager($(pagerId), matching.length, view.page, view.pages, (p) => { pages[kind] = p; render(); });
  $(countId).textContent = `· ${num(publicItems(kind).length)} public of ${num(items.length)}`;
  $(kind + 'Expand').textContent = expanded[kind] ? 'Collapse all' : 'Expand all';
  bulkLabels(kind);
}

export function render() {
  renderTable('phrase', view().phrases, 'phraseRows', 'phrasePager', 'phraseCount');
  renderTable('word', view().words, 'wordRows', 'wordPager', 'wordCount');
  $('navWords').textContent = publicItems('phrase').length + publicItems('word').length;
}

export function init() {
  $('termSearch').addEventListener('input', () => { pages.phrase = pages.word = 0; render(); });
  $('termShowHidden').addEventListener('change', () => { pages.phrase = pages.word = 0; render(); });
  for (const kind of ['phrase', 'word']) {
    $(kind + 'Expand').addEventListener('click', () => { expanded[kind] = !expanded[kind]; render(); });
    $(kind + 'HideAll').addEventListener('click', () => {
      if (hideMany(kind, matchingSearch(kind).texts)) {
        $('termShowHidden').checked = true;       // so you can tick back the ones you want
        pages[kind] = 0;
        changed();
      }
    });
    $(kind + 'ShowAll').addEventListener('click', () => {
      if (showMany(kind, matchingSearch(kind).texts)) changed();
    });
  }
}
