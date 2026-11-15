'use strict';
// Match format layer (backend/match-format.js) and the stock engine's two rules
// (backend/ws/stock-battle.js): one stock per lost game, and crew-battle carry-over.
const test = require('node:test');
const assert = require('node:assert');
const MF = require('../backend/match-format');

const GAMES = {
  'rocket-league': { features: ['boost'] },
  tekken8: { features: ['bracket', 'fgc'] },
  smash: { features: ['bracket', 'stocks', 'fgc'] },
  'mario-kart': { features: ['battle-royale', 'racing', 'lobby'] },
  fortnite: { features: ['battle-royale', 'lobby'] }
};
const isLobby = (g) => g === 'mario-kart' || g === 'fortnite';
const ids = (g) => MF.presetsFor(GAMES, g, isLobby).map((p) => p.id);

test('each game is offered the formats that fit it', () => {
  assert.ok(ids('rocket-league').includes('bo5'));
  assert.ok(!ids('rocket-league').some((id) => /stock|koth|crew|mk|ft10/.test(id)), 'no stocks or races on Rocket League');
  assert.ok(ids('tekken8').includes('ft2') && ids('tekken8').includes('stock-10') && ids('tekken8').includes('koth-3'));
  assert.ok(!ids('tekken8').includes('crew-3x4'), 'crew battles are for stock games');
  assert.ok(ids('smash').includes('crew-3x4'));
  assert.deepStrictEqual(ids('mario-kart').filter((id) => /^bo|^ft/.test(id)), [], 'no best-of on a 12-racer lobby');
  assert.ok(ids('mario-kart').includes('mkw-gp') && ids('mario-kart').includes('mk-tracks'));
  assert.ok(!ids('fortnite').includes('mkw-gp'));
});

test('with nothing picked, the default follows what the engines already hold', () => {
  const cur = (st) => MF.currentPreset(st, GAMES, isLobby).id;
  assert.strictEqual(cur({ activeGame: 'rocket-league', bestOf: 5, seriesLabel: '' }), 'bo5');
  assert.strictEqual(cur({ activeGame: 'rocket-league', bestOf: 7, seriesLabel: 'ft' }), 'ft4');
  assert.strictEqual(cur({ activeGame: 'tekken8', bestOf: 3, seriesLabel: '' }), 'ft2', 'FGC reads first-to');
  assert.strictEqual(cur({ activeGame: 'mario-kart', br: { mode: 'mk8dx-12', scoringPreset: 'mk8dx', format: { matches: 4 } } }), 'mk8dx-gp');
  assert.strictEqual(cur({ activeGame: 'mario-kart', br: { mode: 'mkw-24', scoringPreset: 'mkw24', format: { matches: 16 }, tracks: [{ name: 'Rainbow Road' }] } }), 'mk-tracks', 'a pasted track list');
  assert.strictEqual(cur({ activeGame: 'mario-kart', br: { mode: 'mk8dx-12', scoringPreset: 'mk8dx', format: { matches: 6 } } }), 'lobby-custom', 'never claims a 4-race cup on a 6-race board');
  // a pick the new game doesn't offer falls back to that game's default
  assert.strictEqual(cur({ activeGame: 'rocket-league', bestOf: 3, matchFormat: { preset: 'stock-10' } }), 'bo3');
  assert.strictEqual(cur({ activeGame: 'tekken8', bestOf: 3, matchFormat: { preset: 'stock-10' } }), 'stock-10');
});

test('a preset is pushed into its engine through the engine\'s own handlers', () => {
  const calls = []; const run = (t, d) => calls.push([t, d]);
  MF.applyPreset(MF.findPreset('ft3'), {}, run);
  assert.deepStrictEqual(calls, [['set_best_of', { value: 5 }], ['set_series_label', { label: 'ft' }]]);
  calls.length = 0;
  MF.applyPreset(MF.findPreset('mkw-gp'), {}, run);
  assert.deepStrictEqual(calls, [['set_br_mode', { mode: 'mkw-24' }], ['set_br', { scoringPreset: 'mkw24', format: { matches: 4 } }]]);
  calls.length = 0;
  MF.applyPreset(MF.findPreset('mk-tracks'), {}, run);
  assert.deepStrictEqual(calls, [], 'the track list keeps the race count it set');
  calls.length = 0;
  MF.applyPreset(MF.findPreset('koth-3'), { stockBattle: { visible: false } }, run);
  assert.strictEqual(calls[0][0], 'set_stock_battle');
  assert.deepStrictEqual(calls[1][1].players.map((p) => p.alloc), [1, 1, 1], 'one life each, pre-filled');
  calls.length = 0;
  MF.applyPreset(MF.findPreset('bo3'), { stockBattle: { visible: true } }, run);
  assert.deepStrictEqual(calls[0], ['set_stock_battle', { visible: false }], 'leaving stocks takes the stock bar off air');
});

test('describe says what is on air in one line', () => {
  assert.strictEqual(MF.describe({ activeGame: 'tekken8', bestOf: 5, seriesLabel: 'ft', series: { blue: 2, orange: 1 } }, GAMES, isLobby).line, 'First to 3 · 2–1');
  assert.strictEqual(MF.describe({ activeGame: 'mario-kart', br: { format: { matches: 16 }, results: [{ match: 1 }, { match: 1 }, { match: 2 }] } }, GAMES, isLobby).line, 'Race 3 of 16');
  const sb = { total: 10, blue: { players: [{ alloc: 2, left: 0 }, { alloc: 3, left: 3 }, { alloc: 5, left: 5 }] }, orange: { players: [{ alloc: 4, left: 1 }, { alloc: 3, left: 3 }, { alloc: 3, left: 3 }] } };
  assert.strictEqual(MF.describe({ activeGame: 'tekken8', matchFormat: { preset: 'stock-10' }, stockBattle: sb }, GAMES, isLobby).line, 'Stocks taken 3–2 · first to 10');
});

function stockEngine() {
  const state = { teams: {} };
  const h = require('../backend/ws/stock-battle')({ state, saveAppState() {}, broadcastFullState() {} });
  const run = (t, d) => h[t]({ type: t, data: d || {} });
  return { state, run, left: (k) => state.stockBattle[k].players.map((p) => p.left).join(',') };
}

test('King of the Hill: one life each, the loser is out, the next teammate goes in', () => {
  const { state, run, left } = stockEngine();
  run('set_stock_battle', { total: 3, size: 3, maxEach: 1, perGame: 'one' });
  ['blue', 'orange'].forEach((side) => run('set_stock_battle', { side, players: [{ alloc: 1 }, { alloc: 1 }, { alloc: 1 }] }));
  run('stock_battle_reset');
  run('stock_battle_game', { loser: 'orange' });
  assert.strictEqual(left('orange'), '0,1,1');
  assert.strictEqual(state.stockBattle.orange.active, 1);
  run('stock_battle_game', { loser: 'orange' }); run('stock_battle_game', { loser: 'orange' });
  assert.strictEqual(state.stockBattle.winner, 'blue');
});

test('crew battle: the loser is out, the winner stays on with the stocks they have left', () => {
  const { state, run, left } = stockEngine();
  run('set_stock_battle', { total: 12, size: 4, maxEach: 12, perGame: 'carry' });
  ['blue', 'orange'].forEach((side) => run('set_stock_battle', { side, players: [{ alloc: 3 }, { alloc: 3 }, { alloc: 3 }, { alloc: 3 }] }));
  run('stock_battle_reset');
  run('stock_battle_game', { loser: 'orange', winnerLeft: 2 });
  assert.strictEqual(left('blue'), '2,3,3,3');
  assert.strictEqual(left('orange'), '0,3,3,3');
  assert.strictEqual(state.stockBattle.orange.active, 1);
  // a winner can't gain stocks
  run('stock_battle_game', { loser: 'blue', winnerLeft: 9 });
  assert.strictEqual(left('orange'), '0,3,3,3');
  assert.strictEqual(left('blue'), '0,3,3,3');
  run('stock_battle_undo');
  assert.strictEqual(left('blue'), '2,3,3,3');
});
