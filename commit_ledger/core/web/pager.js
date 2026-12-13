/**
 * pager.js – "‹ Prev  page 2 / 5  Next ›" under a long table.
 */
import { el, put } from './dom.js';
import { num } from './format.js';

/**
 * Draw the pager into `node`. `go(page)` is called when a button is clicked.
 */
export function pager(node, total, page, pages, go) {
  put(node,
    el('span', { text: `${num(total)} rows` }),
    pages > 1 && el('button', { text: '‹ Prev', disabled: page === 0, onclick: () => go(page - 1) }),
    pages > 1 && el('span', { text: `page ${page + 1} / ${pages}` }),
    pages > 1 && el('button', { text: 'Next ›', disabled: page >= pages - 1, onclick: () => go(page + 1) }));
}

/** Rows for one page, and the page number clamped to what exists. */
export function pageSlice(rows, page, size) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(page, pages - 1);
  return { rows: rows.slice(p * size, p * size + size), page: p, pages };
}
