/**
 * cloudLayout.js – where each word of the cloud goes. Same idea as the local
 * tool's review page: biggest item in the middle, each next one walks out
 * along a spiral until it finds a free spot. Items that don't fit are dropped.
 *
 *   layoutCloud(items, { width, height, measure }) →
 *     [{ ...item, x, y, size, w, h }]          (x, y = top-left of the text box)
 *
 *   items    [{ text, kind: 'phrase'|'word', commits, featured, last }]
 *   measure  (text, sizePx, kind) → width in px (the component uses a canvas)
 */
export function sizeFor(item, minC, maxC, scale) {
  let r = maxC === minC ? 1 : Math.sqrt((item.commits - minC) / (maxC - minC));
  if (item.featured) r = Math.max(r, 0.6);   // featured items are never small
  return Math.round((13 + r * (item.kind === 'phrase' ? 32 : 28)) * scale);
}

function findSpot(placed, W, H, w, h) {
  for (let t = 0; t < 900; t += 0.3) {
    const x = W / 2 + 4 * t * Math.cos(t) * (W / H) * 0.8 - w / 2;
    const y = H / 2 + 4 * t * Math.sin(t) - h / 2;
    if (x < 2 || y < 2 || x + w > W - 2 || y + h > H - 2) continue;
    if (!placed.some((p) => x < p.x + p.w && x + w > p.x && y < p.y + p.h && y + h > p.y)) return { x, y };
  }
  return null;
}

export function layoutCloud(items, { width, height, measure }) {
  if (!items.length || width < 50) return [];
  const sorted = [...items].sort((a, b) => (b.featured - a.featured) || (b.commits - a.commits));
  const counts = sorted.map((i) => i.commits);
  const maxC = Math.max(...counts), minC = Math.min(...counts);
  const scale = Math.min(1, width / 900);
  const placed = [];
  for (const item of sorted) {
    const size = sizeFor(item, minC, maxC, scale);
    const w = measure(item.text, size, item.kind) + 8;
    const h = size * 1.15 + 4;
    const spot = findSpot(placed, width, height, w, h);
    if (spot) placed.push({ ...item, ...spot, w, h, size });
  }
  return placed;
}
