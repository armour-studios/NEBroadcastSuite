// node test/series-length.test.js
// Series length past 7: Best of 1-99 (even lengths too), First to 1-50, wins needed, a level
// finish as a draw, the match handlers that set it, and a veto with more games than maps.
'use strict';
const assert = require('assert');
const series = require('../backend/series');
const vetoData = require('../backend/veto');
const createMatchHandlers = require('../backend/ws/match');

let failures = 0;
function eq(actual, expected, label) {
  try { assert.deepStrictEqual(actual, expected); console.log('PASS  ' + label); }
  catch (e) { failures++; console.log('FAIL  ' + label + '\n      expected: ' + JSON.stringify(expected) + '\n      actual:   ' + JSON.stringify(actual)); }
}

// ── lengths ──
eq(series.clampBestOf(10), 10, 'Best of 10 is kept (even length)');
eq(series.clampBestOf(25), 25, 'Best of 25 is kept');
eq(series.clampBestOf(29), 29, 'Bo29 (a 5-player, 15-stock crew battle) is kept');
eq(series.clampBestOf(140), 99, 'past 99 is clamped to 99');
eq(series.clampBestOf('7'), 7, 'a saved string still loads');
eq(series.clampBestOf(0, 5), 5, 'nothing usable falls back');
eq(series.clampBestOf(undefined, 3), 3, 'missing falls back');
eq(series.clampFirstTo(9), 9, 'First to 9 is kept');
eq(series.clampFirstTo(20), 20, 'First to 20 is kept');
eq(series.clampFirstTo(60), 50, 'First to past 50 is clamped');
eq(series.bestOfForFirstTo(15), 29, 'First to 15 plays as Best of 29');
eq(series.bestOfForFirstTo(9), 17, 'First to 9 plays as Best of 17');
eq(series.bestOfForFirstTo(13), 25, 'First to 13 plays as Best of 25');

// ── wins needed ──
eq(series.winsNeeded(1), 1, 'Bo1 needs 1');
eq(series.winsNeeded(5), 3, 'Bo5 needs 3');
eq(series.winsNeeded(7), 4, 'Bo7 needs 4');
eq(series.winsNeeded(10), 6, 'Bo10 needs 6');
eq(series.winsNeeded(25), 13, 'Bo25 needs 13');
eq(series.winsNeeded(series.bestOfForFirstTo(9)), 9, 'First to 9 needs 9');

// ── formats ──
eq(series.formatFor(10), 'bo10', 'format string for Bo10');
eq(series.bestOfFromFormat('bo10'), 10, 'bo10 reads as 10');
eq(series.bestOfFromFormat('BO 25'), 25, 'BO 25 reads as 25');
eq(series.bestOfFromFormat('ft4'), 7, 'ft4 reads as Bo7');
eq(series.bestOfFromFormat('bo5'), 5, 'old bo5 still reads');
eq(series.bestOfFromFormat('league'), 0, 'not a format');
eq(series.seriesText(10, 'bo'), 'Best of 10', 'wording Best of 10');
eq(series.seriesText(17, 'ft', true), 'FT9', 'wording FT9');

// ── series end: win at 6-4, draw at 5-5 in a Bo10 ──
eq(series.seriesResult(6, 4, 10), { done: true, winner: 'blue', draw: false }, 'Bo10 6-4: blue wins');
eq(series.seriesResult(4, 6, 10), { done: true, winner: 'orange', draw: false }, 'Bo10 4-6: orange wins');
eq(series.seriesResult(5, 5, 10), { done: true, winner: null, draw: true }, 'Bo10 5-5: a draw, no winner');
eq(series.seriesResult(5, 4, 10), { done: false, winner: null, draw: false }, 'Bo10 5-4: still live');
eq(series.seriesResult(5, 0, 10), { done: false, winner: null, draw: false }, 'Bo10 5-0: 5 wins is not enough');
eq(series.seriesResult(3, 2, 5), { done: true, winner: 'blue', draw: false }, 'Bo5 3-2 unchanged');
eq(series.seriesResult(1, 1, 3, 1), { done: true, winner: null, draw: true }, 'a drawn map counts as a game played');

// ── the match handlers ──
function makeHandlers() {
  const state = { bestOf: 5, seriesLabel: '', series: { blue: 0, orange: 0 }, game: { number: 1 }, match: { format: 'bo5', maps: [] }, owMatch: { seriesLabel: 'ft' } };
  let saves = 0;
  const noop = () => {};
  const h = createMatchHandlers({
    GAMES: {}, abbrForTeamName: noop, applyActiveGame: noop, broadcastFullState: noop, cleanTeamAbbr: noop,
    csCinematicApply: noop, csGameTeamsKey: noop, entrantOrgName: noop, finalizeAndResetSeries: noop,
    gameDefaultColors: noop, persistMatchCrest: noop, rebuildCombinedPlayers: noop, resetOvertimeTrigger: noop,
    retuneRoundLabel: noop, saveAppState: () => { saves++; }, state, swapTeamSides: noop, vetoDraws: () => 0, owDraftLoadMap: noop
  });
  return { h, state, saves: () => saves };
}
{
  const { h, state } = makeHandlers();
  h.set_best_of({ type: 'set_best_of', data: { value: 10 } });
  eq(state.bestOf, 10, 'set_best_of 10');
  eq(state.match.format, 'bo10', 'the match format follows to bo10');
  for (let i = 0; i < 8; i++) h.adjust_series({ data: { side: 'blue', delta: 1 } });
  eq(state.series.blue, 6, 'a side stops at the 6 wins a Bo10 needs');
  for (let i = 0; i < 4; i++) h.adjust_series({ data: { side: 'orange', delta: 1 } });
  eq(series.seriesResult(state.series.blue, state.series.orange, state.bestOf).winner, 'blue', 'Bo10 6-4 played on the handlers: blue wins');
  eq(state.game.number, 10, 'game number stays inside the Bo10');
  h.adjust_series({ data: { side: 'blue', delta: -1 } });
  h.adjust_series({ data: { side: 'orange', delta: 1 } });
  eq([state.series.blue, state.series.orange], [5, 5], 'Bo10 level at 5-5');
  eq(series.seriesResult(state.series.blue, state.series.orange, state.bestOf).draw, true, 'Bo10 5-5 on the handlers is a draw');

  h.set_best_of({ data: { value: 25 } });
  eq(state.bestOf, 25, 'set_best_of 25');
  eq(state.match.format, 'bo25', 'format bo25');
  h.set_best_of({ data: { value: 150 } });
  eq(state.bestOf, 99, 'set_best_of past 99 is clamped');
  h.set_best_of({ data: { value: 3 } });
  eq([state.bestOf, state.series.blue, state.series.orange], [3, 2, 2], 'shortening the series caps each side at the new wins needed');
  eq(state.game.number, 3, 'and the game number at the new length');
}
{
  const { h, state } = makeHandlers();
  h.set_first_to({ data: { value: 9 } });
  eq([state.bestOf, state.seriesLabel, state.owMatch.seriesLabel], [17, 'ft', 'ft'], 'set_first_to 9 = Best of 17 worded First to');
  h.set_first_to({ data: { value: 13 } });
  eq(state.bestOf, 25, 'First to 13 = Best of 25');
  h.set_first_to({ data: { value: 'x' } });
  eq(state.bestOf, 25, 'a bad First to is ignored');
  h.set_match({ data: { format: 'bo10' } });
  eq(state.bestOf, 10, 'set_match format bo10 sets Best of 10');
  h.set_match({ data: { maps: Array.from({ length: 30 }, (_, i) => ({ name: 'M' + i })) } });
  eq(state.match.maps.length, 30, 'match maps hold one row per game (30 for 30 games)');
  h.set_default_bo({ data: { bestOf: 12 } });
  eq(state.defaultBestOf, 12, 'default best-of takes 12');
}

// ── veto with more games than maps ──
{
  const POOL = 7;   // the 7-map active duty pool a CS2 veto runs on
  let seq;
  try { seq = vetoData.buildSequence('csgo', 10, POOL); } catch (e) { seq = e; }
  eq(Array.isArray(seq) && seq.length, 0, 'Bo10 on a 7-map pool bans nothing (every map is played)');
  eq(vetoData.buildSequence('csgo', 25, POOL).length, 0, 'Bo25 does not throw either');
  eq(vetoData.buildSequence('csgo', 3, POOL).length, 6, 'Bo3 keeps the authored order');
  eq(vetoData.buildSequence('csgo', 4, POOL).length, POOL - 4, 'an even Bo4 bans down to 4 maps');
  eq(vetoData.buildSequence('csgo', 10, vetoData.mapPool('csgo').length).length, vetoData.mapPool('csgo').length - 10, 'Bo10 on the full pool bans down to 10 maps');
  eq(vetoData.buildSequence('valorant', 10, 3).length, 0, 'a tiny pool with a long series bans nothing');
}

if (failures) { console.log(`\n${failures} failure(s)`); process.exit(1); }
console.log('\nseries-length: all passed');
