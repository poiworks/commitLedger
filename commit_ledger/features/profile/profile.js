/**
 * about.js – "About you": name, headline, about text, highlights, and the
 * include-commit-hashes switch. Drawn once; typing only saves.
 */
import { $, el } from '../../core/web/dom.js';
import { changed, st } from '../../core/web/review-store.js';

const PROFILE_FIELDS = [['pName', 'name'], ['pHeadline', 'headline'], ['pAbout', 'about']];

function highlightCard(h, index) {
  const bind = (input, key) => {
    input.value = h[key] || '';
    input.addEventListener('input', () => { h[key] = input.value; changed({ rerender: false }); });
    return input;
  };
  const remove = () => { st.R.highlights.splice(index, 1); changed(); renderHighlights(); };
  return el('div', { class: 'hl' },
    el('div', { class: 'row' },
      el('label', { class: 'field' }, el('span', { text: 'Title' }), bind(el('input', { type: 'text', placeholder: 'Rebuilt checkout flow' }), 'title')),
      el('label', { class: 'field' }, el('span', { text: 'From' }), bind(el('input', { type: 'date' }), 'from')),
      el('label', { class: 'field' }, el('span', { text: 'To' }), bind(el('input', { type: 'date' }), 'to')),
      el('button', { text: 'Remove', onclick: remove })),
    el('label', { class: 'field' }, el('span', { text: 'Description' }), bind(el('textarea', { rows: 2 }), 'description')));
}

function renderHighlights() {
  $('highlights').replaceChildren(...st.R.highlights.map(highlightCard));
}

export function init() {
  for (const [id, key] of PROFILE_FIELDS) {
    $(id).value = st.R.profile[key];
    $(id).addEventListener('input', (e) => { st.R.profile[key] = e.target.value; changed({ rerender: false }); });
  }
  $('includeHashes').checked = st.R.includeHashes;
  $('includeHashes').addEventListener('change', (e) => { st.R.includeHashes = e.target.checked; changed({ rerender: false }); });
  $('addHighlight').addEventListener('click', () => {
    st.R.highlights.push({ title: '', from: '', to: '', description: '' });
    changed({ rerender: false });
    renderHighlights();
  });
  renderHighlights();
}
