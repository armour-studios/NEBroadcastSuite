'use strict';
// Valorant without the relay: the producer scores rounds from the panel and the Valorant HUD
// (overlay/valorant.html) draws its scorebar from this instead of showing "not detected".
// The round score is DERIVED from `history` (one entry per round, the side that won it), so undo,
// the round number and the HUD's round-win panel all stay consistent with one list.
//   history       ['blue' | 'orange', ...]   blue = the Match panel's blue team (the HUD's ORDER)
//   blueAtkFirst  true = blue attacks rounds 1-12 (the HUD swaps sides at 13 and in overtime)
//   spike         '' | 'planted' | 'defused' | 'detonated'   drives the HUD's spike timer and flashes
//   map           free text shown on the HUD ('' = none)

const MAX_ROUNDS = 60;
const SPIKE = ['', 'planted', 'defused', 'detonated'];

function defaults() {
  return { map: '', blueAtkFirst: true, history: [], spike: '' };
}

function sanitize(v) {
  const d = defaults();
  if (!v || typeof v !== 'object') return d;
  return {
    map: typeof v.map === 'string' ? v.map.trim().slice(0, 40) : d.map,
    blueAtkFirst: v.blueAtkFirst !== false,
    history: Array.isArray(v.history) ? v.history.filter((s) => s === 'blue' || s === 'orange').slice(0, MAX_ROUNDS) : [],
    spike: SPIKE.includes(v.spike) ? v.spike : '',
  };
}

function score(m) {
  const h = (m && m.history) || [];
  return { blue: h.filter((s) => s === 'blue').length, orange: h.filter((s) => s === 'orange').length };
}

// One panel action -> the new state. Unknown ops leave it unchanged.
function apply(cur, data) {
  const m = sanitize(cur);
  const d = data || {};
  switch (d.op) {
    case 'round':      // a side won the round: record it, and the spike is done with
      if ((d.side === 'blue' || d.side === 'orange') && m.history.length < MAX_ROUNDS) { m.history.push(d.side); m.spike = ''; }
      break;
    case 'undo':
      m.history.pop(); m.spike = '';
      break;
    case 'set': {      // type a score in: rebuild the history in round order (who won which is unknown)
      const b = Math.max(0, Math.min(MAX_ROUNDS, Math.floor(Number(d.blue) || 0)));
      const o = Math.max(0, Math.min(MAX_ROUNDS - b, Math.floor(Number(d.orange) || 0)));
      const h = [];
      for (let i = 0; i < Math.max(b, o); i++) { if (i < b) h.push('blue'); if (i < o) h.push('orange'); }
      m.history = h; m.spike = '';
      break;
    }
    case 'map':
      m.map = typeof d.map === 'string' ? d.map.trim().slice(0, 40) : m.map;
      break;
    case 'side':
      m.blueAtkFirst = d.blueAtkFirst !== false;
      break;
    case 'spike':
      if (SPIKE.includes(d.state)) m.spike = d.state;
      break;
    case 'reset':      // new map: scores and spike cleared, map name and starting side kept
      m.history = []; m.spike = '';
      break;
    default: break;
  }
  return m;
}

module.exports = { defaults, sanitize, score, apply, MAX_ROUNDS };
