/**
 * publish.js – "Check & publish" (step 7).
 *
 *   on load         → GET /api/export: is there an export/public.json already?
 *   Check & preview → POST /api/preview: the server builds public.json in
 *                     memory, runs its leak check and compares it with the
 *                     existing file; nothing is written.
 *   Write           → POST /api/publish: the same, and writes
 *                     export/public.json (+ root.ots) if there are no errors.
 *
 * Errors (they block writing) are listed one by one. Warnings are grouped by
 * term and folded away, so thirty "you used a word you hid in a note"
 * warnings don't bury the Write button.
 */
import { $, el, put } from '../../core/web/dom.js';
import { getJSON, send } from '../../core/web/api.js';
import { day, num, when } from '../../core/web/format.js';
import { st } from '../../core/web/review-store.js';

const MAX_ERRORS = 100;
const HIDDEN_TERM = new Set(['word you hid', 'phrase you hid']);

let existing = null;     // last known export_info() from the server

const size = (bytes) => (bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

// ─── The existing file ──────────────────────────────────────────────────

function renderFile() {
  const box = $('exportFile');
  if (!existing) { box.hidden = true; return; }
  box.hidden = false;
  box.className = 'pub-file' + (existing.exists ? ' exists' : '');
  if (!existing.exists) {
    put(box, el('span', { class: 'path', text: 'export/public.json' }), ' doesn’t exist yet.',
      el('span', { class: 'sub', text: 'Writing creates it.' }));
  } else {
    const verdict = existing.unchanged === true ? 'Writing now would produce the same content.'
      : existing.unchanged === false ? 'Writing will replace it with what you see below.'
        : 'Writing will replace it.';
    put(box, el('span', { class: 'path', text: 'export/public.json' }), ' already exists',
      el('span', { class: 'sub', text: `Written ${when(existing.modified)} · ${size(existing.bytes)} · ${num(existing.commits)} commits. ${verdict}` }));
  }
  $('publishBtn').textContent = existing.exists ? 'Replace export/public.json' : 'Write export/public.json';
}

// ─── Findings ───────────────────────────────────────────────────────────

/** "timeline[3].note" → "Jan–Mar 2022 note" etc., when the preview is at hand. */
function place(where, output) {
  const m = where.match(/^timeline\[(\d+)\]\.note$/);
  if (m && output && output.timeline[+m[1]]) return `${output.timeline[+m[1]].label} note`;
  if (where.startsWith('profile.')) return 'About you';
  const h = where.match(/^highlights\[(\d+)\]/);
  if (h) return `Highlight ${+h[1] + 1}`;
  return where;
}

function findingRow(f) {
  return el('div', { class: 'finding ' + f.level },
    el('strong', { text: f.level === 'error' ? 'Blocked: ' : 'Warning: ' }), `${f.why} `,
    f.term && el('code', { text: f.term }), f.term && ' in ', el('code', { text: f.where }),
    f.excerpt && el('div', { style: 'margin-top:2px' }, el('code', { text: '…' + f.excerpt + '…' })));
}

/** Hidden words/phrases used in your own text: one folded box, grouped by term. */
function hiddenTermGroup(list, output) {
  const groups = new Map();
  for (const f of list) {
    const g = groups.get(f.term) || { term: f.term, why: f.why, places: new Set(), count: 0 };
    g.count += 1;
    g.places.add(place(f.where, output));
    groups.set(f.term, g);
  }
  const sorted = [...groups.values()].sort((a, b) => b.count - a.count || (a.term < b.term ? -1 : 1));
  return el('details', { class: 'warn-group' },
    el('summary', { text: `${list.length} warning${list.length === 1 ? '' : 's'}: ${sorted.length} word${sorted.length === 1 ? '' : 's'} or phrase${sorted.length === 1 ? '' : 's'} you hid appear in text you wrote. This doesn’t block publishing. Click to see where.` }),
    el('div', { class: 'warn-terms' }, sorted.map((g) => el('span', { class: 'warn-term' }, el('b', { text: g.term }), ` ×${g.count}`))),
    sorted.map((g) => el('div', { class: 'warn-row' },
      el('code', { text: g.term }), ` (${g.why}) in ${[...g.places].join(', ')}`)));
}

/** Show the leak-check results (and the preview). Returns true if nothing blocks publishing. */
function showFindings(findings, output) {
  const errors = findings.filter((f) => f.level === 'error');
  const warnings = findings.filter((f) => f.level === 'warn');
  const hiddenTerms = warnings.filter((f) => HIDDEN_TERM.has(f.why));
  const otherWarnings = warnings.filter((f) => !HIDDEN_TERM.has(f.why));

  put($('findings'),
    errors.length
      ? el('div', { class: 'finding error', text: `${errors.length} problem${errors.length === 1 ? '' : 's'} must be fixed before writing:` })
      : el('div', { class: 'finding ok', text: 'No blocking problems. Ready to write.' }),
    errors.slice(0, MAX_ERRORS).map(findingRow),
    errors.length > MAX_ERRORS && el('div', { class: 'muted', text: `…and ${errors.length - MAX_ERRORS} more` }),
    otherWarnings.map(findingRow),
    hiddenTerms.length > 0 && hiddenTermGroup(hiddenTerms, output));

  if (output) {
    const s = output.summary;
    $('previewSummary').replaceChildren(el('p', { class: 'muted', text:
      `Will publish: ${num(output.commits.length)} commits, ${output.words.length} words, ${output.phrases.length} phrases, ` +
      `${output.timeline.length} periods (${output.timeline.filter((p) => p.note).length} with a note), ${output.highlights.length} highlights · ${day(s.firstCommit)} → ${day(s.lastCommit)}` }));
    $('jsonOut').textContent = JSON.stringify(output, null, 2);
    $('jsonDetails').hidden = false;
  }
  return errors.length === 0;
}

// ─── Actions ────────────────────────────────────────────────────────────

async function check() {
  $('publishState').textContent = 'Checking…';
  $('publishResult').replaceChildren();
  try {
    const data = await send('/api/preview', st.R);
    const ok = showFindings(data.findings, data.output);
    existing = data.existing || existing;
    renderFile();
    $('publishBtn').disabled = !ok;
    $('publishState').textContent = ok ? '' : 'Fix the blocked items, then check again.';
    const ots = data.output && data.output.seal.timestamp
      ? ', and copies the timestamp proof next to it as root.ots.' : '. No timestamp yet (step 5), so no root.ots.';
    $('publishHelp').textContent = !ok ? 'Fix the blocked items above first.'
      : (existing && existing.exists ? 'Replaces the existing file' : 'Creates the file') + ots;
  } catch (e) {
    $('publishState').textContent = e.message;
  }
}

async function write() {
  $('publishState').textContent = 'Writing…';
  const before = existing && existing.exists ? existing.modified : null;
  try {
    const data = await send('/api/publish', st.R);
    showFindings(data.findings);
    $('publishState').textContent = '';
    if (!data.written) {
      $('publishResult').replaceChildren(el('div', { class: 'finding error', text: 'Not written. See the blocked items above.' }));
      return;
    }
    existing = data.existing;
    renderFile();
    $('publishBtn').disabled = true;     // written: check again before the next write
    $('publishHelp').textContent = 'Done. Change something and check again to write a new version.';
    $('publishResult').replaceChildren(el('div', { class: 'pub-done' },
      data.replaced ? `✓ Replaced ${data.path}` : `✓ Written ${data.path}`,
      el('span', { class: 'sub', text:
        (before ? `The previous file (from ${when(before)}) was overwritten. ` : '') +
        (data.ots ? 'root.ots is next to it. Upload both files to the site.' : 'There is no timestamp yet (step 5), so there is no root.ots. Upload public.json to the site.') })));
  } catch (e) {
    $('publishState').textContent = e.message;
  }
}

export function init() {
  $('checkBtn').addEventListener('click', check);
  $('publishBtn').addEventListener('click', write);
  getJSON('/api/export').then((info) => { existing = info; renderFile(); }).catch(() => {});
}
