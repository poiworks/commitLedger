/**
 * seal.js – steps 4 and 5: seals (per repo, in batches) and their timestamps.
 *
 * Step 4 shows each repo with its seal batches: batch 1 is its first seal;
 * batch 2, 3… seal commits a later refresh brought in, so older commits keep
 * their earlier timestamp. "Seal new commits" seals whatever isn't sealed yet.
 * Step 5 timestamps every batch that has no proof yet.
 *
 * Data: the status poll (app-store) → s.seal from features/seal/seal.py's seal_state().
 */
import { $, el, put } from '../../core/web/dom.js';
import { num, when } from '../../core/web/format.js';
import { isBusy, runJob, subscribe } from '../../core/web/app-store.js';

const repoLabel = (repo) => repo.split(':').slice(1).join(':') || repo;
// Inline styles: app.css stays as it is (it has your own edits).
const MUTED = 'color:var(--muted)';
const OK = 'color:var(--ok);font-weight:600';
const WARN = 'color:var(--warn);font-weight:600';
const monthYear = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '');

function batchLine(b) {
  return el('div', { style: 'padding:2px 0' },
    el('b', { text: `Batch ${b.batch}` }),
    ` · ${num(b.count)} commits · ${monthYear(b.firstDate)} – ${monthYear(b.lastDate)} · sealed ${when(b.createdAt)}`,
    !b.current && el('span', { style: WARN, text: ' · changed since: will be sealed again' }));
}

function renderSeal(s) {
  const seal = s.seal || { repos: [], batches: 0, unsealed: 0, stale: 0 };
  const rows = seal.repos.map((r) => el('tr', {},
    el('td', { class: 'mono', text: repoLabel(r.repo) }),
    el('td', {}, r.batches.length ? r.batches.map(batchLine) : el('span', { style: MUTED, text: 'not sealed yet' })),
    el('td', { class: 'n' },
      r.pending ? el('span', { style: MUTED, text: `${num(r.pending)} waiting for details` })
        : r.unsealed ? el('b', { text: `${num(r.unsealed)} to seal` }) : el('span', { style: OK, text: '✓' }))));
  put($('sealInfo'),
    seal.legacy && el('div', { class: 'msg warn', text: 'You have a seal from an earlier version (one for everything). Sealing now makes one per repo and keeps the old files in seal/legacy/.' }),
    rows.length
      ? el('table', {},
          el('thead', {}, el('tr', {}, el('th', { text: 'Repo' }), el('th', { text: 'Seals' }), el('th', { style: 'text-align:right', text: 'New' }))),
          el('tbody', {}, rows))
      : el('div', { class: 'note', text: 'Collect commits and their details first (step 3).' }));
  const todo = seal.unsealed + seal.stale;
  $('runSeal').textContent = seal.batches ? (todo ? 'Seal new commits' : 'Everything sealed') : 'Seal';
  $('runSeal').disabled = isBusy(s) || !todo;
}

function renderTimestamp(s) {
  const seal = s.seal || { repos: [], unstamped: 0, batches: 0 };
  const lines = seal.repos.flatMap((r) => r.batches.map((b) => el('tr', {},
    el('td', { class: 'mono', text: `${repoLabel(r.repo)} · batch ${b.batch}` }),
    el('td', {}, b.stamped
      ? [el('span', { style: OK, text: `✓ ${when(b.stampedAt)}` }), el('span', { style: MUTED, text: ` · ${b.calendars} calendars` })]
      : el('span', { class: 'hash', style: MUTED, text: b.current ? `not yet · will send only ${b.root.slice(0, 16)}…` : 'seal again first' })))));
  put($('stampInfo'),
    lines.length
      ? [el('table', {},
          el('thead', {}, el('tr', {}, el('th', { text: 'Seal' }), el('th', { text: 'Timestamp' }))),
          el('tbody', {}, lines)),
        seal.unstamped === 0 && el('div', { class: 'msg ok', text: 'Every seal is timestamped. Proofs are pending in Bitcoin and confirmed within a few hours.' })]
      : el('div', { class: 'note', text: 'Seal first (step 4).' }));
  $('runStamp').textContent = seal.unstamped ? `Timestamp ${seal.unstamped} new seal${seal.unstamped === 1 ? '' : 's'}` : 'Timestamp';
  $('runStamp').disabled = isBusy(s) || !seal.unstamped;
}

export function init() {
  $('runSeal').addEventListener('click', () => runJob('seal'));
  $('runStamp').addEventListener('click', () => runJob('timestamp'));
  subscribe((s) => { renderSeal(s); renderTimestamp(s); });
}
