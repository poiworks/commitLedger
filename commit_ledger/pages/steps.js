/**
 * steps.js – things that span the whole page: the job badge in the header,
 * the status pill on each step, step 6's "Open review" button and step 7.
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

  // Step 6 needs every commit's details first.
  $('openReview').disabled = isBusy(s) || !s.total || s.counts.pending > 0;

  // Step 7 happens on the review page; here we only show the result.
  $('exportInfo').replaceChildren(s.steps.export === 'done'
    ? el('div', { class: 'msg ok', text: 'Written: ' + s.paths.public })
    : el('div', { class: 'note', text: 'Not written yet.' }));
}

export function init() {
  $('openReview').addEventListener('click', async () => {
    $('reviewMsg').textContent = 'Analysing words and tickets…';
    try {
      await send('/api/analyze');
      location.href = '/review';
    } catch (e) {
      $('reviewMsg').textContent = e.message;
    }
  });
  subscribe(render);
}
