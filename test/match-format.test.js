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

test('every game gets every kind; only one game\'s own tables stay on that game', () => {
  for (const g of Object.keys(GAMES)) {
    const kinds = new Set(MF.presetsFor(GAMES, g, isLobby).map((p) => p.kind));
    assert.deepStrictEqual([...kinds].sort(), ['points', 'series', 'stocks'], g + ' offers all three kinds');
    assert.ok(ids(g).includes('ft10') && ids(g).includes('lobby-custom') && ids(g).includes('crew-3x4'), g);
  }
  assert.ok(ids('mario-kart').includes('mkw-gp') && ids('mario-kart').includes('mk-tracks'));
  assert.ok(!ids('fortnite').includes('mkw-gp') && !ids('rocket-league').includes('mkw-gp') && !ids('tekken8').includes('fn-fncs'));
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
  assert.strictEqual(cur({ activeGame: 'rocket-league', bestOf: 3, matchFormat: { byGame: { 'rocket-league': 'mkw-gp' } } }), 'bo3');
  assert.strictEqual(cur({ activeGame: 'tekken8', bestOf: 3, matchFormat: { byGame: { tekken8: 'stock-10' } } }), 'stock-10');
  assert.strictEqual(cur({ activeGame: 'rocket-league', bestOf: 3, matchFormat: { byGame: { tekken8: 'stock-10' } } }), 'bo3', 'each game keeps its own format');
});

test('a preset is pushed into its engine through the engine\'s own handlers', () => {
  const calls = []; const run = (t, d) => calls.push([t, d]);
  MF.applyPreset(MF.findPreset('ft3'), {}, run);
  assert.deepStrictEqual(calls, [['set_stock_battle', { drivesSeries: false }], ['set_best_of', { value: 5 }], ['set_series_label', { label: 'ft' }]]);
  calls.length = 0;
  MF.applyPreset(MF.findPreset('mkw-gp'), { activeGame: 'mario-kart' }, run);
  assert.deepStrictEqual(calls.slice(1), [['set_br_mode', { game: 'mario-kart' }], ['set_br_mode', { mode: 'mkw-24' }], ['set_br', { scoringPreset: 'mkw24', format: { matches: 4 } }]]);
  calls.length = 0;
  MF.applyPreset(MF.findPreset('mk-tracks'), { activeGame: 'mario-kart' }, run);
  assert.deepStrictEqual(calls.slice(1), [['set_br_mode', { game: 'mario-kart' }]], 'the track list keeps the race count it set');
  calls.length = 0;
  MF.applyPreset(MF.findPreset('lobby-custom'), { activeGame: 'rocket-league' }, run);
  assert.deepStrictEqual(calls[1], ['set_br_mode', { game: 'rocket-league' }], 'a points format on any game moves the board onto it');
  calls.length = 0;
  MF.applyPreset(MF.findPreset('koth-3'), { stockBattle: { visible: false } }, run);
  assert.strictEqual(calls[0][0], 'set_stock_battle');
  assert.strictEqual(calls[0][1].drivesSeries, true, 'a stock format drives the series score');
  assert.deepStrictEqual(calls[1][1].players.map((p) => p.alloc), [1, 1, 1], 'one life each, pre-filled');
  calls.length = 0;
  MF.applyPreset(MF.findPreset('bo3'), { stockBattle: { visible: true } }, run);
  assert.deepStrictEqual(calls[0], ['set_stock_battle', { visible: false, drivesSeries: false }], 'leaving stocks takes the stock bar off air and hands the score back');
});

test('describe says what is on air in one line', () => {
  assert.strictEqual(MF.describe({ activeGame: 'tekken8', bestOf: 5, seriesLabel: 'ft', series: { blue: 2, orange: 1 } }, GAMES, isLobby).line, 'First to 3 · 2–1');
  assert.strictEqual(MF.describe({ activeGame: 'mario-kart', br: { format: { matches: 16 }, results: [{ match: 1 }, { match: 1 }, { match: 2 }] } }, GAMES, isLobby).line, 'Race 3 of 16');
  const sb = { total: 10, blue: { players: [{ alloc: 2, left: 0 }, { alloc: 3, left: 3 }, { alloc: 5, left: 5 }] }, orange: { players: [{ alloc: 4, left: 1 }, { alloc: 3, left: 3 }, { alloc: 3, left: 3 }] } };
  assert.strictEqual(MF.describe({ activeGame: 'tekken8', matchFormat: { byGame: { tekken8: 'stock-10' } }, stockBattle: sb }, GAMES, isLobby).line, 'Stocks taken 3–2 · first to 10');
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

test('a stock format is the series score, so every scoreboard reads it (FT10, stocks taken)', () => {
  const { state, run } = stockEngine();
  state.series = { blue: 0, orange: 0 }; state.game = { number: 1 }; state.bestOf = 3; state.match = { format: 'bo3' };
  run('set_stock_battle', { total: 10, size: 3, maxEach: 8, drivesSeries: true });
  run('set_stock_battle', { side: 'blue', players: [{ alloc: 2 }, { alloc: 3 }, { alloc: 5 }] });
  run('set_stock_battle', { side: 'orange', players: [{ alloc: 4 }, { alloc: 3 }, { alloc: 3 }] });
  run('stock_battle_reset');
  run('stock_battle_game', { loser: 'orange' }); run('stock_battle_game', { loser: 'orange' }); run('stock_battle_game', { loser: 'blue' });
  assert.deepStrictEqual([state.bestOf, state.seriesLabel, state.series.blue, state.series.orange, state.match.format], [19, 'ft', 2, 1, 'bo19']);
  // without a stock format the series is left alone
  const b = stockEngine(); b.state.series = { blue: 1, orange: 0 }; b.state.bestOf = 3;
  b.run('set_stock_battle', { total: 10 }); b.run('stock_battle_game', { loser: 'orange' });
  assert.deepStrictEqual([b.state.bestOf, b.state.series.blue], [3, 1]);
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
