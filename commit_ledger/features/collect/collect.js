/**
 * collect.js – step 3: the per-source repo table, the details progress bar,
 * failed commits, and the Start/Resume, Stop and Retry buttons.
 */
import { $, el, put } from '../../core/web/dom.js';
import { send } from '../../core/web/api.js';
import { eta, num } from '../../core/web/format.js';
import { isBusy, refresh, runJob, subscribe } from '../../core/web/app-store.js';

/** One header row per source, then one row per repo. */
function repoRows(sources) {
  const rows = [];
  for (const src of sources) {
    const c = src.counts;
    rows.push(el('tr', { class: 'src-row' },
      el('td', { colspan: 4 },
        el('span', { class: 'prov', text: src.providerLabel }), ' ', src.label,
        el('span', { class: 'note', style: 'font-weight:400;margin-left:8px',
          text: `${num(c.done)} done · ${num(c.pending)} pending` + (c.pending ? ` · ≈ ${eta(src.etaSeconds)}` : '') }))));
    for (const r of src.repos) {
      const state = r.listing_done ? 'listed' : r.error ? r.error : r.started ? 'listing…' : 'not started';
      rows.push(el('tr', {},
        el('td', { class: 'mono', text: r.full_name.split(':').slice(1).join(':') }),   // drop "github:"
        el('td', { text: state, style: r.error ? 'color:var(--err)' : '' }),
        el('td', { class: 'n', text: num(r.pages_fetched) }),
        el('td', { class: 'n', text: `${num(r.commits_mine)} / ${num(r.commits_seen)}` })));
    }
  }
  return rows;
}

function render(s) {
  const rows = repoRows(s.sources);
  $('repoTable').replaceChildren(rows.length
    ? el('table', {},
        el('thead', {}, el('tr', {},
          el('th', { text: 'Repo' }), el('th', { text: 'Listing' }),
          el('th', { class: 'n', text: 'Pages' }), el('th', { class: 'n', text: 'Yours / scanned' }))),
        el('tbody', {}, rows))
    : el('div', { class: 'note', text: 'Add a source in step 2.' }));

  const c = s.counts;
  const finished = c.done + c.skipped + c.failed;
  put($('detailProgress'), s.total > 0 && [
    el('div', { class: 'bar' }, el('div', { style: `width:${(finished / s.total * 100).toFixed(1)}%` })),
    el('div', { class: 'note', text:
      `Details: ${num(c.done)} done · ${num(c.pending)} pending · ${num(c.skipped)} merges skipped · ${num(c.failed)} failed`
      + (c.pending ? ` · ≈ ${eta(s.etaSeconds)} left` : '') }),
  ]);

  put($('failed'), s.failedSample.map((f) =>
    el('div', { class: 'note mono', text: `failed: ${f.hash.slice(0, 10)} ${f.last_error}` })));

  const started = s.total || s.sources.some((src) => src.repos.some((r) => r.started));
  $('runCollect').textContent = started ? 'Resume' : 'Start';
  $('runCollect').disabled = isBusy(s) || s.missingSettings.length > 0;
  $('stopJob').disabled = !isBusy(s);
  $('retryFailed').hidden = !c.failed;
  $('retryFailed').disabled = isBusy(s);
}

export function init() {
  $('runCollect').addEventListener('click', () => runJob('run'));
  $('retryFailed').addEventListener('click', () => runJob('retry_failed'));
  $('stopJob').addEventListener('click', async () => { await send('/api/stop'); refresh(); });
  subscribe(render);
}
