/* bracket-elim.js — the shape of a single / double elimination bracket for ANY number of teams.
 *
 * The bracket maker used to round the size up to a power of two and leave the extra slots blank, so a
 * 6-team double elim showed an 8-team bracket and the producer had to know which games never happen.
 * This builds the full power-of-two bracket with standard seeding (1v8, 4v5, 2v7, 3v6 ...), gives the
 * top seeds byes, and collapses every match a bye leaves with only one team: its team goes straight
 * on. What is left is the real bracket (6 teams: two Winners round 1 matches, seeds 1 and 2 waiting
 * in the semis; the round 1 losers meet the semi losers in the first losers round).
 *
 * Every set carries where it goes: id, to (the winner's slot), lto (the loser's slot, winners side of a
 * double elim), seed on a slot a seed fills directly, and prereq (feeder set ids, for the overlay's
 * tree layout). Used by bracket-builder.js (window.BracketElim) and the unit tests (module.exports).
 */
(function (root) {
  'use strict';

  function seedOrder(p2) {
    let arr = [1, 2];
    while (arr.length < p2) {
      const n = arr.length * 2 + 1, next = [];
      arr.forEach((s) => { next.push(s, n - s); });
      arr = next;
    }
    return arr;
  }

  // structure(size, 'single' | 'double') -> { winners: [[set]], losers: [[set]], finals: [[set]], meta }
  // where every round is an array of sets { id, a:{seed?}, b:{seed?}, to, lto, prereq, origRound }.
  function structure(size, type) {
    const n = Math.max(2, Math.floor(Number(size) || 2));
    const dbl = type === 'double';
    const p2 = 1 << Math.ceil(Math.log2(n));
    const R = Math.log2(p2);                       // winners rounds in the full bracket
    const S = seedOrder(p2);
    const EMPTY = { empty: true };
    const seedSrc = (k) => (k <= n ? { seed: k } : EMPTY);
    const matches = [];                            // every match of the full bracket, in play order
    const byKey = {};
    const add = (sec, r, i, a, b) => { const m = { sec, r, i, a, b, key: sec + r + '-' + i }; matches.push(m); byKey[m.key] = m; return m; };
    const W = (sec, r, i) => ({ win: sec + r + '-' + i });
    const L = (sec, r, i) => ({ lose: sec + r + '-' + i });

    // winners bracket
    for (let r = 0; r < R; r++) {
      const cnt = p2 >> (r + 1);
      for (let i = 0; i < cnt; i++) {
        if (r === 0) add('w', 0, i, seedSrc(S[2 * i]), seedSrc(S[2 * i + 1]));
        else add('w', r, i, W('w', r - 1, 2 * i), W('w', r - 1, 2 * i + 1));
      }
    }
    // losers bracket: round 0 pairs the Winners round 1 losers; odd rounds take a Winners round's
    // losers (slot b) against the losers-side advancer (slot a); even rounds halve. Same mapping as
    // the builder's Advance has always used for a power-of-two bracket.
    let lRounds = 0;
    if (dbl && p2 >= 4) {
      lRounds = 2 * (R - 1);
      for (let j = 0; j < lRounds; j++) {
        if (j === 0) {
          for (let i = 0; i < p2 / 4; i++) add('l', 0, i, L('w', 0, 2 * i), L('w', 0, 2 * i + 1));
        } else if (j % 2 === 1) {
          const k = (j + 1) / 2, cnt = p2 >> (k + 1);
          for (let i = 0; i < cnt; i++) add('l', j, i, W('l', j - 1, i), L('w', k, i));
        } else {
          const cnt = p2 >> (j / 2 + 2);
          for (let i = 0; i < cnt; i++) add('l', j, i, W('l', j - 1, 2 * i), W('l', j - 1, 2 * i + 1));
        }
      }
      add('f', 0, 0, W('w', R - 1, 0), W('l', lRounds - 1, 0));
    } else if (dbl) {
      add('f', 0, 0, W('w', R - 1, 0), EMPTY);     // 2 teams: no losers bracket worth drawing
    }

    // Resolve byes in play order: a match with one team passes that team on; with none, nothing.
    const out = {};                                 // key -> { win: source, lose: source }
    const resolve = (src) => {
      if (!src || src.empty) return EMPTY;
      if (src.seed) return src;
      const k = src.win || src.lose, o = out[k];
      return o ? (src.win ? o.win : o.lose) : EMPTY;
    };
    matches.forEach((m) => {
      m.ra = resolve(m.a); m.rb = resolve(m.b);
      const ea = !!m.ra.empty, eb = !!m.rb.empty;
      if (!ea && !eb) { m.live = true; out[m.key] = { win: { win: m.key }, lose: { lose: m.key } }; }
      else out[m.key] = { win: ea ? m.rb : m.ra, lose: EMPTY };
    });

    // Live matches, by section and round (rounds a bye emptied are dropped)
    const build = (sec) => {
      const rounds = [];
      const rs = [...new Set(matches.filter((m) => m.sec === sec && m.live).map((m) => m.r))].sort((x, y) => x - y);
      rs.forEach((r, ri) => {
        rounds.push(matches.filter((m) => m.sec === sec && m.r === r && m.live).map((m, si) => {
          m.pos = { sec, r: ri, s: si };
          return m;
        }));
      });
      return rounds;
    };
    const SEC = { w: 'winners', l: 'losers', f: 'finals' };
    const wr = build('w'), lr = build('l'), fr = build('f');
    // where each live match's winner / loser lands: the live slot whose resolved source names it
    const slotOf = (want) => {
      for (const m of matches) {
        if (!m.live) continue;
        if (m.ra.win === want.win && m.ra.lose === want.lose && (want.win || want.lose)) return { sec: SEC[m.sec], r: m.pos.r, s: m.pos.s, slot: 'a' };
        if (m.rb.win === want.win && m.rb.lose === want.lose && (want.win || want.lose)) return { sec: SEC[m.sec], r: m.pos.r, s: m.pos.s, slot: 'b' };
      }
      return null;
    };
    const id = (m) => SEC[m.sec][0] + m.pos.r + '-' + m.pos.s;
    const toSet = (m) => {
      const side = (src) => (src.seed ? { seed: src.seed } : {});
      const feeders = [m.ra, m.rb].filter((s) => s.win && byKey[s.win].sec === m.sec).map((s) => id(byKey[s.win]));
      return {
        id: id(m), origRound: m.r,
        a: side(m.ra), b: side(m.rb),
        to: slotOf({ win: m.key }),
        lto: m.sec === 'w' && dbl ? slotOf({ lose: m.key }) : null,
        prereq: feeders,
      };
    };
    return {
      winners: wr.map((r) => r.map(toSet)),
      losers: lr.map((r) => r.map(toSet)),
      finals: fr.map((r) => r.map(toSet)),
      meta: { size: n, full: p2, winnersRounds: R, losersRounds: lRounds },
    };
  }

  const api = { structure, seedOrder };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BracketElim = api;
})(typeof window !== 'undefined' ? window : this);
