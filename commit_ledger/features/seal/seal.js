/**
 * seal.js – steps 4 and 5: the seal (Merkle root) and its timestamp.
 */
import { $, el, put } from '../../core/web/dom.js';
import { num, when } from '../../core/web/format.js';
import { isBusy, runJob, subscribe } from '../../core/web/app-store.js';

function renderSeal(s) {
  const seal = s.seal;
  put($('sealInfo'), seal
    ? [
        el('dl', { class: 'kv' },
          el('dt', { text: 'Root' }), el('dd', { class: 'mono hash', text: seal.root }),
          el('dt', { text: 'Commits' }), el('dd', { text: num(seal.count) }),
          el('dt', { text: 'Sealed' }), el('dd', { text: when(seal.createdAt) })),
        !seal.current && el('div', { class: 'msg warn', text: 'Your data changed since sealing. Seal again, then timestamp again.' }),
      ]
    : el('div', { class: 'note', text: s.counts.pending ? 'Finish step 3 first.' : 'Not sealed yet.' }));
  $('runSeal').disabled = isBusy(s) || !s.total || s.counts.pending > 0;
}

function renderTimestamp(s) {
  const ts = s.timestamp;
  put($('stampInfo'), ts
    ? [
        el('dl', { class: 'kv' },
          el('dt', { text: 'Timestamped' }), el('dd', { text: when(ts.createdAt) }),
          el('dt', { text: 'Calendars' }), el('dd', { text: `${ts.calendars} accepted` }),
          el('dt', { text: 'Proof file' }), el('dd', { class: 'mono hash', text: s.paths.ots })),
        ts.matchesSeal
          ? el('div', { class: 'msg ok', text: 'Pending in Bitcoin; confirmed within a few hours. Nothing more to do here.' })
          : el('div', { class: 'msg warn', text: 'This timestamp is for an older seal. Timestamp again.' }),
      ]
    : el('div', { class: 'note hash', text: s.seal ? 'Will send only: ' + s.seal.root : 'Seal first (step 4).' }));
  $('runStamp').disabled = isBusy(s) || !s.seal || !s.seal.current;
}

export function init() {
  $('runSeal').addEventListener('click', () => runJob('seal'));
  $('runStamp').addEventListener('click', () => runJob('timestamp'));
  subscribe((s) => { renderSeal(s); renderTimestamp(s); });
}
