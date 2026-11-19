'use strict';
// GitHub #1 (filed from 0.4.1): pasting
//   https://www.start.gg/tournament/300-levit8-esports-monthly/event/levit8-3v3-monthly
// answered "Maximum call stack size exceeded", and the log showed the same URL loaded twice within
// 2 seconds. This drives that exact link through the REAL parser, resolver, entrant import and
// phased bracket import (backend/platforms/startgg-bracket.js + startgg.js), with only the start.gg
// GraphQL client mocked, and checks that:
//  - the link resolves to the event and loads teams + bracket with nothing recursing, even when the
//    set data carries a prerequisite cycle (a set fed by a set it feeds);
//  - the loaded state serializes (no cycles, no runaway depth);
//  - two loads of the same link 2 seconds apart (the reported double load) run ONE import.
// No network.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const URL_1 = 'https://www.start.gg/tournament/300-levit8-esports-monthly/event/levit8-3v3-monthly';
const EVENT_SLUG = 'tournament/300-levit8-esports-monthly/event/levit8-3v3-monthly';

const team = (id, name) => ({ id, name, initialSeedNum: id - 100, participants: [{ id: id * 10, gamerTag: name + ' P1', player: { id: id * 10, user: null } }], team: null });
const ENTRANTS = [team(101, 'Levit8 Blue'), team(102, 'Levit8 Red'), team(103, 'Aerial Cats'), team(104, 'Boost Bandits')];
const slot = (e, score, prereq) => ({ prereqType: prereq ? 'set' : 'seed', prereqId: prereq || null, prereqPlacement: 1, seed: null,
  entrant: e ? { id: e.id, name: e.name } : null, standing: score == null ? null : { stats: { score: { value: score } } } });
const pg = { id: 11, displayIdentifier: '1', bracketType: 'SINGLE_ELIMINATION', phase: { id: 1, name: 'Bracket' } };
const SETS = [
  { id: 1001, identifier: 'A', fullRoundText: 'Semi-Final', round: 1, state: 3, winnerId: 101, phaseGroup: pg, slots: [slot(ENTRANTS[0], 3), slot(ENTRANTS[3], 1)] },
  { id: 1002, identifier: 'B', fullRoundText: 'Semi-Final', round: 1, state: 2, winnerId: null, phaseGroup: pg, slots: [slot(ENTRANTS[1], 1), slot(ENTRANTS[2], 1)] },
  // Malformed on purpose: the final lists itself and a later set as feeders, a cycle no real bracket has.
  { id: 1003, identifier: 'C', fullRoundText: 'Final', round: 2, state: 1, winnerId: null, phaseGroup: pg, slots: [slot(null, null, 1001), slot(null, null, 1003)] },
  { id: 1004, identifier: 'D', fullRoundText: 'Final', round: 2, state: 1, winnerId: null, phaseGroup: pg, slots: [slot(null, null, 1003), slot(null, null, 1002)] },
];

function mockClient(log) {
  return {
    async request(query, vars) {
      const op = (/query\s+(\w+)/.exec(query) || [])[1] || '?';
      log.push(op + ' ' + (vars && vars.slug));
      if (vars && vars.slug && vars.slug !== EVENT_SLUG && op !== 'TournamentEvents') throw new Error('unexpected slug ' + vars.slug);
      if (op === 'EventEntrants') return { event: { entrants: { pageInfo: { totalPages: 1 }, nodes: ENTRANTS } } };
      if (op === 'BracketPhases') return { event: { id: 9, name: 'Levit8 3v3 Monthly', tournament: { name: '300 Levit8 Esports Monthly' },
        phases: [{ id: 1, name: 'Bracket', state: 'ACTIVE', phaseGroups: { pageInfo: { totalPages: 1 }, nodes: [{ id: 11 }] } }] } };
      if (op === 'BracketPhaseSets') return { event: { sets: { pageInfo: { totalPages: 1 }, nodes: SETS } } };
      if (/videogame/.test(query)) return { event: { videogame: { name: 'Rocket League' } } };
      return { event: null };
    }
  };
}

function freshState() {
  return {
    activeGame: 'rl', eventName: '', eventNameSlug: '',
    teams: { blue: { name: '' }, orange: { name: '' } },
    activeEvent: {}, ticker: { source: 'manual', feed: [] }, upcoming: { source: 'manual', matches: [] },
    standings: { source: 'startgg', rows: [] }, teamVault: { enabled: false },
    startgg: { eventTeams: [], logoMap: {}, queue: [], matchFeed: [], streams: [], pendingEvents: [], tournamentSlug: '', eventSlug: '', autoFollowChosen: true },
    bracket: { phases: [], activePhaseId: '', activePoolId: '', winners: [], losers: [], finals: [], standings: [], matches: [], pools: [], view: 'both', title: '' },
  };
}

function build(log) {
  const state = freshState();
  const saved = [];
  const noop = () => {};
  const base = {
    state, startggApiToken: 'token', get savedTeams() { return saved; }, STARTGG_PAGE_DELAY_MS: 0,
    createStartGgClient: () => mockClient(log),
    syncAllLinkedChallongeTournaments: async () => {}, fetchStreamQueue: async () => ({ count: 0 }),
    teamDb: { applyEntrant: () => ({ rec: null }), resolve: () => ({ rec: null }), norm: (s) => String(s || '').toLowerCase() },
  };
  const ctx = new Proxy(base, { get: (t, k) => (k in t ? t[k] : noop) });
  const bk = require(path.join(ROOT, 'backend/platforms/startgg-bracket'))(ctx);
  Object.assign(base, bk);
  const sgg = require(path.join(ROOT, 'backend/platforms/startgg'))(ctx);
  Object.assign(base, sgg);
  return { state, bk, sgg };
}

// start.gg pacing waits (850 ms between phases) are real timers in the module; run them at once.
async function fastTimers(fn) {
  const real = global.setTimeout;
  global.setTimeout = (f, ms, ...a) => real(f, ms >= 500 ? 0 : ms, ...a);
  try { return await fn(); } finally { global.setTimeout = real; }
}

test('the reported link parses to its tournament and event', () => {
  const { bk } = build([]);
  assert.deepStrictEqual(bk.parseStartggInput(URL_1), { tournamentSlug: '300-levit8-esports-monthly', eventSlug: EVENT_SLUG });
  assert.strictEqual(bk.parseEventSlug(URL_1), EVENT_SLUG);
  // pasted with a stray space or wrapped line, as Discord / web copies arrive
  assert.strictEqual(bk.parseStartggInput(' https://www.start.gg/tournament/300-levit8-esports-monthly/event/ levit8-3v3-monthly \n').eventSlug, EVENT_SLUG);
});

test('loading the reported link imports teams and bracket without recursing, and the state serializes', () => fastTimers(async () => {
  const log = [];
  const { state, sgg } = build(log);
  const r = await sgg.resolveStartggUrl(URL_1);
  assert.strictEqual(r.activated, true);
  assert.strictEqual(r.eventSlug, EVENT_SLUG);
  assert.strictEqual(r.teams, 4);
  assert.strictEqual(state.startgg.eventSlug, EVENT_SLUG);
  assert.deepStrictEqual(state.startgg.eventTeams.map((t) => t.name).sort(), ['Aerial Cats', 'Boost Bandits', 'Levit8 Blue', 'Levit8 Red']);
  assert.strictEqual(state.bracket.phases.length, 1);
  const rounds = state.bracket.winners.concat(state.bracket.finals);
  assert.strictEqual(rounds.reduce((n, rd) => n + rd.sets.length, 0), 4, 'all four sets placed, the cyclic final included');
  // what saveAppState / broadcastFullState do with it: pretty and compact, and back again
  const pretty = JSON.stringify(state, null, 2);
  assert.ok(pretty.length > 0 && JSON.parse(JSON.stringify(state)).bracket.phases.length === 1);
  assert.ok(log.filter((l) => /^BracketPhaseSets/.test(l)).length === 1, 'one page of sets, fetched once: ' + log.join(' | '));
}));

test('the same link loaded twice within 2 seconds runs one import (GitHub #1 log)', async () => {
  let resolves = 0;
  let finish;
  const sent = [];
  const noop = () => {};
  const base = {
    state: { startgg: {} },
    parseStartggInput: build([]).bk.parseStartggInput,
    resolveStartggUrl: () => { resolves++; return new Promise((r) => { finish = () => r({ activated: true, tournamentSlug: 't', eventSlug: EVENT_SLUG, eventName: 'Levit8 3v3 Monthly', teams: 4, queued: 0 }); }); },
    sendWs: (ws, m) => sent.push(m.data),
  };
  const ctx = new Proxy(base, { get: (t, k) => (k in t ? t[k] : noop) });
  delete require.cache[require.resolve(path.join(ROOT, 'backend/ws/startgg'))];
  const h = require(path.join(ROOT, 'backend/ws/startgg'))(ctx);
  h.load_startgg_url({ data: { url: URL_1 } }, {});
  await new Promise((r) => setImmediate(r));
  // the second paste of the same event (here as a bare slug) while the first is still loading
  h.load_startgg_url({ data: { url: 'start.gg/' + EVENT_SLUG } }, {});
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(resolves, 1, 'only one import ran');
  assert.ok(sent.some((d) => d.pending && /Already loading/.test(d.message)), 'the repeat is told it is already loading');
  finish();
  await new Promise((r) => setImmediate(r));
  assert.ok(sent.some((d) => d.activated), 'the first load answers');
  // once it has finished, loading the same link again is a real reload
  h.load_startgg_url({ data: { url: URL_1 } }, {});
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(resolves, 2);
  finish();
});
