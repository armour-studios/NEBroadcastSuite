'use strict';
// Match format: ONE place that says how the match on air is scored. Games score in three ways,
// and the app already has an engine for each; this layer picks one, sets it up from a preset and
// describes it, so the panel and the overlays never have to guess.
//
//   series  best of N / first to N games (Rocket League Bo5, Tekken FT2/FT3, Valorant Bo3).
//           Engine: state.bestOf + state.seriesLabel + state.series (backend/ws/match.js).
//   points  a points table per finishing place, summed over N races/matches (Mario Kart Grand
//           Prix and team wars, Fortnite FNCS). Engine: the lobby board, state.br
//           (backend/ws/battle-royale.js). Only for lobby games.
//   stocks  each team has a pool of stocks/lives split over its players; the loser of a game
//           loses stock, a player with none left is out, first to empty the other pool wins
//           (Tekken 3v3 custom stock FT10, King of the Hill, Smash crew battles).
//           Engine: state.stockBattle (backend/ws/stock-battle.js).
//
// state.matchFormat = { byGame: { <gameId>: '<preset id>' } }   each game remembers its own format
// (Tekken on a stock battle, Mario Kart on a Grand Prix); a game with none uses its default.
function pickedId(state) {
  const mf = state.matchFormat || {};
  return String(((mf.byGame || {})[state.activeGame]) || '');
}
// Presets carry only what differs; applyPreset() pushes them into the engine through its own WS
// handlers, so every rule the engines already enforce (clamping the series, the MKW table...)
// still holds.
//
// Sources for the built-in numbers:
//   Tekken 8: games are first to 3 rounds; sets FT2 in pools, FT3 from Top 8 (Evo / TWT rules).
//   Mario Kart 8 Deluxe: 12 racers, 15-12-10-9-8-7-6-5-4-3-2-1 (82 a race; a 12-race 6v6 war is
//   984 points, MKCentral). Mario Kart World: 24 racers, 15-12-10-9-9-8-8-7-7-6-6-6-5-5-5-4-4-4-
//   3-3-3-2-2-1 (Super Mario Wiki). A Grand Prix cup is 4 races.
//   Smash crew battle: each player brings stocks (usually 3), winner stays with the stocks they
//   have left, the team that runs out loses.

const KINDS = {
  series: { id: 'series', name: 'Best of / first to', short: 'Series' },
  points: { id: 'points', name: 'Points', short: 'Points' },
  stocks: { id: 'stocks', name: 'Stocks', short: 'Stocks' }
};

// Every kind works on every game: a Rocket League 1v1 crew battle, a points league on any game, a
// first-to-10 on anything. `for` only narrows a preset tied to one game's own rules (the Mario
// Kart tables, FNCS): 'all' | 'lobby' | 'fgc' | 'stocks' | [game ids].
// stocks presets: total (pool per team), size (players per team), minEach/maxEach (a player's
// share), perGame 'one' (loser loses one stock) | 'carry' (loser is out, the winner keeps the
// stocks they have left: crew battles), even: true pre-fills an even split.
const PRESETS = [
  { id: 'bo1', kind: 'series', for: 'all', name: 'Best of 1', bestOf: 1, label: 'bo' },
  { id: 'bo3', kind: 'series', for: 'all', name: 'Best of 3', bestOf: 3, label: 'bo' },
  { id: 'bo5', kind: 'series', for: 'all', name: 'Best of 5', bestOf: 5, label: 'bo' },
  { id: 'bo7', kind: 'series', for: 'all', name: 'Best of 7', bestOf: 7, label: 'bo' },
  { id: 'ft2', kind: 'series', for: 'all', name: 'First to 2', bestOf: 3, label: 'ft', note: 'FGC pools (Tekken, Street Fighter)' },
  { id: 'ft3', kind: 'series', for: 'all', name: 'First to 3', bestOf: 5, label: 'ft', note: 'FGC Top 8 and finals' },
  { id: 'ft4', kind: 'series', for: 'all', name: 'First to 4', bestOf: 7, label: 'ft' },
  { id: 'ft5', kind: 'series', for: 'all', name: 'First to 5', bestOf: 9, label: 'ft', note: 'exhibitions' },
  { id: 'ft10', kind: 'series', for: 'all', name: 'First to 10', bestOf: 19, label: 'ft', note: 'money matches, exhibitions' },

  { id: 'mk8dx-gp', kind: 'points', for: ['mario-kart'], name: 'MK8 Deluxe Grand Prix: 4 races, 12 racers', brMode: 'mk8dx-12', scoring: 'mk8dx', races: 4 },
  { id: 'mk8dx-war', kind: 'points', for: ['mario-kart'], name: 'MK8 Deluxe team war: 12 races', brMode: 'mk8dx-12', scoring: 'mk8dx', races: 12, note: '6v6: a team scores its racers\' places added up' },
  { id: 'mkw-gp', kind: 'points', for: ['mario-kart'], name: 'Mario Kart World Grand Prix: 4 races, 24 racers', brMode: 'mkw-24', scoring: 'mkw24', races: 4 },
  { id: 'mk-tracks', kind: 'points', for: ['mario-kart'], name: 'Track list: one race per track', races: 0, note: 'paste the organizer\'s track list on the race board; it sets the race count' },
  { id: 'fn-fncs', kind: 'points', for: ['fortnite'], name: 'FNCS lobby: 6 matches', brMode: 'br-build', scoring: 'fncsFinals', races: 6 },
  { id: 'lobby-custom', kind: 'points', for: 'all', name: 'Points: your own table', races: 0, note: 'set the points table and the number of races or matches on the board' },

  { id: 'stock-10', kind: 'stocks', for: 'all', name: '3v3 custom stock, first to 10', total: 10, size: 3, minEach: 1, maxEach: 8, perGame: 'one', note: 'each team splits 10 stocks (1 to 8 a player), winner stays, loser loses 1' },
  { id: 'koth-3', kind: 'stocks', for: 'all', name: '3v3 King of the Hill (one life each)', total: 3, size: 3, minEach: 1, maxEach: 1, perGame: 'one', even: true, note: 'winner stays, the loser is out' },
  { id: 'koth-5', kind: 'stocks', for: 'all', name: '5v5 King of the Hill (one life each)', total: 5, size: 5, minEach: 1, maxEach: 1, perGame: 'one', even: true, note: 'winner stays, the loser is out' },
  { id: 'crew-3x4', kind: 'stocks', for: 'all', name: 'Crew battle: 4 players, 3 stocks each', total: 12, size: 4, minEach: 1, maxEach: 12, perGame: 'carry', even: true, note: 'winner stays with the stocks they have left' },
  { id: 'crew-3x5', kind: 'stocks', for: 'all', name: 'Crew battle: 5 players, 3 stocks each', total: 15, size: 5, minEach: 1, maxEach: 15, perGame: 'carry', even: true, note: 'winner stays with the stocks they have left' }
];

function gameInfo(GAMES, gameId) { return (GAMES && GAMES[gameId]) || { features: [] }; }
function offeredOn(preset, GAMES, gameId, isLobbyGame) {
  const g = gameInfo(GAMES, gameId); const f = g.features || [];
  const lobby = typeof isLobbyGame === 'function' ? isLobbyGame(gameId) : f.includes('lobby');
  const w = preset.for;
  if (Array.isArray(w)) return w.includes(gameId);
  if (w === 'lobby') return lobby;
  if (w === 'fgc') return f.includes('fgc');
  if (w === 'stocks') return f.includes('stocks');
  return true;
}
function presetsFor(GAMES, gameId, isLobbyGame) { return PRESETS.filter((p) => offeredOn(p, GAMES, gameId, isLobbyGame)); }
function findPreset(id) { return PRESETS.find((p) => p.id === id) || null; }

// What the game plays when nothing is picked. For a series that is whatever the best-of engine
// already holds (nothing is forced on a producer who never opened the picker); an FGC game with
// no wording set reads as first-to, the way fighting games say it.
function defaultPresetId(GAMES, gameId, isLobbyGame, bestOf, seriesLabel, br) {
  const g = gameInfo(GAMES, gameId); const f = g.features || [];
  if (typeof isLobbyGame === 'function' ? isLobbyGame(gameId) : f.includes('lobby')) {
    // the preset that matches what the race board holds now (mode, table and race count); a pasted
    // track list reads as the track-list format; anything else is the board's own table
    br = br || {};
    const n = (br.format && br.format.matches) || 0;
    const hit = PRESETS.find((p) => p.kind === 'points' && Array.isArray(p.for) && p.for.includes(gameId) && p.races
      && p.races === n && (!p.brMode || p.brMode === br.mode) && (!p.scoring || p.scoring === br.scoringPreset));
    if (hit) return hit.id;
    if (gameId === 'mario-kart' && Array.isArray(br.tracks) && br.tracks.length) return 'mk-tracks';
    return 'lobby-custom';
  }
  const bo = Number(bestOf) || 5;
  const ft = seriesLabel === 'ft' || (!seriesLabel && f.includes('fgc'));
  return ft ? 'ft' + Math.ceil(bo / 2) : 'bo' + bo;
}
// A series length typed into a number box (first to 6, best of 11) is not a preset row; it reads as
// itself rather than as the nearest preset.
function seriesPreset(id) {
  const hit = findPreset(id); if (hit) return hit;
  const m = /^(ft|bo)(\d+)$/.exec(id || ''); if (!m) return null;
  const n = Number(m[2]);
  return m[1] === 'ft' ? { id, kind: 'series', for: 'all', name: 'First to ' + n, bestOf: 2 * n - 1, label: 'ft', custom: true }
    : { id, kind: 'series', for: 'all', name: 'Best of ' + n, bestOf: n, label: 'bo', custom: true };
}

// The preset in force: the picked one if this game offers it, else the game's default. A series
// always reads from the series engine, so a length changed with the quick buttons or the number
// box shows as what it is (the pick only says "this match is a series").
function currentPreset(state, GAMES, isLobbyGame) {
  const gid = state.activeGame;
  const picked = findPreset(pickedId(state));
  const seriesNow = () => seriesPreset(defaultPresetId(GAMES, gid, () => false, state.bestOf, state.seriesLabel || (picked && picked.label), state.br));
  if (picked && offeredOn(picked, GAMES, gid, isLobbyGame)) return picked.kind === 'series' ? seriesNow() : picked;
  const id = defaultPresetId(GAMES, gid, isLobbyGame, state.bestOf, state.seriesLabel, state.br);
  return findPreset(id) || seriesPreset(id);
}

// Push a preset into its engine. runWs(type, data) calls an existing WS handler.
function applyPreset(p, state, runWs) {
  if (!p) return;
  // Only a stock format drives the series score from the stock count (see stock-battle.js).
  if (p.kind !== 'stocks') runWs('set_stock_battle', state.stockBattle && state.stockBattle.visible ? { visible: false, drivesSeries: false } : { drivesSeries: false });
  if (p.kind === 'series') {
    runWs('set_best_of', { value: p.bestOf });
    runWs('set_series_label', { label: p.label });
  } else if (p.kind === 'points') {
    // the points board follows the game on air (any game can run a points format)
    if (state.activeGame) runWs('set_br_mode', { game: state.activeGame });
    if (p.brMode) runWs('set_br_mode', { mode: p.brMode });
    const d = {};
    if (p.scoring) d.scoringPreset = p.scoring;
    // races 0 = keep what the board has (a pasted track list sets it)
    if (p.races) d.format = { matches: p.races };
    if (Object.keys(d).length) runWs('set_br', d);
  } else if (p.kind === 'stocks') {
    runWs('set_stock_battle', { total: p.total, size: p.size, maxEach: p.maxEach, minEach: p.minEach, perGame: p.perGame, drivesSeries: true });
    if (p.even) {
      const each = Math.floor(p.total / p.size);
      ['blue', 'orange'].forEach((side) => runWs('set_stock_battle', { side, players: Array.from({ length: p.size }, () => ({ alloc: each })) }));
    }
  }
}

// One line that says what is being played, for the panel and any overlay that wants it.
//   { kind, preset, name, line }  e.g. line 'First to 3 · Game 4' | 'Race 3 of 12' | 'Stocks taken 4–6 of 10'
function describe(state, GAMES, isLobbyGame) {
  const p = currentPreset(state, GAMES, isLobbyGame);
  if (!p) return { kind: 'series', preset: '', name: '', line: '' };
  let line = p.name;
  if (p.kind === 'series') {
    const s = state.series || {};
    line = p.name + ' · ' + (s.blue || 0) + '–' + (s.orange || 0);
  } else if (p.kind === 'points') {
    const br = state.br || {};
    const n = (br.format && br.format.matches) || 0;
    const played = new Set((br.results || []).map((r) => r.match)).size;
    line = 'Race ' + Math.min(n || played + 1, played + 1) + (n ? ' of ' + n : '');
  } else if (p.kind === 'stocks') {
    const sb = state.stockBattle || {};
    const sum = (k, f) => (((sb[k] || {}).players) || []).reduce((t, x) => t + (Number(x[f]) || 0), 0);
    const taken = (k) => Math.max(0, sum(k, 'alloc') - sum(k, 'left'));
    line = 'Stocks taken ' + taken('orange') + '–' + taken('blue') + ' · first to ' + (sb.total || p.total);
  }
  const out = { kind: p.kind, preset: p.id, name: p.name, line, custom: !!p.custom };
  if (p.kind === 'series') { out.bestOf = Number(state.bestOf) || 1; out.label = p.label; }
  if (p.kind === 'points') out.races = ((state.br || {}).format || {}).matches || 0;
  return out;
}

module.exports = { pickedId, KINDS, PRESETS, presetsFor, findPreset, defaultPresetId, currentPreset, applyPreset, describe, offeredOn };
