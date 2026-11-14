// node test/draft-swap-sides.test.js
// Pick / Ban and Swap Sides (GitHub #8, from an Overwatch show): the bans stuck to the side and did
// not follow the team that made them, so the producer undid and redid them on air. Drives the real
// draft engine out of server.js, the real swap_teams handler (backend/ws/match.js) and the real
// swapMapSides (backend/swap-map-sides.js), then checks the overlay's shot clock wiring: it never
// ran on the Overwatch / Marvel Rivals ban board ("the ban timer doesn't work").
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const draftData = require('../backend/draft');
const { swapMapSides } = require('../backend/swap-map-sides');
const createMatch = require('../backend/ws/match');

const src = require('./lib/server-source').serverSource();
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };
// A top-level function's source: one line when it closes on its own line, else up to the first '\n}'.
function fn(name) {
  const start = src.indexOf('\nfunction ' + name + '(');
  assert.ok(start >= 0, name + ' not found');
  const eol = src.indexOf('\n', start + 1);
  if (/\}\s*$/.test(src.slice(start, eol))) return src.slice(start, eol);
  return src.slice(start, src.indexOf('\n}', start) + 2);
}
function line(prefix) {
  const start = src.indexOf('\n' + prefix);
  assert.ok(start >= 0, prefix + ' not found');
  return src.slice(start, src.indexOf('\n', start + 1));
}

function world(game) {
  const state = {
    activeGame: game, activePlayer: { blue: '', orange: '' }, observedPlayer: null,
    teams: { blue: { name: 'Coe College', players: [] }, orange: { name: 'Brock University', players: [] } },
    series: { blue: 0, orange: 0 }, game: { number: 1 }, gameConfigs: {},
    owMatch: { bansByMap: [] }, mrMatch: { bansByMap: [] }, draft: { banCounts: {} },
  };
  const names = ['rebuildDraftTurn', 'owMapIdx', 'owDraftLoadMap', 'clearOwMapBans', 'draftBansPerTeam', 'draftSequence',
    'rebuildDraftSequence', 'draftLookPrefs', 'draftStart', 'setOwBanSlot', 'draftAction', 'draftUndo', 'draftReset'];
  const body = line('const PER_MAP_BAN_STORE') + line('const PER_MAP_BAN_SLOTS') + names.map(fn).join('\n')
    + '\nreturn { ' + names.join(', ') + ' };';
  const api = new Function('state', 'draftData', 'GAMES', body)(state, draftData, {});
  // swapTeamSides (backend/platforms/startgg-bracket.js) swaps the team objects and series, then
  // hands everything keyed by side to swapMapSides; only that part matters to the draft.
  const swapTeamSides = () => {
    const t = state.teams.blue; state.teams.blue = state.teams.orange; state.teams.orange = t;
    swapMapSides(state);
  };
  const noop = () => {};
  const h = createMatch({
    GAMES: {}, abbrForTeamName: () => '', applyActiveGame: noop, broadcastFullState: noop, cleanTeamAbbr: (x) => x || '',
    csCinematicApply: noop, csGameTeamsKey: noop, entrantOrgName: () => '', finalizeAndResetSeries: noop,
    gameDefaultColors: () => ({ a: '#00f', b: '#f80' }), persistMatchCrest: noop, rebuildCombinedPlayers: noop, resetOvertimeTrigger: noop,
    retuneRoundLabel: noop, saveAppState: noop, state, swapTeamSides, vetoDraws: noop, owDraftLoadMap: api.owDraftLoadMap, savedTeams: [],
  });
  return { state, api, swap: () => h.swap_teams({ data: {} }, {}) };
}
// The team on a side, by the side letter the draft uses (a = blue / left, b = orange / right).
const teamOf = (state, by) => state.teams[by === 'a' ? 'blue' : 'orange'].name;
const bannedBy = (state, hero) => { const o = state.draft.ops.find((x) => x.name === hero); return o && teamOf(state, o.by); };
const hudBan = (state, store, side, i) => (((((state[store].bansByMap || [])[0]) || {})[side] || [])[i] || {}).hero || '';

// 1. Overwatch, two bans a team (A-B-B-A): swap after two bans, before the match.
{
  const { state, api, swap } = world('overwatch');
  api.draftStart({ game: 'overwatch', teamStart: 'a', owBanCount: 4 });
  api.draftAction('Ana');       // Coe (blue)
  api.draftAction('Sombra');    // Brock (orange)
  const turnTeam = teamOf(state, state.draft.turn.team);
  const stamp = state.draft.turnAt;
  swap();
  ok(state.teams.blue.name === 'Brock University', 'the teams swapped sides');
  ok(bannedBy(state, 'Ana') === 'Coe College' && bannedBy(state, 'Sombra') === 'Brock University', 'each ban on the Pick / Ban board stays with the team that made it');
  ok(hudBan(state, 'owMatch', 'b', 0) === 'Ana' && hudBan(state, 'owMatch', 'a', 0) === 'Sombra', 'the HUD\'s per-map bans follow the team too');
  ok(teamOf(state, state.draft.turn.team) === turnTeam, 'the same team is still on the clock');
  ok(state.draft.turnAt === stamp, 'a swap does not restart the shot clock');
  api.draftAction('Reinhardt');
  ok(bannedBy(state, 'Reinhardt') === 'Brock University' && hudBan(state, 'owMatch', 'a', 1) === 'Reinhardt', 'the next ban goes to the team whose turn it was, on its new side');
  api.draftAction('Tracer');
  ok(bannedBy(state, 'Tracer') === 'Coe College' && state.draft.complete, 'the last ban is Coe\'s, as the order said before the swap');
  api.draftUndo();
  ok(hudBan(state, 'owMatch', 'b', 1) === '' && hudBan(state, 'owMatch', 'b', 0) === 'Ana', 'undo after a swap clears the right team\'s slot');
  swap();
  ok(bannedBy(state, 'Ana') === 'Coe College' && hudBan(state, 'owMatch', 'a', 0) === 'Ana' && hudBan(state, 'owMatch', 'b', 1) === 'Reinhardt', 'swapping back puts everything back');
  const before = state.draft.turnAt;
  state.draft.turnAt = before - 1000;
  api.draftReset();
  ok(state.draft.turnAt > before - 1000 && !state.draft.ops.length, 'Reset stamps a new turn, so the clock restarts');
}

// 2. Marvel Rivals keeps its bans per map in mrMatch the same way.
{
  const { state, api, swap } = world('marvel-rivals');
  api.draftStart({ game: 'marvel-rivals', teamStart: 'a' });
  const first = state.draft.sequence[0].by;
  api.draftAction('Hulk');
  const hulkTeam = bannedBy(state, 'Hulk');
  swap();
  ok(bannedBy(state, 'Hulk') === hulkTeam, 'Marvel Rivals: the ban follows its team');
  ok(hudBan(state, 'mrMatch', first === 'a' ? 'b' : 'a', 0) === 'Hulk' && hudBan(state, 'mrMatch', first, 0) === '', 'Marvel Rivals HUD bans follow too');
}

// 3. A draft with picks (League of Legends): picks and bans both travel with the team.
{
  const { state, api, swap } = world('league');
  api.draftStart({ game: 'league', teamStart: 'a' });
  const n = state.draft.sequence.findIndex((s) => s.action === 'pick') + 2;
  const champs = ['Ahri', 'Zed', 'Lux', 'Jinx', 'Thresh', 'Leona', 'Garen', 'Darius', 'Ezreal', 'Yasuo'];
  for (let i = 0; i < n; i++) api.draftAction(champs[i]);
  const owner = {}; state.draft.ops.forEach((o) => { owner[o.name] = teamOf(state, o.by); });
  swap();
  ok(state.draft.ops.some((o) => o.action === 'pick'), 'the board has picks');
  ok(state.draft.ops.every((o) => teamOf(state, o.by) === owner[o.name]), 'every pick and ban stays with its team');
  const next = state.draft.sequence[state.draft.ops.length];
  ok(next && state.draft.turn.team === next.by, 'the turn order is swapped with them');
}

// 4. The overlay runs the shot clock on ban boards, and a swap mid-turn does not restart it.
{
  const overlay = fs.readFileSync(path.join(__dirname, '..', 'overlay', 'draft.html'), 'utf8').replace(/\r\n/g, '\n');
  const tick = overlay.slice(overlay.indexOf('function tickTimer('), overlay.indexOf('\n    }\n', overlay.indexOf('function tickTimer(')));
  ok(tick.length > 0 && !/ban-mode/.test(tick), 'the ban board (Overwatch / Marvel Rivals) shows the shot clock');
  const key = (overlay.match(/const turnKey = ([^;]+);/) || [])[1] || '';
  ok(key && !/turn\.team/.test(key) && /turnAt/.test(key), 'the clock restarts on a new turn stamp, not when the acting side flips');
}

console.log('draft-swap-sides: all ' + pass + ' checks passed');
