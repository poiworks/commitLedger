/**
 * store.js – the review page's state, auto-save, and redraw.
 *
 *   st.A   analysis.json  – words, phrases, tickets (local: has example messages)
 *   st.R   review.json    – your decisions, saved automatically
 *
 * Any module that changes st.R calls changed(). That marks the publish check
 * as out of date, saves (debounced) and redraws everything – unless the
 * change was typing in a text box, where a redraw would steal the cursor.
 */
import { $ } from './dom.js';
import { send } from './api.js';

export const st = { A: null, R: null };

let renderAll = () => {};
let saveTimer = null;

/** main.js tells the store how to redraw the whole page. */
export function setRenderAll(fn) {
  renderAll = fn;
}

export function changed({ rerender = true } = {}) {
  $('publishBtn').disabled = true;          // must "Check & preview" again
  $('publishState').textContent = '';
  if ($('publishHelp')) $('publishHelp').textContent = 'Something changed: run “Check & preview” again.';
  $('saveState').textContent = 'Unsaved changes…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 500);
  if (rerender) renderAll();
}

async function save() {
  try {
    await send('/api/review', st.R, 'PUT');
    $('saveState').textContent = 'Saved ' + new Date().toLocaleTimeString();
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
