import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyCounts, mixHex, monthly, yearsBetween } from './data.js';
import { layoutCloud } from './cloudLayout.js';

const rows = [
  { date: '2023-01-30T10:00:00+00:00', added: 10, removed: 2, files: 1 },
  { date: '2023-01-30T18:00:00+00:00', added: 5, removed: 0, files: 2 },
  { date: '2023-04-02T09:00:00+00:00', added: 1, removed: 7, files: 1, merge: true },
];

test('dailyCounts counts per day', () => {
  assert.deepEqual(dailyCounts(rows), { '2023-01-30': 2, '2023-04-02': 1 });
});

test('monthly sums and fills the empty months', () => {
  const m = monthly(rows);
  assert.deepEqual(m.map((x) => x.month), ['2023-01', '2023-02', '2023-03', '2023-04']);
  assert.deepEqual(m[0], { month: '2023-01', commits: 2, added: 15, removed: 2, files: 3 });
  assert.equal(m[1].commits, 0);
});

test('monthly crosses a year boundary', () => {
  const m = monthly([{ date: '2022-11-05' }, { date: '2023-02-01' }]);
  assert.deepEqual(m.map((x) => x.month), ['2022-11', '2022-12', '2023-01', '2023-02']);
});

test('yearsBetween and mixHex', () => {
  assert.deepEqual(yearsBetween('2021-06-01', '2023-11-25'), [2021, 2022, 2023]);
  assert.equal(mixHex('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(mixHex('#1d4ed8', '#1d4ed8', 0.3), '#1d4ed8');
});

test('cloud layout: no overlaps, inside the box, biggest first', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ text: `term ${i}`, kind: i % 2 ? 'word' : 'phrase', commits: 100 - i, featured: i === 30 }));
  const placed = layoutCloud(items, { width: 800, height: 360, measure: (t, s) => t.length * s * 0.55 });
  assert.ok(placed.length > 20);
  assert.equal(placed[0].text, 'term 30');        // featured first
  for (const a of placed) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= 800 && a.y + a.h <= 360);
    for (const b of placed) {
      if (a === b) continue;
      assert.ok(!(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y), `${a.text} overlaps ${b.text}`);
    }
  }
});

test('activityStats: streaks and busiest day', async () => {
  const { activityStats } = await import('./data.js');
  const s = activityStats({ '2023-01-01': 1, '2023-01-02': 4, '2023-01-03': 1, '2023-01-05': 2, '2023-12-31': 1 });
  assert.deepEqual(s, { activeDays: 5, longestStreak: 3, busiestDay: '2023-01-02', busiestCount: 4 });
});
