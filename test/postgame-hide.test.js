// node test/postgame-hide.test.js
// Manual "Hide post-game" (hide_postgame): takes the post-game scoreboard down now, for this match
// only. Nothing from the same match brings it back, and the next match's board still shows.
// Drives the real hidePostGame and finalizePostGameBoard out of server.js.
'use strict';
const assert = require('assert');

const src = require('./lib/server-source').serverSource().replace(/\r\n/g, '\n');
function fn(name) {
  const start = src.indexOf('\nfunction ' + name + '(');
  assert.ok(start >= 0, name + ' not found');
  return src.slice(start, src.indexOf('\n}', start) + 2);
}

// The latch is per match: MatchEnded, MatchCreated and the kickoff all clear it.
assert.ok(/_newMatchSinceEnd = false;\n\s*_postGameHidden = false;/.test(fn('handleMatchEnded')), 'handleMatchEnded clears it (the next board shows)');
assert.ok(/_postGameHidden = false;/.test(fn('handleMatchCreated')), 'handleMatchCreated clears it');
assert.ok(/_postGameHidden = false;/.test(fn('returnToInGameForKickoff')), 'the kickoff clears it');
assert.ok(/if \(_postGameHidden\) return;/.test(fn('handleGoalReplayStart')), 'a late replay of the hidden match does not take the screen');
assert.ok(/if \(_postGameHidden\) \{\s*logAuto\('rl-scene', 'Post-game board skipped: the producer hid it/.test(fn('finalizePostGameBoard')), 'finalize skips a hidden board');
assert.ok(/hide_postgame\(msg, ws\) \{\s*sendWs\(ws, \{ type: 'postgame-hide-result', data: hidePostGame\(\) \}\);/
  .test(require('fs').readFileSync(require('path').join(__dirname, '..', 'backend', 'ws', 'rocket-league.js'), 'utf8')), 'hide_postgame is registered');

function world() {
  const out = { cleared: 0, boards: 0, cancelled: 0, logs: [] };
  const state = { view: 'hud', awaitingKickoff: true, inReplay: false, scoreboard: null, series: { blue: 1, orange: 0 },
    game: { number: 2, blueScore: 3, orangeScore: 1 }, obs: { postGame: {}, scenes: {} } };
  const body = 'let _postGameHidden = false, _newMatchSinceEnd = false, _boardShownAt = 0, _postGameTimer = null,'
    + ' _boardSeriesTimer = null, _boardNewMatchTimer = null, _pendingPostGameFinalize = false, _pendingFinalizeFallbackTimer = null,'
    + ' _pendingFinalizeDirectTimer = null, _pendingFinalizeRoster = null, _pendingFinalizeScores = null;\n'
    + fn('hidePostGame') + '\n' + fn('finalizePostGameBoard')
    + '\nreturn { hidePostGame, finalizePostGameBoard,'
    + ' matchEnded: () => { _newMatchSinceEnd = false; _postGameHidden = false; },'
    + ' pending: () => { _pendingPostGameFinalize = true; _pendingFinalizeFallbackTimer = 1; },'
    + ' isPending: () => _pendingPostGameFinalize, armCut: () => { _postGameTimer = 1; } };';
  const api = new Function('state', 'clearTimeout', 'setTimeout', 'clearPostGameBoard', 'broadcast', 'bridgeClients', 'logAuto',
    'scoreboardRoster', 'obsSwitch', 'rlSwitchScene', 'broadcastRlSceneResult', body)(
    state, () => {}, () => 1,
    () => { out.cleared++; state.view = 'hud'; state.scoreboard = null; },
    (c, m) => {
      if (m.type === 'view_change' && m.data.view === 'scoreboard') out.boards++;
      if (m.type === 'rl-scene-result' && /hidden/.test(m.data.message)) out.cancelled++;
    },
    null, (k, m) => out.logs.push(m), () => ({}), () => {}, () => ({ ok: true }), () => {});
  return { state, out, api };
}

// 1. Board up -> Hide takes it down at once and says so.
{
  const w = world();
  w.api.finalizePostGameBoard();
  assert.strictEqual(w.state.view, 'scoreboard');
  const r = w.api.hidePostGame();
  assert.ok(r.ok && /hidden/i.test(r.message), JSON.stringify(r));
  assert.strictEqual(w.state.view, 'hud');
  assert.strictEqual(w.out.cleared, 1);
  console.log('PASS  board up: Hide post-game takes it down');
}
// 2. Nothing showing -> a harmless no-op (no clear broadcast, nothing latched).
{
  const w = world();
  const r = w.api.hidePostGame();
  assert.strictEqual(r.ok, false);
  assert.strictEqual(w.out.cleared, 0);
  w.api.finalizePostGameBoard();
  assert.strictEqual(w.state.view, 'scoreboard', 'a later board still shows: nothing was latched');
  console.log('PASS  no board: nothing happens');
}
// 3. The same match cannot bring it back (a late finalize, e.g. the replay-end fallback).
{
  const w = world();
  w.api.finalizePostGameBoard();
  w.api.hidePostGame();
  w.api.finalizePostGameBoard();
  assert.strictEqual(w.state.view, 'hud');
  assert.strictEqual(w.out.boards, 1, 'shown once, never again for this match');
  console.log('PASS  a hidden board does not pop back up for the same match');
}
// 4. The next match's board shows as normal (MatchEnded clears the latch).
{
  const w = world();
  w.api.finalizePostGameBoard();
  w.api.hidePostGame();
  w.api.matchEnded();
  w.api.finalizePostGameBoard();
  assert.strictEqual(w.state.view, 'scoreboard');
  assert.strictEqual(w.out.boards, 2);
  console.log('PASS  the next match\'s post-game still shows');
}
// 5. Still pending (winning-goal replay playing): Hide cancels it, so it never goes up.
{
  const w = world();
  w.state.view = 'goal'; w.state.inReplay = true;
  w.api.pending();
  assert.strictEqual(w.api.hidePostGame().ok, true);
  assert.strictEqual(w.api.isPending(), false);
  assert.strictEqual(w.state.inReplay, false, 'the replay end will not cut OBS back to In-Game');
  w.api.finalizePostGameBoard();
  assert.strictEqual(w.out.boards, 0);
  console.log('PASS  a board still pending is cancelled');
}
// 6. A pending post-game cut to casters is cancelled with a message.
{
  const w = world();
  w.api.finalizePostGameBoard();
  w.api.armCut();
  w.api.hidePostGame();
  assert.strictEqual(w.out.cancelled, 1);
  console.log('PASS  a pending caster cut is cancelled with a message');
}
console.log('\nAll post-game hide tests passed.');
