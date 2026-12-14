/**
 * profile.js – "About you": name, headline, about text, highlights, and the
 * include-commit-hashes switch. Per project (ps().profile, ps().highlights…):
 * each project's export can introduce you differently. render() refills the
 * boxes when another project is selected; typing only saves.
 */
import { $, el } from '../../core/web/dom.js';
import { changed, ps, st } from '../../core/web/review-store.js';

const PROFILE_FIELDS = [['pName', 'name'], ['pHeadline', 'headline'], ['pAbout', 'about']];
let shownScope = null;

function highlightCard(h, index) {
  const bind = (input, key) => {
    input.value = h[key] || '';
    input.addEventListener('input', () => { h[key] = input.value; changed({ rerender: false }); });
    return input;
  };
  const remove = () => { ps().highlights.splice(index, 1); changed(); renderHighlights(); };
  return el('div', { class: 'hl' },
    el('div', { class: 'row' },
      el('label', { class: 'field' }, el('span', { text: 'Title' }), bind(el('input', { type: 'text', placeholder: 'Rebuilt checkout flow' }), 'title')),
      el('label', { class: 'field' }, el('span', { text: 'From' }), bind(el('input', { type: 'date' }), 'from')),
      el('label', { class: 'field' }, el('span', { text: 'To' }), bind(el('input', { type: 'date' }), 'to')),
      el('button', { text: 'Remove', onclick: remove })),
    el('label', { class: 'field' }, el('span', { text: 'Description' }), bind(el('textarea', { rows: 2 }), 'description')));
}

function renderHighlights() {
  $('highlights').replaceChildren(...ps().highlights.map(highlightCard));
}

/** Fill the boxes from the selected project – only when it changed, so typing isn't interrupted. */
export function render() {
  if (shownScope === st.scope) return;
  shownScope = st.scope;
  for (const [id, key] of PROFILE_FIELDS) $(id).value = ps().profile[key] || '';
  $('includeHashes').checked = ps().includeHashes;
  renderHighlights();
}

export function init() {
  for (const [id, key] of PROFILE_FIELDS) {
    $(id).addEventListener('input', (e) => { ps().profile[key] = e.target.value; changed({ rerender: false }); });
  }
  $('includeHashes').addEventListener('change', (e) => { ps().includeHashes = e.target.checked; changed({ rerender: false }); });
  $('addHighlight').addEventListener('click', () => {
    ps().highlights.push({ title: '', from: '', to: '', description: '' });
    changed({ rerender: false });
    renderHighlights();
  });
  render();
}
