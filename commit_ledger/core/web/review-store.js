/**
 * store.js – the review page's state, auto-save, and redraw.
 *
 *   st.A   analysis.json  – words, phrases, tickets (local: has example messages)
 *   st.R   review.json    – your decisions, saved automatically
 *   st.scope               – the selected project; view() gives its analysis,
 *                            ps() its settings (st.R.projectSettings[id])
 *
 * Any module that changes st.R calls changed(). That marks the publish check
 * as out of date, saves (debounced) and redraws everything – unless the
 * change was typing in a text box, where a redraw would steal the cursor.
 */
import { $ } from './dom.js';
import { getJSON, send } from './api.js';

export const st = { A: null, R: null, scope: '' };

/**
 * The selected project's analysis (st.A.projects[i]: summary, coverage,
 * phrases, words, tickets, periods). The page is always on a project: if none
 * is selected (or it was regrouped away), the first one is.
 */
export function view() {
  const list = st.A.projects || [];
  let p = list.find((x) => x.id === st.scope);
  if (!p && list.length) {
    p = list[0];
    st.scope = p.id;
  }
  return p || st.A;            // an analysis from before projects: everything as one
}

/** Settings that are per project (same list as PROJECT_KEYS in publish.py). */
export const PROJECT_KEYS = ['minCommits', 'maxCloud', 'hiddenPhrases', 'featuredPhrases', 'hiddenWords', 'featuredWords',
  'blockTerms', 'periodSize', 'periodNotes', 'includeTickets', 'includeHashes', 'profile', 'highlights'];

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/**
 * The selected project's settings: st.R.projectSettings[projectId]. The first
 * time a project is opened they're copied from the starting values (the
 * top-level keys of review.json), except notes (empty, or what an older
 * version kept in st.R.projectNotes) and ★ featured terms (empty).
 * Same rule as project_settings() in Python.
 */
export function ps() {
  view();                                  // makes sure st.scope is a project
  const all = (st.R.projectSettings ||= {});
  if (!all[st.scope]) {
    const s = {};
    for (const k of PROJECT_KEYS) s[k] = clone(st.R[k]);
    s.periodNotes = clone((st.R.projectNotes || {})[st.scope] || {});
    // ★ is never copied: it forces a term into the export, so it's set per client.
    // (Hidden terms and block terms are copied – they protect you.)
    s.featuredPhrases = [];
    s.featuredWords = [];
    s.profile = { name: '', headline: '', about: '', ...(s.profile || {}) };
    for (const k of ['hiddenPhrases', 'featuredPhrases', 'hiddenWords', 'featuredWords', 'blockTerms', 'highlights']) s[k] ||= [];
    all[st.scope] = s;
  }
  return all[st.scope];
}

/** Select a project and redraw. Remembered for this tab. */
export function selectScope(id) {
  st.scope = id || '';
  try { sessionStorage.setItem('commitLedger.scope', st.scope); } catch { /* private mode */ }
  renderAll();
}

export function restoreScope() {
  try { st.scope = sessionStorage.getItem('commitLedger.scope') || ''; } catch { st.scope = ''; }
}

let renderAll = () => {};
let afterChange = () => {};
let afterSave = () => {};
let saveTimer = null;

/** main.js tells the store how to redraw the whole page. */
export function setRenderAll(fn) {
  renderAll = fn;
}

/**
 * main.js's hooks: afterChange runs on every change (Review & export marks its
 * last check out of date), afterSave after each save to review.json (the
 * project tabs ask the server for their export status again).
 */
export function setHooks(hooks) {
  ({ afterChange = afterChange, afterSave = afterSave } = hooks);
}

export function changed({ rerender = true } = {}) {
  afterChange();
  $('saveState').textContent = 'Unsaved changes…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 500);
  if (rerender) renderAll();
}

/**
 * Save now, re-run the analysis on the server (POST /api/analyze) and reload
 * it. Used when the project grouping changes: each project's phrases,
 * tickets and periods depend on which repos it has. Takes well under a second.
 */
export async function reanalyse() {
  clearTimeout(saveTimer);
  await save();
  $('saveState').textContent = 'Rebuilding the analysis…';
  try {
    await send('/api/analyze', {});
    st.A = await getJSON('/api/analysis');
    $('saveState').textContent = 'Saved ' + new Date().toLocaleTimeString();
  } catch (e) {
    $('saveState').textContent = 'Rebuild failed: ' + e.message;
  }
  renderAll();
}

async function save() {
  try {
    await send('/api/review', st.R, 'PUT');
    $('saveState').textContent = 'Saved ' + new Date().toLocaleTimeString();
    afterSave();
  } catch (e) {
    $('saveState').textContent = 'Save failed: ' + e.message;
  }
}

/** Add `value` to `list` if missing, remove it if present. */
export function toggleIn(list, value) {
  const i = list.indexOf(value);
  if (i >= 0) list.splice(i, 1);
  else list.push(value);
}
