/**
 * publish.js – "Review & export" (step 7), the last section of the page.
 *
 * Per project: everything here is for the project selected at the top of the
 * page, and writes export/<project>/public.json + seals/*.ots.
 *
 *   on load / project change → GET /api/export?project=<id>: is there one already?
 *   the check        → POST /api/preview: the server builds public.json in
 *                      memory, runs its leak check and compares it with the
 *                      existing file; nothing is written. It runs by itself
 *                      when this section is on screen (and unfolded) and
 *                      something changed since the last check. "Check again"
 *                      forces it.
 *   Export           → POST /api/publish: the same, and writes
 *                      export/<project>/public.json + seals/*.ots if there are no errors.
 *
 * Errors (they block writing) are listed one by one. Warnings are grouped by
 * term and folded away, so thirty "you used a word you hid in a note"
 * warnings don't bury the Write button.
 */
import { $, el, put } from '../../core/web/dom.js';
import { getJSON, send } from '../../core/web/api.js';
import { day, num, when } from '../../core/web/format.js';
import { st } from '../../core/web/review-store.js';
import { projectList, refreshStatuses } from '../projects/projects.js';
import { isOpen, onOpen } from '../sections/sections.js';

let dirty = true;          // something changed since the last check
let checking = false;
let onScreen = false;      // the section is in view (IntersectionObserver)
let autoTimer = null;

let shownScope = null;     // the project the file box describes
/** 'export/payments-api/public.json' – the path from the project folder on, for messages. */
const shortPath = (p) => (p ? p.slice(p.lastIndexOf('/export/') + 1) : 'export/<project>/public.json');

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
    put(box, el('span', { class: 'path', text: shortPath(existing.path) }), ' doesn’t exist yet.',
      el('span', { class: 'sub', text: 'Writing creates it.' }));
  } else {
    const verdict = existing.unchanged === true ? 'Writing now would produce the same content.'
      : existing.unchanged === false ? 'Writing will replace it with what you see below.'
        : 'Writing will replace it.';
    put(box, el('span', { class: 'path', text: shortPath(existing.path) }), ' already exists',
      el('span', { class: 'sub', text: `Written ${when(existing.modified)} · ${size(existing.bytes)} · ${num(existing.commits)} commits. ${verdict}` }));
  }
}

/** "Export “Payments API”" / "Replace the export of “Payments API”" */
function buttonText(name) {
  return existing && existing.exists ? `Replace the export of “${name}”` : `Export “${name}”`;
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
      ? el('div', { class: 'finding error', text: `${errors.length} problem${errors.length === 1 ? '' : 's'} must be fixed before exporting:` })
      : el('div', { class: 'finding ok', text: 'No blocking problems. Ready to export.' }),
    errors.slice(0, MAX_ERRORS).map(findingRow),
    errors.length > MAX_ERRORS && el('div', { class: 'muted', text: `…and ${errors.length - MAX_ERRORS} more` }),
    otherWarnings.map(findingRow),
    hiddenTerms.length > 0 && hiddenTermGroup(hiddenTerms, output));

  if (output) {
    const s = output.summary;
    $('previewSummary').replaceChildren(el('p', { class: 'muted', text:
      `Will publish “${output.project.name}”: ${num(output.commits.length)} commits in ${output.seal.batches.length} seal batch(es), ${output.cloud.length} cloud items, ` +
      `${output.timeline.length} periods (${output.timeline.filter((p) => p.note).length} with a note), ${output.highlights.length} highlights · ${day(s.firstCommit)} → ${day(s.lastCommit)}` }));
    $('jsonOut').textContent = JSON.stringify(output, null, 2);
    $('jsonDetails').hidden = false;
  }
  return errors.length === 0;
}

// ─── Actions ────────────────────────────────────────────────────────────

/** Run the check now if it's out of date and you can see this section. */
function maybeCheck(delay = 600) {
  clearTimeout(autoTimer);
  autoTimer = setTimeout(() => {
    if (dirty && !checking && onScreen && isOpen('publish')) check();
  }, delay);
}

/** Something changed (store hook): the last check no longer counts. */
export function markDirty() {
  dirty = true;
  $('publishBtn').disabled = true;
  $('publishHelp').textContent = 'Something changed. Checking again…';
  maybeCheck(1200);
}

async function check() {
  const p = projectList().find((x) => x.id === st.scope);
  if (p && p.hidden) {                 // nothing to check: it's never exported
    dirty = false;
    put($('findings'), el('div', { class: 'finding', text: 'This project is left out of the export (see Project details). Its commits stay in the seal, but no file is written for it.' }));
    $('publishBtn').disabled = true;
    $('publishHelp').textContent = '';
    return;
  }
  checking = true;
  dirty = false;
  $('publishState').textContent = 'Checking…';
  $('publishResult').replaceChildren();
  try {
    const data = await send('/api/preview', { review: st.R, project: st.scope });
    const ok = showFindings(data.findings, data.output);
    existing = data.existing || existing;
    renderFile();
    if (data.output) $('publishBtn').textContent = buttonText(data.output.project.name);
    $('publishBtn').disabled = !ok || dirty;
    $('publishState').textContent = ok ? '' : 'Fix the blocked items, then check again.';
    const stamped = data.output ? data.output.seal.batches.filter((b) => b.timestamp).length : 0;
    const ots = stamped ? `, with ${stamped} timestamp proof${stamped === 1 ? '' : 's'} in seals/.` : '. No timestamps yet (step 5).';
    $('publishHelp').textContent = !ok ? 'Fix the blocked items above first.'
      : (existing && existing.exists ? 'Replaces the existing file' : 'Creates the file') + ots;
  } catch (e) {
    $('publishState').textContent = e.message;
    dirty = true;
  } finally {
    checking = false;
    if (dirty) maybeCheck();
  }
}

async function write() {
  $('publishState').textContent = 'Writing…';
  const before = existing && existing.exists ? existing.modified : null;
  try {
    const data = await send('/api/publish', { review: st.R, project: st.scope });
    showFindings(data.findings);
    $('publishState').textContent = '';
    if (!data.written) {
      $('publishResult').replaceChildren(el('div', { class: 'finding error', text: 'Not written. See the blocked items above.' }));
      return;
    }
    existing = data.existing;
    renderFile();
    refreshStatuses(0);                  // the tab turns "up to date"
    $('publishBtn').disabled = true;     // written: change something to export a new version
    $('publishHelp').textContent = 'Exported. Change something in this project to export a new version.';
    $('publishResult').replaceChildren(el('div', { class: 'pub-done' },
      data.replaced ? `✓ Replaced ${shortPath(data.path)}` : `✓ Written ${shortPath(data.path)}`,
      el('span', { class: 'sub', text:
        (before ? `The previous file (from ${when(before)}) was overwritten. ` : '') +
        (data.otsFiles ? `Its seals/ folder has ${data.otsFiles} timestamp proof${data.otsFiles === 1 ? '' : 's'}. Upload public.json and the .ots files to the site.`
          : 'No timestamps yet (step 5). Upload public.json to the site.') })));
  } catch (e) {
    $('publishState').textContent = e.message;
  }
}

/** Another project selected: forget the last check and ask about its own export folder. */
export function render() {
  if (shownScope === st.scope) return;
  shownScope = st.scope;
  $('findings').replaceChildren();
  $('previewSummary').replaceChildren();
  $('publishResult').replaceChildren();
  $('jsonDetails').hidden = true;
  $('publishBtn').disabled = true;
  $('publishBtn').textContent = 'Export';
  $('publishHelp').textContent = 'The check runs when you get here.';
  dirty = true;
  getJSON(`/api/export?project=${encodeURIComponent(st.scope)}`).then((info) => { existing = info; renderFile(); }).catch(() => {});
  maybeCheck(300);
}

export function init() {
  $('checkBtn').addEventListener('click', () => { if (!checking) check(); });
  $('publishBtn').addEventListener('click', write);
  new IntersectionObserver((entries) => {
    onScreen = entries.some((e) => e.isIntersecting);
    if (onScreen) maybeCheck(200);
  }).observe($('publish'));
  onOpen((id) => { if (id === 'publish') maybeCheck(200); });
  render();
}
