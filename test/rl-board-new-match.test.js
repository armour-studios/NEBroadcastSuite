// node test/rl-board-new-match.test.js
// Rocket League post-game scoreboard: it leaves the moment the NEXT MATCH IS CREATED (no minimum time
// on screen: back-to-back games), and a match created before the board went up skips the board.
// Drives the real clearBoardForNewMatch out of server.js.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const src = require('./lib/server-source').serverSource().replace(/\r\n/g, '\n');
function fn(name) {
  const start = src.indexOf('\nfunction ' + name + '(');
  assert.ok(start >= 0, name + ' not found');
  return src.slice(start, src.indexOf('\n}', start) + 2);
}
assert.ok(!/BOARD_MIN_MS/.test(fn('clearBoardForNewMatch')), 'no minimum time on screen for the next match');
const created = fn('handleMatchCreated');
assert.ok(/if \(holdBoard\) clearBoardForNewMatch\(\);/.test(created), 'handleMatchCreated clears the board');
assert.ok(/_newMatchSinceEnd = true;/.test(created), 'handleMatchCreated remembers a new match exists');
assert.ok(/_newMatchSinceEnd = false;/.test(fn('handleMatchEnded')), 'handleMatchEnded resets it');
assert.ok(/if \(_newMatchSinceEnd\) \{\s*logAuto\('rl-scene', 'Post-game board skipped/.test(src), 'a board still pending when the next match is created is skipped');

function world() {
  const out = { cleared: 0, resets: 0, cancelledCasterCut: 0 };
  const state = { view: 'scoreboard', game: { number: 2 } };
  const body = 'let _boardShownAt = 0, _newMatchSinceEnd = false, _boardNewMatchTimer = null, _postGameTimer = null;\n'
    + fn('clearBoardForNewMatch')
    + '\nreturn { clearBoardForNewMatch, setCasterCut: (v) => { _postGameTimer = v; } };';
  const api = new Function('state', 'clearTimeout', 'clearPostGameBoard', 'broadcast', 'bridgeClients', 'logAuto', body)(
    state, () => {},
    () => { out.cleared++; state.view = 'hud'; },
    (c, m) => { if (m.type === 'game_reset') out.resets++; if (m.type === 'rl-scene-result') out.cancelledCasterCut++; },
    null, () => {});
  return { state, out, api };
}

// 1. Next match created → the board leaves at once and the overlays reset, however briefly it was up.
{
  const w = world();
  w.api.clearBoardForNewMatch();
  assert.strictEqual(w.state.view, 'hud');
  assert.strictEqual(w.out.cleared, 1);
  assert.strictEqual(w.out.resets, 1, 'overlays get a game_reset');
  console.log('PASS  next match created: the board leaves straight away (back-to-back friendly)');
}
// 2. A pending post-game cut to casters is cancelled, and says so.
{
  const w = world();
  w.api.setCasterCut({});
  w.api.clearBoardForNewMatch();
  assert.strictEqual(w.out.cancelledCasterCut, 1);
  console.log('PASS  a pending caster cut is cancelled with a message');
}
// 3. Already off the board (kickoff came first) → nothing happens.
{
  const w = world();
  w.state.view = 'hud';
  w.api.clearBoardForNewMatch();
  assert.strictEqual(w.out.cleared, 0);
  console.log('PASS  no board, nothing to clear');
}
// ── MatchCreated missed: the live packets show a fresh match ──
function packetWorld() {
  const out = { cleared: 0 };
  const state = { view: 'scoreboard', awaitingKickoff: true, game: { number: 3 } };
  const body = 'let _boardShownAt = Date.now() - 10000, _newMatchSinceEnd = false;\n'
    + fn('maybeClearBoardFromPacket')
    + '\nreturn { maybeClearBoardFromPacket, seen: () => _newMatchSinceEnd, justShown: () => { _boardShownAt = Date.now(); } };';
  const api = new Function('state', 'clearBoardForNewMatch', 'logAuto', body)(
    state, () => { out.cleared++; state.view = 'hud'; }, () => {});
  return { state, out, api };
}
const fresh = { bHasWinner: false, TimeSeconds: 300, Teams: [{ TeamNum: 0, Score: 0 }, { TeamNum: 1, Score: 0 }] };
const freshPlayers = [{ Name: 'a', Score: 0 }, { Name: 'b', Score: 0 }];
// 4. A fresh match in the feed (no winner, 0-0, nobody scored, clock at 5:00) clears the board.
{
  const w = packetWorld();
  w.api.maybeClearBoardFromPacket(fresh, freshPlayers);
  assert.strictEqual(w.out.cleared, 1);
  assert.strictEqual(w.api.seen(), true, 'remembers a new match exists');
  console.log('PASS  missed MatchCreated: a fresh match in the live feed clears the board');
}
// 5. The match that just ended never looks fresh: winner set, a score, points, or a used clock.
{
  const cases = [
    [{ ...fresh, bHasWinner: true }, freshPlayers, 'winner'],
    [{ ...fresh, Teams: [{ TeamNum: 0, Score: 3 }, { TeamNum: 1, Score: 1 }] }, freshPlayers, 'score'],
    [fresh, [{ Name: 'a', Score: 420 }], 'player points'],
    [{ ...fresh, TimeSeconds: 0 }, freshPlayers, 'clock used'],
    [{ TimeSeconds: 300, Teams: fresh.Teams }, freshPlayers, 'no winner flag in the packet'],
  ];
  for (const [g, p, why] of cases) {
    const w = packetWorld();
    w.api.maybeClearBoardFromPacket(g, p);
    assert.strictEqual(w.out.cleared, 0, why);
  }
  const w = packetWorld();
  w.api.justShown();
  w.api.maybeClearBoardFromPacket(fresh, freshPlayers);
  assert.strictEqual(w.out.cleared, 0, 'not in the first seconds after the board went up');
  console.log('PASS  the ended match (winner / score / points / clock) and the first seconds never clear it');
}
// ── A new series loaded while the board is up ──
assert.ok(/if \(state\.view === 'scoreboard'\) clearBoardForNewSeries\(\);/.test(fn('finalizeAndResetSeries')), 'a series reset clears the board');
function seriesWorld(shownAgoMs) {
  const out = { cleared: 0, resets: 0, timers: [] };
  const state = { view: 'scoreboard', game: { number: 1 } };
  const body = 'let _boardShownAt = Date.now() - ' + shownAgoMs + ';\n'
    + src.match(/const SERIES_BOARD_HOLD_MS = \d+;\nlet _boardSeriesTimer = null;/)[0] + '\n'
    + fn('clearBoardForNewSeries') + '\nreturn { clearBoardForNewSeries };';
  const api = new Function('state', 'setTimeout', 'clearPostGameBoard', 'broadcast', 'bridgeClients', 'logAuto', body)(
    state, (f, ms) => { out.timers.push({ f, ms }); return 1; },
    () => { out.cleared++; state.view = 'hud'; },
    (c, m) => { if (m.type === 'game_reset') out.resets++; }, null, () => {});
  return { state, out, api };
}
// 6. Board up 60s, next series loaded → it goes straight away (after a 0ms tick) and overlays reset.
{
  const w = seriesWorld(60000);
  w.api.clearBoardForNewSeries();
  assert.strictEqual(w.out.timers.length, 1);
  assert.strictEqual(w.out.timers[0].ms, 0);
  w.out.timers[0].f();
  assert.strictEqual(w.out.cleared, 1); assert.strictEqual(w.out.resets, 1);
  console.log('PASS  new series: the finished series\' board leaves');
}
// 7. Auto-advance seconds after the final game → the board still gets its time on screen first.
{
  const w = seriesWorld(2000);
  w.api.clearBoardForNewSeries();
  assert.ok(w.out.timers[0].ms >= 12000 && w.out.timers[0].ms <= 13000, String(w.out.timers[0].ms));
  w.api.clearBoardForNewSeries();
  assert.strictEqual(w.out.timers.length, 1, 'one pending clear at a time');
  w.state.view = 'hud';   // the kickoff / a caster cut took it down meanwhile
  w.out.timers[0].f();
  assert.strictEqual(w.out.cleared, 0, 'nothing to clear by then');
  console.log('PASS  a series that auto-advances right away keeps the final board up briefly first');
}
console.log('\nAll RL board / new match tests passed.');
