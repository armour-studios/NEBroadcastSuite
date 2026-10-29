'use strict';
// Per-game rosters. One saved team (say Nameless Esports) can field a different roster in each
// game: its Rocket League three and its Valorant five live in the same team. A player's `game` is
// the game id they play for this team; a player without one plays every game (every roster saved
// before per-game rosters existed). A team with no game-tagged player behaves exactly as before.

const isObj = (p) => !!p && typeof p === 'object';
const norm = (s) => String(s || '').trim().toLowerCase();

// Does this roster keep separate per-game rosters at all?
function usesGameRosters(players) {
  return Array.isArray(players) && players.some((p) => isObj(p) && p.game);
}

// The players a team fields in `game`: that game's roster plus the every-game players. A roster
// without game tags (or no game given) comes back whole.
function rosterForGame(players, game) {
  const list = Array.isArray(players) ? players : [];
  if (!game || !usesGameRosters(list)) return list.slice();
  return list.filter((p) => !isObj(p) || !p.game || p.game === game);
}

// Does the team play `game` (for the team pickers)? Yes when it keeps no per-game rosters, or has
// players for that game or for every game.
function teamPlaysGame(team, game) {
  const list = team && Array.isArray(team.players) ? team.players : [];
  return !game || !usesGameRosters(list) || list.some((p) => !isObj(p) || !p.game || p.game === game);
}

// Write one game's roster (what the match side, an import or a sync now has) back into the team's
// full roster: the OTHER games' players stay untouched, the incoming list replaces this game's and
// the every-game players. An incoming player already in the library keeps its own game (an
// every-game player stays every-game); a player new to a team that keeps per-game rosters is filed
// under this game. A team without per-game rosters simply takes the incoming list, as before.
// opts.keepEveryGame (imports, site syncs): the source only knows this game's players, so the
// team's every-game players it doesn't list (a coach) stay instead of being dropped.
function mergeGameRoster(libPlayers, incoming, game, opts) {
  const lib = Array.isArray(libPlayers) ? libPlayers : [];
  const next = Array.isArray(incoming) ? incoming : [];
  if (!game || !usesGameRosters(lib)) return next.slice();
  const others = lib.filter((p) => isObj(p) && p.game && p.game !== game);
  const mine = lib.filter((p) => !isObj(p) || !p.game || p.game === game);
  const out = next.map((p) => {
    if (!isObj(p)) return p;
    if (Object.prototype.hasOwnProperty.call(p, 'game') && p.game) return p;
    const old = mine.find((o) => isObj(o) && ((p.id && o.id === p.id) || (norm(p.name) && norm(o.name) === norm(p.name))));
    if (old) { const c = { ...p }; if (old.game) c.game = old.game; else delete c.game; return c; }
    return { ...p, game };
  });
  if (opts && opts.keepEveryGame) {
    const listed = (o) => out.some((p) => isObj(p) && ((o.id && p.id === o.id) || (norm(o.name) && norm(p.name) === norm(o.name))));
    mine.filter((o) => isObj(o) && !o.game && !listed(o)).forEach((o) => out.push(o));
  }
  return others.concat(out);
}

module.exports = { usesGameRosters, rosterForGame, teamPlaysGame, mergeGameRoster };
