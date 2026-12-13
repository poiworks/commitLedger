/**
 * features/terms/cloud.js – the cloud: public phrases (one entry each) and
 * public file-name words (in a monospace font), exactly as they'll be published.
 *
 *   click        hide the item
 *   shift-click  feature it ★ (always published, never small, gold underline)
 *
 * Layout: biggest item in the middle; each next one walks out along a spiral
 * until it finds a free spot. Size = commits. Colour = how recently you last
 * used it (light = long ago, dark = recently).
 */
import { $, el, put } from '../../core/web/dom.js';
import { span } from '../../core/web/format.js';
import { hideTip, showTip } from '../../core/web/tooltip.js';
import { changed, st } from '../../core/web/review-store.js';
import { cloudItems, toggleFeatured, toggleHidden } from './rules.js';

const FONTS = {
  phrase: '600 {s}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif',
  word: '500 {s}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
};

/** Find a free rectangle of size w × h on the spiral, or null. */
function findSpot(placed, W, H, w, h) {
  for (let t = 0; t < 900; t += 0.35) {
    const x = W / 2 + 4.2 * t * Math.cos(t) * 1.6 - w / 2;
    const y = H / 2 + 4.2 * t * Math.sin(t) - h / 2;
    if (x < 2 || y < 2 || x + w > W - 2 || y + h > H - 2) continue;
    if (!placed.some((p) => x < p.x + p.w && x + w > p.x && y < p.y + p.h && y + h > p.y)) return { x, y, w, h };
  }
  return null;
}

/** Light blue-grey for old items → dark green for recent ones. */
function recencyColour(lastIso, t0, t1) {
  const r = t1 > t0 ? (Date.parse(lastIso) - t0) / (t1 - t0) : 1;
  const mix = (a, b) => Math.round(a + (b - a) * r);
  return `rgb(${mix(183, 47)},${mix(196, 93)},${mix(207, 80)})`;
}

/** "Featured: ★ invoice pdf export × ★ billing ×", "Hidden: logo ×" – × undoes. */
function renderChips() {
  const entries = (phraseList, wordList) => [
    ...(st.R[phraseList] || []).map((t) => ['phrase', t]),
    ...(st.R[wordList] || []).map((t) => ['word', t]),
  ];
  const group = (title, list, chipClass, undo, undoTitle) => list.length > 0 && [
    el('span', { class: 'muted', style: 'font-size:12px;align-self:center', text: title }),
    list.map(([kind, t]) => el('span', { class: `chip ${chipClass} ${kind}` }, t,
      el('button', { title: undoTitle, text: '×', onclick: () => { undo(kind, t); changed(); } }))),
  ];
  put($('termChips'),
    group('Featured:', entries('featuredPhrases', 'featuredWords'), 'featured', toggleFeatured, 'Stop featuring'),
    group('Hidden:', entries('hiddenPhrases', 'hiddenWords'), '', toggleHidden, 'Show again'));
}

export function render() {
  const box = $('cloud');
  const W = box.clientWidth, H = box.clientHeight;
  const items = cloudItems();
  box.replaceChildren();
  renderChips();
  if (!items.length) {
    box.append(el('div', { class: 'muted', style: 'padding:20px', text: 'Nothing public with these settings.' }));
    return;
  }

  const counts = items.map((i) => i.commits);
  const maxC = Math.max(...counts), minC = Math.min(...counts);
  const t0 = Date.parse(st.A.summary.firstCommit), t1 = Date.parse(st.A.summary.lastCommit);
  const measure = document.createElement('canvas').getContext('2d');
  const scale = Math.min(1, W / 900);
  const placed = [];

  for (const item of items) {
    let r = maxC === minC ? 1 : Math.sqrt((item.commits - minC) / (maxC - minC));
    if (item.featured) r = Math.max(r, 0.6);           // featured items are never small
    const size = Math.round((12 + r * (item.kind === 'phrase' ? 34 : 30)) * scale);
    measure.font = FONTS[item.kind].replace('{s}', size);
    const spot = findSpot(placed, W, H, measure.measureText(item.text).width + 6, size * 1.05 + 4);
    if (!spot) continue;
    placed.push(spot);

    const label = `${item.featured ? '★ ' : ''}${item.text} · ${item.kind === 'phrase' ? 'phrase' : 'file-name word'}`
      + ` · ${item.commits} commits · ${span(item.first, item.last)} · click to hide · shift-click to ${item.featured ? 'un-feature' : 'feature'}`;
    box.append(el('span', {
      text: item.text,
      class: item.kind + (item.featured ? ' featured' : ''),
      style: `left:${spot.x + 3}px;top:${spot.y + 2}px;font-size:${size}px;color:${recencyColour(item.last, t0, t1)}`,
      onclick: (e) => { (e.shiftKey ? toggleFeatured : toggleHidden)(item.kind, item.text); changed(); },
      onmousemove: (e) => showTip(e, label),
      onmouseleave: hideTip,
    }));
  }
}
