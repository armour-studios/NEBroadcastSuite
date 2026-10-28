'use strict';
// start.gg reported games -> the map pick board (state.veto.maps).
// When a TO reports a set game by game, start.gg keeps the map ("stage") and the score of each one.
// start.gg has no map art (Stage is only id + name), so names are matched to the game's map pool
// for the image. Picks, deciders and starting sides already on the board are kept; start.gg does
// not record who picked a map.

const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');

// set: { slots:[{entrant:{id}}], games:[{orderNum, stage:{name}, winnerId, entrant1Score, entrant2Score}] }
// blueEntrantId: the entrant on the blue (left) side, else slot 0 is blue.
// Returns [{ name, score:{a,b}, winner:'a'|'b'|'' }] in play order, games with no map skipped.
function gamesFromSet(set, blueEntrantId) {
  const slots = (set && set.slots) || [];
  const e1 = String((slots[0] && slots[0].entrant && slots[0].entrant.id) || '');
  const e2 = String((slots[1] && slots[1].entrant && slots[1].entrant.id) || '');
  // entrant1Score is the set's first slot. Blue is that slot unless the loaded teams say otherwise.
  const blueIsE1 = !(blueEntrantId && String(blueEntrantId) === e2);
  const blueId = blueIsE1 ? e1 : e2;
  return ((set && set.games) || [])
    .filter((g) => g && g.stage && g.stage.name)
    .sort((x, y) => (Number(x.orderNum) || 0) - (Number(y.orderNum) || 0))
    .map((g) => {
      const s1 = Math.max(0, Number(g.entrant1Score) || 0), s2 = Math.max(0, Number(g.entrant2Score) || 0);
      const a = blueIsE1 ? s1 : s2, b = blueIsE1 ? s2 : s1;
      let winner = '';
      if (g.winnerId != null && String(g.winnerId)) winner = String(g.winnerId) === blueId ? 'a' : 'b';
      else if (a !== b) winner = a > b ? 'a' : 'b';
      return { name: String(g.stage.name).slice(0, 40), score: { a, b }, winner };
    });
}

// Fold the games into the board. Each game lands on the board map with the same name (keeping its
// pick / decider / side); a map the board does not have yet is added as a played pick with the
// pool's art. A hand-made board is put in play order: the played maps first, as start.gg reports
// them, then the maps still to come. A guided veto board (`guided`) keeps its maps and order (its
// pool is fixed) and only takes results. Returns { maps, matched, added, missing:[names] }.
function mergeIntoBoard(maps, games, pool, guided) {
  const copy = (m) => ({ ...m, score: { a: Number(m.score && m.score.a) || 0, b: Number(m.score && m.score.b) || 0 } });
  const rest = (maps || []).map(copy);
  const take = (name) => {
    const i = rest.findIndex((m) => m.action !== 'ban' && norm(m.name) === norm(name));
    return i < 0 ? null : (guided ? rest[i] : rest.splice(i, 1)[0]);
  };
  const played = [];
  let matched = 0, added = 0;
  const missing = [];
  games.forEach((g) => {
    const hit = take(g.name);
    if (hit) { hit.score = g.score; hit.winner = g.winner; if (!hit.action && !guided) hit.action = 'pick'; matched++; if (!guided) played.push(hit); return; }
    if (guided) { missing.push(g.name); return; }
    const p = (pool || []).find((m) => norm(m.name) === norm(g.name));
    played.push({ name: p ? p.name : g.name, mode: (p && p.type) || '', image: (p && p.image) || '',
      action: 'pick', by: '', winner: g.winner, score: g.score, atk: '' });
    added++;
  });
  return { maps: guided ? rest : played.concat(rest), matched, added, missing };
}

module.exports = { gamesFromSet, mergeIntoBoard };
