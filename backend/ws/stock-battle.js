'use strict';
// Stock battle: team "custom stock" sets (Tekken 3v3 FT10 and the like). Each team splits a pool of
// stocks (10) over its players before the set (every player 1..8). Winner stays; the loser of a game
// loses one stock; a player with none left is out and the team sends in a teammate who still has
// some. First team to take every one of the other team's stocks wins the set.
//
// state.stockBattle = { visible, total, minEach, maxEach, winner, history[],
//   blue/orange: { players: [{ name, char, alloc, left }], active } }
// Everything is derived from alloc/left, so Undo is a snapshot of the two sides.
let ctx, state, broadcastFullState, saveAppState;

const SIDES = ['blue', 'orange'];
const blankSide = (n = 3) => ({ players: Array.from({ length: n }, () => ({ name: '', char: '', alloc: 0, left: 0 })), active: 0 });

function sb() {
  if (!state.stockBattle || typeof state.stockBattle !== 'object') state.stockBattle = {};
  const s = state.stockBattle;
  if (typeof s.total !== 'number') s.total = 10;
  if (typeof s.minEach !== 'number') s.minEach = 1;
  if (typeof s.maxEach !== 'number') s.maxEach = 8;
  if (typeof s.visible !== 'boolean') s.visible = false;
  if (typeof s.winner !== 'string') s.winner = '';
  // 'one': the loser of a game loses one stock (Tekken custom stock, King of the Hill).
  // 'carry': the loser is out and the winner stays on with the stocks they have left (crew battles).
  if (s.perGame !== 'one' && s.perGame !== 'carry') s.perGame = 'one';
  if (!Array.isArray(s.history)) s.history = [];
  SIDES.forEach((k) => { if (!s[k] || !Array.isArray(s[k].players)) s[k] = blankSide(); });
  return s;
}
const teamLeft = (side) => side.players.reduce((t, p) => t + (Number(p.left) || 0), 0);
const firstAlive = (side, from = 0) => {
  const n = side.players.length;
  for (let i = 0; i < n; i++) { const j = (from + i) % n; if ((side.players[j].left || 0) > 0) return j; }
  return -1;
};
function snapshot(s) { return JSON.stringify({ blue: s.blue, orange: s.orange, winner: s.winner }); }
function pushHistory(s) { s.history.push(snapshot(s)); if (s.history.length > 60) s.history.shift(); }
function checkWinner(s) {
  const b = teamLeft(s.blue), o = teamLeft(s.orange);
  s.winner = b <= 0 && o > 0 ? 'orange' : o <= 0 && b > 0 ? 'blue' : '';
}
// Player names default to the team's roster on the Match page (first N players).
function fillNamesFromTeams(s) {
  SIDES.forEach((k) => {
    const roster = ((state.teams && state.teams[k] && state.teams[k].players) || []).map((p) => (p && p.name) || '').filter(Boolean);
    s[k].players.forEach((p, i) => { if (!p.name && roster[i]) p.name = roster[i]; });
  });
}
// When the match format is a stock format the stock count IS the series score: every scoreboard
// then reads it with no change of its own (first to 10 stocks = FT10, stocks taken = the score).
function syncSeries(s) {
  if (!s.drivesSeries) return;
  const taken = (k) => Math.max(0, s[k].players.reduce((t, p) => t + (Number(p.alloc) || 0), 0) - teamLeft(s[k]));
  state.bestOf = Math.max(1, 2 * s.total - 1);
  state.seriesLabel = 'ft';
  if (state.owMatch) state.owMatch.seriesLabel = 'ft';
  if (!state.series || typeof state.series !== 'object') state.series = { blue: 0, orange: 0 };
  state.series.blue = taken('orange');
  state.series.orange = taken('blue');
  if (state.game) state.game.number = Math.max(1, Math.min(state.bestOf, state.series.blue + state.series.orange + 1));
  const fmt = (state.match && state.match.format) || '';
  if (/^bo\d+$/i.test(fmt)) state.match.format = 'bo' + state.bestOf;
}
function done() { syncSeries(sb()); saveAppState(); broadcastFullState(); }

const handlers = {
  // Settings and the allocation: { total?, size?, visible?, side?, players?: [{ name?, char?, alloc? }], active? }
  set_stock_battle(msg) {
    const d = msg.data || {};
    const s = sb();
    if (d.total != null) s.total = Math.max(1, Math.min(50, parseInt(d.total, 10) || 10));
    if (d.maxEach != null) s.maxEach = Math.max(1, Math.min(50, parseInt(d.maxEach, 10) || 8));
    if (d.minEach != null) s.minEach = Math.max(0, Math.min(s.maxEach, parseInt(d.minEach, 10) || 0));
    if (d.perGame === 'one' || d.perGame === 'carry') s.perGame = d.perGame;
    if (typeof d.drivesSeries === 'boolean') s.drivesSeries = d.drivesSeries;
    if (typeof d.visible === 'boolean') s.visible = d.visible;
    if (d.size != null) {
      const n = Math.max(2, Math.min(5, parseInt(d.size, 10) || 3));
      SIDES.forEach((k) => {
        while (s[k].players.length < n) s[k].players.push({ name: '', char: '', alloc: 0, left: 0 });
        s[k].players.length = n;
        if (s[k].active >= n) s[k].active = 0;
      });
    }
    if (SIDES.includes(d.side)) {
      const side = s[d.side];
      if (Array.isArray(d.players)) {
        d.players.slice(0, side.players.length).forEach((p, i) => {
          if (!p || typeof p !== 'object') return;
          const cur = side.players[i];
          if (typeof p.name === 'string') cur.name = p.name.slice(0, 40);
          if (typeof p.char === 'string') cur.char = p.char.slice(0, 40);
          if (p.alloc != null) {
            // a new allocation before the set starts also refills the player (left follows alloc
            // while nobody has lost a stock yet); mid-set it only changes what the pool shows
            const a = Math.max(0, Math.min(s.maxEach, parseInt(p.alloc, 10) || 0));
            const untouched = cur.left === cur.alloc;
            cur.alloc = a;
            if (untouched) cur.left = a;
          }
        });
      }
      if (d.active != null) { const a = parseInt(d.active, 10); if (a >= 0 && a < side.players.length && (side.players[a].left || 0) > 0) side.active = a; }
    }
    checkWinner(s);
    done();
  },

  // A game ended: `loser` loses one stock from the player who was in. Out of stocks -> the next
  // teammate who has some goes in (the panel can pick another with set_stock_battle active).
  // Crew battles ('carry', or winnerLeft sent): the loser's player is out, and the winner's player
  // stays on with `winnerLeft` stocks (what the game screen shows, 1 or more).
  stock_battle_game(msg) {
    const d = msg.data || {};
    const s = sb();
    if (!SIDES.includes(d.loser) || s.winner) return;
    const side = s[d.loser];
    const p = side.players[side.active];
    if (!p || (p.left || 0) <= 0) return;
    pushHistory(s);
    if (s.perGame === 'carry' || d.winnerLeft != null) {
      const ws = s[d.loser === 'blue' ? 'orange' : 'blue'];
      const wp = ws.players[ws.active];
      if (wp && d.winnerLeft != null) wp.left = Math.max(1, Math.min(wp.left || 1, parseInt(d.winnerLeft, 10) || 1));
      p.left = 0;
    } else p.left -= 1;
    if (p.left <= 0) {
      const nx = firstAlive(side, side.active + 1);
      side.active = nx >= 0 ? nx : side.active;
    }
    checkWinner(s);
    done();
  },

  stock_battle_undo() {
    const s = sb();
    const prev = s.history.pop();
    if (!prev) return;
    try { const o = JSON.parse(prev); s.blue = o.blue; s.orange = o.orange; s.winner = o.winner || ''; } catch (e) { return; }
    done();
  },

  // Start the set again from the allocation (everyone back to their allocated stocks).
  stock_battle_reset(msg) {
    const s = sb();
    pushHistory(s);
    SIDES.forEach((k) => {
      s[k].players.forEach((p) => { p.left = p.alloc; });
      const fa = firstAlive(s[k], 0);
      s[k].active = fa >= 0 ? fa : 0;
    });
    s.winner = '';
    if (msg && msg.data && msg.data.clearNames) SIDES.forEach((k) => s[k].players.forEach((p) => { p.name = ''; p.char = ''; }));
    fillNamesFromTeams(s);
    done();
  },

  stock_battle_names_from_teams() {
    const s = sb();
    SIDES.forEach((k) => s[k].players.forEach((p) => { p.name = ''; }));
    fillNamesFromTeams(s);
    done();
  },
};

module.exports = function createStockBattleHandlers(c) {
  ctx = c;
  ({ state, broadcastFullState, saveAppState } = c);
  sb();
  return handlers;
};
module.exports._test = { teamLeft, firstAlive };
