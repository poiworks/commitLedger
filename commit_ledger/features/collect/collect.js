/**
 * collect.js – step 3: the per-source repo table (listing, then details per
 * repo), the details progress bar with the latest fetched commits, failed
 * commits, and the Start/Resume, Stop and Retry buttons.
 *
 * The "Latest" list shows repo, short hash, date and totals – never commit
 * messages, so the page is safe to screen-share or record.
 */
import { $, el, put } from '../../core/web/dom.js';
import { send } from '../../core/web/api.js';
import { eta, num } from '../../core/web/format.js';

const short = (key) => key.split(':').slice(1).join(':');     // drop "github:"
import { isBusy, refresh, runJob, subscribe } from '../../core/web/app-store.js';

/** "412 / 901" and a thin bar: this repo's commits with details (done, skipped, failed, outside) out of yours. */
function detailsCell(r, active) {
  const d = r.details;
  const total = d.done + d.pending + d.failed + d.skipped + d.outside;
  if (!total) return el('span', { class: 'note', text: '–' });
  const finished = total - d.pending;
  return el('div', { style: 'min-width:130px' },
    el('div', { class: 'note', style: 'display:flex;justify-content:space-between;gap:8px' },
      el('span', { text: `${num(finished)} / ${num(total)}` + (d.failed ? ` · ${num(d.failed)} failed` : '') }),
      el('span', { text: active ? 'fetching…' : d.pending ? '' : '✓' })),
    el('div', { class: 'bar', style: 'height:4px;margin:2px 0 0' },
      el('div', { style: `width:${(finished / total * 100).toFixed(1)}%` })));
}

/** The repo being fetched: the newest fetched commit's repo, while a job runs and it still has pending commits. */
let fetching = null;

/** One header row per source, then one row per repo. */
function repoRows(sources) {
  const rows = [];
  for (const src of sources) {
    const c = src.counts;
    rows.push(el('tr', { class: 'src-row' },
      el('td', { colspan: 5 },
        el('span', { class: 'prov', text: src.providerLabel }), ' ', src.label,
        el('span', {
          class: 'note', style: 'font-weight:400;margin-left:8px',
          text: `${num(c.done)} done · ${num(c.pending)} pending` + (c.pending ? ` · ≈ ${eta(src.etaSeconds)}` : '')
        }))));
    for (const r of src.repos) {
      const state = r.listing_done ? 'listed' : r.error ? r.error : r.started ? 'listing…' : 'not started';
      rows.push(el('tr', { style: r.full_name === fetching ? 'background:var(--accent-soft, #eef3fa)' : '' },
        el('td', { class: 'mono', text: short(r.full_name) }),
        el('td', { text: state, style: r.error ? 'color:var(--err)' : '' }),
        el('td', { class: 'n', text: num(r.pages_fetched) }),
        el('td', { class: 'n', text: `${num(r.commits_mine)} / ${num(r.commits_seen)}` }),
        el('td', {}, detailsCell(r, r.full_name === fetching))));
    }
  }
  return rows;
}

/** "Latest": the last few commits fetched, newest first – like listing's pages, one line per commit. */
function latest(s) {
  if (!s.recentFetched.length || !(isBusy(s) || s.counts.pending)) return null;
  return el('div', { class: 'note', style: 'margin-top:6px' },
    el('div', { text: isBusy(s) ? 'Latest:' : 'Last fetched:' }),
    s.recentFetched.map((c) => el('div', { class: 'mono', style: 'font-size:12px' + (c.status === 'failed' ? ';color:var(--err)' : '') },
      `${short(c.repo).split('/').pop()}  ${c.hash.slice(0, 10)}  ${c.date.slice(0, 10)}  `
      + (c.status === 'failed' ? `failed: ${c.last_error}`
        : `${num(c.files_changed)} file${c.files_changed === 1 ? '' : 's'}  +${num(c.lines_added)} −${num(c.lines_removed)}`))));
}

function render(s) {
  const last = s.recentFetched[0];
  const repo = last && s.sources.flatMap((src) => src.repos).find((r) => r.full_name === last.repo);
  fetching = isBusy(s) && repo && repo.details.pending ? repo.full_name : null;

  const rows = repoRows(s.sources);
  $('repoTable').replaceChildren(rows.length
    ? el('table', {},
      el('thead', {}, el('tr', {},
        el('th', { text: 'Repo' }), el('th', { text: 'Listing' }),
        el('th', { class: 'n', text: 'Pages' }), el('th', { class: 'n', text: 'Yours / scanned' }),
        el('th', { text: 'Details' }))),
      el('tbody', {}, rows))
    : el('div', { class: 'note', text: 'Add a source in step 2.' }));

  const c = s.counts;
  const finished = c.done + c.skipped + c.failed + (c.outside || 0);
  put($('detailProgress'), s.total > 0 && [
    el('div', { class: 'bar' }, el('div', { style: `width:${(finished / s.total * 100).toFixed(1)}%` })),
    el('div', {
      class: 'note', text:
        `Details: ${num(c.done)} done · ${num(c.pending)} pending · ${num(c.skipped)} merges skipped · ${num(c.failed)} failed`
        + (c.outside ? ` · ${num(c.outside)} outside your working window` : '')
        + (c.pending ? ` · ≈ ${eta(s.etaSeconds)} left` : '')
    }),
    // latest(s),
  ]);

  put($('failed'), s.failedSample.map((f) =>
    el('div', { class: 'note mono', text: `failed: ${f.hash.slice(0, 10)} ${f.last_error}` })));

  // Every repo listed and every commit fetched: running again checks each repo
  // for commits made since the last run (collect.py's top-up).
  const repos = s.sources.flatMap((src) => src.repos);
  const started = s.total || repos.some((r) => r.started);
  const complete = repos.length > 0 && repos.every((r) => r.listing_done) && !c.pending;
  $('runCollect').textContent = complete ? 'Check for new commits' : started ? 'Resume' : 'Start';
  $('runCollect').title = complete ? 'Lists only commits made since the last run. New ones get details, then their own seal batch in step 4.' : '';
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
