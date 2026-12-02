// node test/valorant-series-swap.test.js
// Valorant frame, Series card (left, under the minimap), reported from a college LAN on 0.9.5: after
// Swap Sides the card showed the other team as the map's picker, the one starting on attack, and the
// winner of maps already played. The card names teams by slot ('a' = left, 'b' = right), so the swap
// has to move every per-map slot with the team. Drives the real swapMapSides on a board built the way
// the guided veto builds it, then reads the card the way overlay/valorant-frame.html does.
'use strict';
const assert = require('assert');
const { swapMapSides } = require('../backend/swap-map-sides');

// What the Series card shows per row: the team named in the sub line, and the winner's name.
function card(state) {
  const T = state.teams;
  const name = (s) => (s === 'a' ? T.blue.name : s === 'b' ? T.orange.name : '');
  const played = state.veto.maps.filter((m) => m.action === 'pick' || m.action === 'decider');
  const nowIdx = played.findIndex((m) => !(m.winner === 'a' || m.winner === 'b' || m.winner === 'draw'));
  return played.map((m, i) => ({
    map: m.name,
    sub: i === nowIdx && m.atk ? name(m.atk) + ' starts attack' : m.action === 'decider' ? 'Decider' : name(m.by) + ' pick',
    winner: name(m.winner),
    winnerScore: m.winner ? m.score[m.winner] : null,
  }));
}

function boardState() {
  return {
    teams: { blue: { name: 'St Ambrose' }, orange: { name: 'Coe College' } },
    series: { blue: 1, orange: 0 },
    veto: {
      ops: [{ mapId: 'ascent', action: 'pick', by: 'a' }, { mapId: 'bind', action: 'pick', by: 'b' }],
      maps: [
        { _id: 'ascent', name: 'Ascent', action: 'pick', by: 'a', winner: 'a', score: { a: 13, b: 9 }, atk: 'b' },
        { _id: 'bind', name: 'Bind', action: 'pick', by: 'b', winner: '', score: { a: 0, b: 0 }, atk: 'b' },
        { _id: 'summit', name: 'Summit', action: 'decider', by: '', winner: '', score: { a: 0, b: 0 }, atk: '' },
      ],
    },
  };
}

const before = boardState();
const expected = card(before);
assert.deepStrictEqual(expected, [
  { map: 'Ascent', sub: 'St Ambrose pick', winner: 'St Ambrose', winnerScore: 13 },
  { map: 'Bind', sub: 'Coe College starts attack', winner: '', winnerScore: null },
  { map: 'Summit', sub: 'Decider', winner: '', winnerScore: null },
]);

// Swap Sides: teams and series score change slots (startgg-bracket swapTeamSides), then the maps.
const s = boardState();
[s.teams.blue, s.teams.orange] = [s.teams.orange, s.teams.blue];
[s.series.blue, s.series.orange] = [s.series.orange, s.series.blue];
swapMapSides(s);
assert.deepStrictEqual(card(s), expected, 'after Swap the Series card names the same teams as before');
assert.deepStrictEqual(s.veto.ops.map((o) => o.by), ['b', 'a'], 'the veto history moves too, so the next rebuild agrees');

// Swapping back restores the board exactly.
[s.teams.blue, s.teams.orange] = [s.teams.orange, s.teams.blue];
swapMapSides(s);
assert.deepStrictEqual(s.veto.maps, boardState().veto.maps, 'two swaps are no swap');

console.log('valorant-series-swap: ok');
