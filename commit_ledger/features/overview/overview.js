/**
 * overview.js – the summary tiles at the top of the review page.
 */
import { $, el, put } from '../../core/web/dom.js';
import { day, days, num } from '../../core/web/format.js';
import { view } from '../../core/web/review-store.js';
import { publicItems } from '../terms/rules.js';

const tile = (label, value, sub) =>
  el('div', { class: 'stat' }, el('div', { class: 'k', text: label }), el('div', { class: 'v', text: value }),
    sub && el('div', { class: 's', text: sub }));

export function render() {
  const A = view();   // all work, or the selected project
  const s = A.summary;
  const total = Math.round((Date.parse(s.lastCommit) - Date.parse(s.firstCommit)) / 86400000) + 1;
  $('stats').replaceChildren(
    tile('First commit', day(s.firstCommit)),
    tile('Last commit', day(s.lastCommit), days(total) + ' in total'),
    tile('Commits', num(s.commits)),
    tile('Tickets', num(s.tickets)),
    tile('Lines', '+' + num(s.linesAdded), '−' + num(s.linesRemoved) + ' removed'),
    tile('Public phrases', num(publicItems('phrase').length), `of ${num(A.phrases.length)} found`),
    tile('File-name words', num(publicItems('word').length), `public, of ${num(A.words.length)}`));

  const c = A.coverage || {};
  put($('coverageNotice'), c.withMessage < c.commits &&
    el('div', { class: 'notice', text: `${num(c.commits - c.withMessage)} commits have no message, so they add no phrases.` }));
}
