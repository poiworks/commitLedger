/**
 * store.js – the steps page's shared state, and how it refreshes.
 *
 * Every 2 s (and after every action) refresh() fetches GET /api/state and
 * hands it to each module that subscribed. Modules never talk to each other
 * directly; they all just redraw from the latest state.
 */
import { getJSON, send } from './api.js';
import { $ } from './dom.js';

export const store = {
  state: null,      // last GET /api/state
  providers: [],    // form descriptions from GET /api/providers (Bitbucket, GitHub…)
};

const subscribers = [];

/** Register a function called with the new state after every refresh. */
export function subscribe(render) {
  subscribers.push(render);
}

export async function refresh() {
  try {
    store.state = await getJSON('/api/state');
  } catch (e) {
    $('jobBadge').textContent = 'Lost connection to the local server. Is it still running?';
    return;
  }
  for (const render of subscribers) render(store.state);
}

/** Start a background job (collect, seal, …) and refresh. Errors are shown under step 2. */
export async function runJob(name) {
  try {
    await send('/api/jobs/' + name);
  } catch (e) {
    $('settingsMsg').textContent = e.message;
  }
  refresh();
}

/** True while a job is running (only one at a time). */
export const isBusy = (s) => Boolean(s.job.running);
