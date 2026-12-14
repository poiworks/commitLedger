/**
 * sources.js – step 2: "About you" plus one card per source.
 *
 * Each card's fields come from the provider's own description
 * (GET /api/providers), so a new platform gets its form automatically.
 *
 * The form is filled from the server ONCE; after that your typing is kept in
 * `draft` and `tokens` until you press Save, so the 2-second refresh never
 * overwrites what you're typing. Saved tokens are never sent to the page.
 */
import { $, el } from '../../core/web/dom.js';
import { getJSON, send } from '../../core/web/api.js';
import { isBusy, refresh, runJob, store, subscribe } from '../../core/web/app-store.js';

let draft = [];          // sources being edited
let tokens = {};         // tokens typed this session, by source id (or tempId for new ones)
let loaded = false;      // has the form been filled from the server yet?

const GLOBAL_TEXT = ['MY_EMAILS', 'TICKET_PATTERN'];
const GLOBAL_BOOL = ['SKIP_MERGE_COMMITS', 'EXPORT_REPO_NAMES'];

const schemaOf = (name) => store.providers.find((p) => p.name === name) || { fields: [], label: name };

// ─── one source card ─────────────────────────────────────────────────────

/** Keep an input and a field of `src` in sync. Lists are shown as "a, b, c". */
function bind(input, src, field, isList = false) {
  input.value = isList ? (src[field] || []).join(', ') : (src[field] ?? '');
  input.addEventListener('input', () => {
    src[field] = isList ? input.value.split(',').map((x) => x.trim()).filter(Boolean) : input.value;
  });
  return input;
}

function labelText(text, help) {
  return el('span', {}, text, help && [' ( ', el('small', { text: help }), ' )'])
}

/** "Worked from" (required) and "Worked until" (optional): only commits in this window are fetched. */
function windowInputs(src) {
  return [
    el('label', { class: 'f' }, labelText('Worked from', 'required · your first day; older history is never fetched'),
      bind(el('input', { type: 'date', required: true }), src, 'since')),
    el('label', { class: 'f' }, labelText('Worked until', 'optional · empty = still there'),
      bind(el('input', { type: 'date' }), src, 'until')),
  ];
}

function fieldInput(src, f) {
  return el('label', { class: 'f' }, labelText(f.label, f.help),
    bind(el('input', { type: 'text', placeholder: f.default || '' }), src, f.key, f.type === 'list'));
}

function tokenInput(src) {
  const key = src.id || src.tempId;
  const input = el('input', {
    type: 'password', autocomplete: 'off',
    placeholder: src.tokenSet ? 'saved – leave empty to keep it' : 'paste your token'
  });
  input.value = tokens[key] || '';
  input.addEventListener('input', () => { tokens[key] = input.value; });
  return input;
}

function sourceCard(src, index) {
  const schema = schemaOf(src.provider);
  const basic = schema.fields.filter((f) => !f.advanced);
  const advanced = schema.fields.filter((f) => f.advanced);
  const remove = () => {
    if (confirm('Remove this source? Commits already collected from it stay in the database.')) {
      draft.splice(index, 1);
      renderSources();
    }
  };

  return el('div', { class: 'source' },
    el('div', { class: 'source-head' },
      el('span', { class: 'prov', text: schema.label }),
      bind(el('input', { type: 'text', placeholder: 'Name, e.g. Client A' }), src, 'label'),
      el('span', { class: 'spacer' }),
      src.missing?.length > 0 && el('span', { class: 'note', style: 'color:var(--warn)', text: 'needs: ' + src.missing.join(', ') }),
      el('button', { text: 'Remove', onclick: remove })),
    el('div', { class: 'grid' },
      basic.map((f) => fieldInput(src, f)),
      windowInputs(src),
      el('label', { class: 'f' }, labelText('API token', schema.tokenHelp), tokenInput(src))),
    el('details', { class: 'adv' }, el('summary', { text: 'Advanced' }),
      el('div', { class: 'grid', style: 'margin-top:10px' },
        advanced.map((f) => fieldInput(src, f)),
        el('label', { class: 'f' }, labelText('Ticket pattern', schema.tokenHelp),
          bind(el('input', { type: 'text', placeholder: $('TICKET_PATTERN').value }), src, 'ticket_pattern')),
        el('label', { class: 'f' }, labelText('Requests per hour', 'stay under the platform limit'),
          bind(el('input', { type: 'text', placeholder: String(schema.defaultRequestsPerHour) }), src, 'requests_per_hour')))));
}

function renderSources() {
  $('sourceList').replaceChildren(...(draft.length
    ? draft.map(sourceCard)
    : [el('div', { class: 'note', text: 'No sources yet. Add one below.' })]));
}

// ─── fill, save, render ──────────────────────────────────────────────────

function fillForm(s) {
  for (const key of GLOBAL_TEXT) $(key).value = s.settings[key] ?? '';
  for (const key of GLOBAL_BOOL) $(key).checked = ['1', 'true', 'yes', 'y'].includes(String(s.settings[key]).toLowerCase());
  draft = s.sourceSettings.map((src) => ({ ...src }));
  tokens = {};
  renderSources();
  loaded = true;
}

/** What the server expects: {global, sources, tokens}. Only known fields are sent. */
function formBody() {
  const global = {};
  for (const key of GLOBAL_TEXT) global[key] = $(key).value;
  for (const key of GLOBAL_BOOL) global[key] = $(key).checked ? 'true' : 'false';
  const sources = draft.map((src) => {
    const out = {
      id: src.id || '', tempId: src.tempId || '', provider: src.provider, label: src.label || '',
      ticket_pattern: src.ticket_pattern || '', requests_per_hour: src.requests_per_hour || '',
      since: src.since || '', until: src.until || ''
    };
    for (const f of schemaOf(src.provider).fields) out[f.key] = src[f.key] ?? '';
    return out;
  });
  return { global, sources, tokens };
}

async function save() {
  try {
    const r = await send('/api/settings', formBody());
    loaded = false;   // refill from what was saved (ids assigned, tokens cleared)
    $('settingsMsg').textContent = r.missing.length ? 'Saved. Still needed: ' + r.missing.join('; ') : 'Saved.';
  } catch (e) {
    $('settingsMsg').textContent = e.message;
  }
  refresh();
}

function render(s) {
  if (!loaded && store.providers.length) fillForm(s);
  if (s.missingSettings.length) $('settingsMsg').textContent = 'Still needed: ' + s.missingSettings.join('; ');
  $('saveSettings').disabled = isBusy(s);
  $('testConn').disabled = isBusy(s) || s.missingSettings.length > 0;
}

/** Load the provider descriptions and draw one "+ Add …" button per provider. */
export async function loadProviders() {
  store.providers = await getJSON('/api/providers');
  $('addButtons').replaceChildren(...store.providers.map((p) => el('button', {
    text: '+ Add ' + p.label,
    onclick: () => {
      draft.push({ id: '', tempId: 'new-' + Date.now(), provider: p.name, label: '', repos: [], tokenSet: false });
      renderSources();
    },
  })));
}

export function init() {
  $('saveSettings').addEventListener('click', save);
  $('testConn').addEventListener('click', () => runJob('whoami'));
  subscribe(render);
}
