'use strict';
// Elimination bracket shapes for any team count (control-panel/bracket-elim.js). Reported: a 6-team
// double elim showed an 8-team bracket and the producer had to leave a game empty.
const test = require('node:test');
const assert = require('node:assert');
const { structure, seedOrder } = require('../control-panel/bracket-elim.js');

const all = (b) => [].concat(...b.winners, ...b.losers, ...b.finals);
const count = (rounds) => rounds.map((r) => r.length);

test('standard seeding', () => {
  assert.deepStrictEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
});

test('6-team double elim: the real bracket, no empty games', () => {
  const b = structure(6, 'double');
  assert.deepStrictEqual(count(b.winners), [2, 2, 1], 'two round-1 matches, seeds 1 and 2 wait in the semis');
  assert.deepStrictEqual(count(b.losers), [2, 1, 1], 'round-1 losers meet the semi losers');
  assert.deepStrictEqual(count(b.finals), [1]);
  const r1 = b.winners[0].map((s) => [s.a.seed, s.b.seed]);
  assert.deepStrictEqual(r1, [[4, 5], [3, 6]]);
  const semis = b.winners[1].map((s) => [s.a.seed, s.b.seed]);
  assert.deepStrictEqual(semis, [[1, undefined], [2, undefined]], 'seeds 1 and 2 wait for the round-1 winners');
  // 4v5's winner meets seed 1, its loser drops to the first losers round
  assert.deepStrictEqual(b.winners[0][0].to, { sec: 'winners', r: 1, s: 0, slot: 'b' });
  assert.strictEqual(b.winners[0][0].lto.sec, 'losers');
  assert.strictEqual(b.winners[0][0].lto.r, 0);
});

for (const type of ['single', 'double']) {
  test(type + ' elim holds for every size from 2 to 32', () => {
    for (let n = 2; n <= 32; n++) {
      const b = structure(n, type);
      const sets = all(b);
      const want = type === 'single' ? n - 1 : (n === 2 ? 1 : 2 * n - 2);   // double: winners n-1, losers n-2, grand final 1
      assert.strictEqual(sets.length, want, n + ' teams: ' + sets.length + ' matches');
      // every seed appears once
      const seeds = sets.flatMap((s) => [s.a.seed, s.b.seed]).filter(Boolean).sort((x, y) => x - y);
      assert.deepStrictEqual(seeds, Array.from({ length: n }, (_, i) => i + 1), n + ' teams: seeds');
      // every slot without a seed is filled by exactly one match's winner or loser
      const feeds = {};
      sets.forEach((s) => [s.to, s.lto].forEach((t) => { if (t) { const k = t.sec + t.r + '-' + t.s + t.slot; feeds[k] = (feeds[k] || 0) + 1; } }));
      ['winners', 'losers', 'finals'].forEach((sec) => b[sec].forEach((round, r) => round.forEach((s, i) => ['a', 'b'].forEach((slot) => {
        const k = sec + r + '-' + i + slot;
        if (s[slot].seed) assert.ok(!feeds[k], n + ' teams: seeded slot is also fed ' + k);
        else if (!(type === 'double' && n === 2 && sec === 'finals' && slot === 'b')) assert.strictEqual(feeds[k], 1, n + ' teams: slot ' + k + ' fed ' + (feeds[k] || 0));
      }))));
      // only the final has no winner destination; in double elim every winners-side match drops its loser
      sets.forEach((s) => {
        const isLast = s.id === (b.finals[0] ? b.finals[0][0].id : b.winners[b.winners.length - 1][0].id);
        if (!isLast) assert.ok(s.to, n + ' teams: ' + s.id + ' has nowhere to go');
        if (type === 'double' && n > 2 && s.id[0] === 'w') assert.ok(s.lto, n + ' teams: ' + s.id + ' loser has nowhere to drop');
      });
    }
  });
}
