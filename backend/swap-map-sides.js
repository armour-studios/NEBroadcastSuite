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

// A veto / pick-ban in progress: who acted (ops), the turn order (sequence), who went first and whose
// turn it is. The board is REBUILT from ops on every click, so flipping only the board's labels was
// undone by the next ban and the next turn went to the wrong team.
function swapTurns(x) {
  if (!x || typeof x !== 'object') return;
  if (Array.isArray(x.ops)) x.ops = x.ops.map((o) => (o && typeof o === 'object' ? { ...o, by: flip(o.by) } : o));
  if (Array.isArray(x.sequence)) x.sequence = x.sequence.map((st) => (st && typeof st === 'object' ? { ...st, by: flip(st.by) } : st));
  if (x.teamStart === 'a' || x.teamStart === 'b') x.teamStart = flip(x.teamStart);
  if (x.turn && typeof x.turn === 'object') x.turn = { ...x.turn, ...('team' in x.turn ? { team: flip(x.turn.team) } : {}), ...('by' in x.turn ? { by: flip(x.turn.by) } : {}) };
}
const flipSide = (v) => (v === 'blue' ? 'orange' : v === 'orange' ? 'blue' : v);

function swapMapSides(state) {
  if (!state) return;
  swapTurns(state.veto);
  swapTurns(state.draft);
  // the Series card's own per-map scores
  if (state.match && Array.isArray(state.match.maps)) {
    state.match.maps = state.match.maps.map((m) => (m && typeof m === 'object' ? { ...m, scoreA: m.scoreB, scoreB: m.scoreA } : m));
  }
  // a Line-up card / Winner graphic names its team by side: it keeps showing the SAME team
  if (state.intro && (state.intro.side === 'blue' || state.intro.side === 'orange')) state.intro.side = flipSide(state.intro.side);
  if (state.winner && (state.winner.side === 'blue' || state.winner.side === 'orange')) state.winner.side = flipSide(state.winner.side);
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
