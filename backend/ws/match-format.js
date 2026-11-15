'use strict';
// Match format picker (backend/match-format.js has the presets and the rules).
//   set_match_format { preset: '<id>' }   pick a preset for the active game and set its engine up
//   set_match_format { preset: '' }       back to the game's default (nothing is changed in the engines)
const MF = require('../match-format');
let state, GAMES, isLobbyGame, runWs, saveAppState, broadcastFullState;

const handlers = {
  set_match_format(msg) {
    const d = msg.data || {};
    if (!state.matchFormat || typeof state.matchFormat !== 'object') state.matchFormat = { byGame: {} };
    if (!state.matchFormat.byGame || typeof state.matchFormat.byGame !== 'object') state.matchFormat.byGame = {};
    const gid = state.activeGame;
    const id = String(d.preset || '');
    if (!id) { delete state.matchFormat.byGame[gid]; saveAppState(); broadcastFullState(); return; }
    const p = MF.findPreset(id);
    if (!p || !MF.offeredOn(p, GAMES, gid, isLobbyGame)) return;
    state.matchFormat.byGame[gid] = p.id;
    MF.applyPreset(p, state, runWs);
    saveAppState();
    broadcastFullState();
  },
};

module.exports = function createMatchFormatHandlers(c) {
  ({ state, GAMES, isLobbyGame, runWs, saveAppState, broadcastFullState } = c);
  return handlers;
};
