/**
 * main.js – entry point of the review page (review.html).
 *
 * Loads the analysis and your saved choices, wires each section, and redraws
 * everything whenever a choice changes (store.changed()):
 *
 *   overview.js  summary tiles           tables.js   phrase + file-word tables
 *   cloud.js     word cloud               timeline.js periods + your note per period
 *   block.js     block terms              about.js    profile + highlights
 *   publish.js   leak check + write       rules.js    what counts as public
 */
import { $, el } from '../core/web/dom.js';
import { getJSON } from '../core/web/api.js';
import { changed, setRenderAll, st } from '../core/web/review-store.js';
import * as overview from '../features/overview/overview.js';
import * as cloud from '../features/terms/cloud.js';
import * as tables from '../features/terms/tables.js';
import * as timeline from '../features/timeline/timeline.js';
import * as block from '../features/block/block.js';
import * as about from '../features/profile/profile.js';
import * as publish from '../features/publish/publish.js';

/** The two sliders reflect st.R; set them on every redraw. */
function syncControls() {
  $('minCommits').value = $('minCommitsOut').textContent = st.R.minCommits;
  $('maxCloud').value = $('maxCloudOut').textContent = st.R.maxCloud;
}

function renderAll() {
  syncControls();
  overview.render();
  cloud.render();
  tables.render();
  timeline.render();
  block.render();
}

async function start() {
  try {
    [st.A, st.R] = await Promise.all([getJSON('/api/analysis'), getJSON('/api/review')]);
  } catch (e) {
    document.querySelector('main').replaceChildren(
      el('section', {}, el('h2', { text: 'Could not load the analysis' }), el('p', { text: e.message })));
    return;
  }
  $('saveState').textContent = 'All changes save automatically';

  $('minCommits').addEventListener('input', (e) => { st.R.minCommits = +e.target.value; changed(); });
  $('maxCloud').addEventListener('input', (e) => { st.R.maxCloud = +e.target.value; changed(); });
  tables.init();
  timeline.init();
  block.init();
  about.init();
  publish.init();

  // The cloud depends on the page width: redraw it on resize.
  let timer;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => cloud.render(), 150);
  });

  setRenderAll(renderAll);
  renderAll();
}

start();
