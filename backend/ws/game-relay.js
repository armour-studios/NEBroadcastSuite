'use strict';
// Overwolf relay settings (backend/game-relay.js): the opt-in LAN listener for a relay on another PC.
let state, saveAppState, broadcastFullState, gameRelay;

const handlers = {
  // { enabled?: bool, port?: number, newCode?: true }
  set_game_relay(msg, ws) {
    const d = msg.data || {};
    const g = state.gameRelay;
    if (typeof d.enabled === 'boolean') g.enabled = d.enabled;
    if (d.port != null) {
      const p = Math.round(Number(d.port));
      if (p >= 1024 && p <= 65535) g.port = p;
    }
    // A new code disconnects every relay paired with the old one, which is the point of asking.
    if (d.newCode === true) g.code = gameRelay.newCode();
    gameRelay.apply();
    saveAppState();
    broadcastFullState();
  },
};

module.exports = function createGameRelayHandlers(c) {
  ({ state, saveAppState, broadcastFullState, gameRelay } = c);
  return handlers;
};
