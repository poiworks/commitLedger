/**
 * features/terms/crossed.js – the "Crossed out" side panel.
 *
 * A project's hidden phrases and words can run into the hundreds. Instead of
 * chips under the cloud, the page shows one link, "Crossed out: 214 ›", which
 * opens a panel on the right with the selected project's crossed-out terms:
 *
 *   - search box
 *   - phrases and file-name words in two groups, most commits first
 *   - "Bring back" on each row (same as clicking it in the cloud / table)
 *
 * Esc, ×, or a click outside closes it. In React terms: open / query are
 * this component's local state; render() runs on every page redraw and only
 * redraws the panel's list while it's open (so the search box keeps focus).
 */
import { $, el, put } from '../../core/web/dom.js';
import { num } from '../../core/web/format.js';
import { changed, ps, view } from '../../core/web/review-store.js';
import { toggleHidden } from './rules.js';

let open = false;
let query = '';

/** Every crossed-out term, with its commits in the current view (undefined = not in it). */
function rows() {
  const v = view();
  const counts = new Map([
    ...v.phrases.map((p) => [`phrase:${p.text}`, p.commits]),
    ...v.words.map((w) => [`word:${w.text}`, w.commits]),
  ]);
  return [
    ...(ps().hiddenPhrases || []).map((text) => ({ kind: 'phrase', text })),
    ...(ps().hiddenWords || []).map((text) => ({ kind: 'word', text })),
  ].map((r) => ({ ...r, commits: counts.get(`${r.kind}:${r.text}`) }));
}

function row(r) {
  return el('li', {},
    el('span', { class: r.kind === 'word' ? 'mono' : '', text: r.text }),
    el('span', { class: 'side-count', text: r.commits != null ? `${num(r.commits)} commits` : 'not found any more' }),
    el('button', { class: 'link', text: 'Bring back', title: 'Show it again in this project',
      onclick: () => { toggleHidden(r.kind, r.text); changed(); } }));
}

function renderPanel() {
  const all = rows();
  const q = query.trim().toLowerCase();
  const list = all
    .filter((r) => !q || r.text.toLowerCase().includes(q))
    .sort((a, b) => (b.commits ?? -1) - (a.commits ?? -1) || a.text.localeCompare(b.text));

  $('crossedOutTitle').textContent = `Crossed out · ${num(all.length)}`;
  put($('crossedOutTabs'));
  const group = (kind, title) => {
    const items = list.filter((r) => r.kind === kind);
    return items.length > 0 && el('div', { class: 'side-group' },
      el('h4', { text: `${title} · ${num(items.length)}` }), el('ul', {}, items.map(row)));
  };
  put($('crossedOutList'), list.length
    ? [group('phrase', 'Phrases'), group('word', 'File-name words')]
    : el('p', { class: 'muted', text: q ? 'Nothing matches.' : 'Nothing crossed out here.' }));
}

function setOpen(value) {
  open = value;
  $('crossedOut').hidden = !open;
  $('crossedOutBackdrop').hidden = !open;
  if (open) {
    renderPanel();
    $('crossedOutSearch').focus();
  }
}

/** The "Crossed out: N ›" link (hidden when nothing is), and the panel if it's open. */
export function render() {
  const total = (ps().hiddenPhrases || []).length + (ps().hiddenWords || []).length;
  $('crossedOutBtn').hidden = total === 0;
  $('crossedOutBtn').textContent = `Crossed out: ${num(total)} ›`;
  if (open) renderPanel();
}

export function init() {
  $('crossedOutBtn').addEventListener('click', () => setOpen(true));
  $('crossedOutClose').addEventListener('click', () => setOpen(false));
  $('crossedOutBackdrop').addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) setOpen(false); });
  $('crossedOutSearch').addEventListener('input', (e) => { query = e.target.value; renderPanel(); });
}
