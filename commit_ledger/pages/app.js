/**
 * main.js – entry point of the steps page (app.html).
 *
 * Each step lives in its own module and redraws itself from the shared state
 * (store.js), which is refreshed from the server every 2 seconds:
 *
 *   steps.js    header badge, status pills, step 6 button, step 7 result
 *   sources.js  step 2: about you + source cards
 *   collect.js  step 3: repo table, progress, start/stop/retry
 *   seal.js     steps 4 and 5
 *   log.js      the live log panel
 */
import { refresh } from '../core/web/app-store.js';
import * as steps from './steps.js';
import * as sources from '../features/sources/sources.js';
import * as collect from '../features/collect/collect.js';
import * as seal from '../features/seal/seal.js';
import * as log from '../core/web/livelog.js';

steps.init();
sources.init();
collect.init();
seal.init();
log.start(refresh);

await sources.loadProviders();   // the step-2 cards need the provider descriptions first
refresh();
setInterval(refresh, 2000);
