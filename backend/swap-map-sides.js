'use strict';
// Swap sides: the map-level results that name a team by side ('a' = the blue / left team, 'b' = the
// orange / right one) go with their team, like the names, logos and series score already do.
// Without this, swapping sides mid-series credited every map played so far to the OTHER team
// (reported from an Overwatch show): the winner, the map score, who picked it, who starts on attack,
// and each map's hero bans.
const flip = (v) => (v === 'a' ? 'b' : v === 'b' ? 'a' : v);
function swapAB(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return o;
  const c = { ...o };
  const hasA = Object.prototype.hasOwnProperty.call(o, 'a'), hasB = Object.prototype.hasOwnProperty.call(o, 'b');
  delete c.a; delete c.b;
  if (hasB) c.a = o.b;
  if (hasA) c.b = o.a;
  return c;
}

function swapMapSides(state) {
  if (!state) return;
  // the map pick / veto board every map game shares
  if (state.veto && Array.isArray(state.veto.maps)) {
    state.veto.maps = state.veto.maps.map((m) => {
      if (!m || typeof m !== 'object') return m;
      const c = { ...m };
      if ('winner' in c) c.winner = flip(c.winner);   // 'draw' stays
      if ('by' in c) c.by = flip(c.by);
      if ('atk' in c) c.atk = flip(c.atk);
      if (c.score && typeof c.score === 'object') c.score = swapAB(c.score);
      return c;
    });
  }
  // Overwatch and Marvel Rivals keep their own per-map winners and hero bans
  ['owMatch', 'mrMatch'].forEach((k) => {
    const g = state[k];
    if (!g || typeof g !== 'object') return;
    if (Array.isArray(g.mapWinners)) g.mapWinners = g.mapWinners.map(flip);
    if (Array.isArray(g.bansByMap)) g.bansByMap = g.bansByMap.map(swapAB);
    if (g.attackSide === 'a' || g.attackSide === 'b') g.attackSide = flip(g.attackSide);
  });
}

module.exports = { swapMapSides };
