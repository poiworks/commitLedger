/**
 * steps.js – things that span the whole page: the job badge in the header,
 * the status pill on each step, step 6's "Open review" button, and what
 * steps 6 and 7 have produced – per project (state.projects, from
 * publish.export_overview: each project's review and its export status).
 */
import { $, el } from '../core/web/dom.js';
import { send } from '../core/web/api.js';
import { isBusy, subscribe } from '../core/web/app-store.js';

const PILL_TEXT = { done: 'done', todo: 'to do', partial: 'in progress', ready: 'ready', stale: 'needs redo' };
// pill element id → [key in state.steps, step section id]
const PILLS = {
  p2: ['connect', 's2'], p3: ['collect', 's3'], p4: ['seal', 's4'],
  p5: ['timestamp', 's5'], p6: ['review', 's6'], p7: ['export', 's7'],
};

function render(s) {
  const running = s.job.running;
  $('jobBadge').textContent = running
    ? '● Running: ' + s.job.labels[running]
    : s.job.last ? `Last: ${s.job.last.label} – ${s.job.last.message}` : 'Idle';
  $('logFile').textContent = $('logFile').title = s.logFile || '';

  for (const [pillId, [key, stepId]] of Object.entries(PILLS)) {
    const state = s.steps[key];
    $(pillId).className = 'pill ' + state;
    $(pillId).textContent = PILL_TEXT[state] || state;
    $(stepId).classList.toggle('done', state === 'done');
  }

  // Step 6 works on the commits that are finished so far, even while a job is
  // still collecting (e.g. a repo you just added): the review only reads
  // finished commits, and the database allows reading while the job writes.
  const finished = (s.counts.done || 0) + (s.counts.skipped || 0);
  const waiting = (s.counts.pending || 0) + (isBusy(s) ? 1 : 0);
  $('openReview').disabled = finished === 0;
  if (!$('reviewMsg').dataset.busy) {
    $('reviewMsg').textContent = finished && waiting
      ? `Collecting isn't finished: the review shows the ${finished.toLocaleString()} commits finished so far. `
      + 'Open it again when collecting is done to include the rest.'
      : '';
  }

  // The page polls every 2 s; redraw these two tables only when their data
  // changed, so they don't flicker (or lose a text selection) on every poll.
  const key = JSON.stringify([s.projects, s.steps.export]);
  if (key !== shown) {
    shown = key;
    renderReview(s.projects);
    renderExport(s.projects, s.steps.export);
  }
}

let shown = null;             // what steps 6 and 7 last drew

const EXPORT = {
  current: ['Exported · up to date', 'var(--ok)'],
  changed: ['Changed since export: export again', 'var(--warn)'],
  none: ['Not exported yet', 'var(--muted)'],
  'left-out': ['Left out', 'var(--muted)'],
};

/** Step 6: the projects and what you've written for each. */
function renderReview(projects) {
  let box = $('reviewInfo');
  if (!box) {                         // older app.html without the placeholder
    box = el('div', { id: 'reviewInfo' });
    $('openReview').closest('.row').after(box);
  }
  if (!projects) {
    box.replaceChildren();
    return;
  }
  const out = projects.filter((p) => p.status === 'left-out').length;
  box.replaceChildren(
    el('p', {
      class: 'note', style: 'margin:10px 0 6px', text: `${projects.length} project${projects.length === 1 ? '' : 's'}`
        + (out ? ` · ${out} left out` : '') + ' · each is reviewed and exported on its own'
    }),
    el('table', {},
      el('thead', {}, el('tr', {}, ['Project', 'Repos', 'Commits', 'Notes', '★'].map((t, i) => el('th', { style: i ? '' : '', text: t })))),
      el('tbody', {}, projects.map((p) => el('tr', { style: p.status === 'left-out' ? 'color:var(--muted)' : '' },
        el('td', { text: p.name }),
        el('td', { class: 'n', text: p.repos }),
        el('td', { class: 'n', text: p.commits.toLocaleString() }),
        el('td', { class: 'n', text: `${p.notes} / ${p.periods}`, title: 'Periods with a note' }),
        el('td', { class: 'n', text: p.featured }))))));
}

/** Step 7: one line per project – where its export is and whether it's current. */
function renderExport(projects, step) {
  if (!projects || !projects.length) {
    $('exportInfo').replaceChildren(el('div', { class: 'note', text: 'Nothing exported yet. Open the review (step 6), then use Review & export at the bottom for each project.' }));
    return;
  }
  const rows = projects.map((p) => {
    const [text, colour] = EXPORT[p.status] || EXPORT.none;
    return el('tr', {},
      el('td', { text: p.name }),
      el('td', { style: `color:${colour};font-weight:600`, text: (p.status === 'current' ? '✓ ' : '') + text }),
      el('td', { class: 'mono', text: p.folder && p.status !== 'left-out' ? `${p.folder}/` : '–' }),
      el('td', { class: 'note', text: p.modified ? new Date(p.modified).toLocaleString() : '' }));
  });
  const summary = step === 'done'
    ? el('div', { class: 'msg ok', text: 'Every project is exported and up to date. Upload each folder (public.json + seals/) to the site.' })
    : step === 'stale'
      ? el('div', { class: 'msg warn', text: 'Something changed since a project was exported. Open the review, select that project and export it again.' })
      : el('div', { class: 'note', text: 'Open the review, select each project and use Review & export at the bottom.' });
  $('exportInfo').replaceChildren(
    el('table', {},
      el('thead', {}, el('tr', {}, ['Project', 'Export', 'Folder', 'Written'].map((t) => el('th', { text: t })))),
      el('tbody', {}, rows)),
    summary);
}

export function init() {
  $('openReview').addEventListener('click', async () => {
    const msg = $('reviewMsg');
    msg.dataset.busy = '1';            // keep this message while analysing (render() runs every 2 s)
    msg.textContent = 'Analysing words and tickets…';
    try {
      await send('/api/analyze');
      location.href = '/review';
    } catch (e) {
      msg.textContent = e.message;
      delete msg.dataset.busy;
    }
  });
  subscribe(render);
}
