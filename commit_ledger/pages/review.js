/**
 * review.js – entry point of the review page (review.html).
 *
 * Loads the analysis and your saved choices, wires each section, and redraws
 * everything whenever a choice changes (store.changed()):
 *
 *   projects.js  project tabs + status, project details, "Manage projects"
 *   sections.js  folding sections (per project) and their one-line summaries
 *   overview.js  summary tiles           tables.js   phrase + file-word tables
 *   cloud.js     word cloud               timeline.js periods + your note per period
 *   block.js     block terms              about.js    profile + highlights
 *   publish.js   Review & export          rules.js    what counts as public
 */
import { $, el } from '../core/web/dom.js';
import { getJSON } from '../core/web/api.js';
import { changed, ps, restoreScope, setHooks, setRenderAll, st } from '../core/web/review-store.js';
import * as overview from '../features/overview/overview.js';
import * as cloud from '../features/terms/cloud.js';
import * as tables from '../features/terms/tables.js';
import * as crossed from '../features/terms/crossed.js';
import * as timeline from '../features/timeline/timeline.js';
import * as projects from '../features/projects/projects.js';
import * as block from '../features/block/block.js';
import * as about from '../features/profile/profile.js';
import * as publish from '../features/publish/publish.js';
import * as sections from '../features/sections/sections.js';

/** The two sliders reflect the selected project's settings; set them on every redraw. */
function syncControls() {
  $('minCommits').value = $('minCommitsOut').textContent = ps().minCommits;
  $('maxCloud').value = $('maxCloudOut').textContent = ps().maxCloud;
}

function renderAll() {
  // Everything below the project bar is about the selected project
  // (store.view() for its analysis, store.ps() for its settings).
  syncControls();
  projects.render();
  overview.render();
  cloud.render();
  tables.render();
  crossed.render();
  timeline.render();
  block.render();
  about.render();
  publish.render();
  sections.render();
}

async function start() {
  try {
    [st.A, st.R] = await Promise.all([getJSON('/api/analysis'), getJSON('/api/review')]);
    restoreScope();     // the project you had selected in this tab
  } catch (e) {
    document.querySelector('main').replaceChildren(
      el('section', {}, el('h2', { text: 'Could not load the analysis' }), el('p', { text: e.message })));
    return;
  }
  $('saveState').textContent = 'All changes save automatically';

  $('minCommits').addEventListener('input', (e) => { ps().minCommits = +e.target.value; changed(); });
  $('maxCloud').addEventListener('input', (e) => { ps().maxCloud = +e.target.value; changed(); });
  projects.init();
  sections.init();
  tables.init();
  crossed.init();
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
  setHooks({ afterChange: publish.markDirty, afterSave: () => projects.refreshStatuses(400) });
  renderAll();
}

start();
