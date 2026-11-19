'use strict';
// FACEIT links and loads (backend/integrations/faceit-client.js), reported from 0.9.5 (GitHub #7):
// "invalid search query" and "Not found on FACEIT — check the championship/hub ID".
//  - the id is the one after the page kind (an organizer page link used to hand its organizer id
//    over as a championship id), and every common link form resolves;
//  - a championship that exists but has no matches yet (bracket not seeded) loads instead of failing;
//  - a hub id with the type left on Championship still loads (the other kind is tried once);
//  - links, ids and too-short names never reach the search endpoint.
// No network: https.request is replaced with a canned FACEIT for the whole file.
const test = require('node:test');
const assert = require('node:assert');
const https = require('https');
const { EventEmitter } = require('events');
const faceit = require('../backend/integrations/faceit-client');
const { parseFaceitCompetition, faceitInputProblem, faceitLoadSummary } = faceit;

const ORG = '5f3c2a10-1b2c-4d5e-8f90-0a1b2c3d4e5f';
const CH = '9e8d7c6b-5a49-4382-9171-6f5e4d3c2b1a';
const HUB = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

test('an organizer page is an organizer, not a championship', () => {
  assert.deepStrictEqual(parseFaceitCompetition('https://www.faceit.com/en/organizers/' + ORG + '/Blizzard%20Collegiate/championships'), { id: ORG, type: 'organizer' });
});
test('a championship and a hub link', () => {
  assert.deepStrictEqual(parseFaceitCompetition('https://www.faceit.com/en/championship/' + CH + '/OW2%20Cup'), { id: CH, type: 'championship' });
  assert.deepStrictEqual(parseFaceitCompetition('https://www.faceit.com/en/ow2/hub/' + CH + '/Ladder'), { id: CH, type: 'hub' });
});
test('a championship inside an organizer path is the championship', () => {
  assert.deepStrictEqual(parseFaceitCompetition('https://www.faceit.com/en/organizers/' + ORG + '/BGG/championship/' + CH), { id: CH, type: 'championship' });
});
test('a bare id is a championship guess; no id is nothing', () => {
  assert.deepStrictEqual(parseFaceitCompetition(CH.toUpperCase()), { id: CH, type: 'championship', bare: true });
  assert.strictEqual(parseFaceitCompetition('https://www.faceit.com/en/ow2'), null);
  assert.strictEqual(parseFaceitCompetition('OW2 Community Cup'), null);
});
test('every common championship and hub link form resolves', () => {
  const champ = { id: CH, type: 'championship' };
  [
    'https://www.faceit.com/en/championship/' + CH + '/Overwatch%202%20Cup',
    'https://www.faceit.com/en/championship/' + CH + '/Overwatch 2 Cup/overview',
    'https://www.faceit.com/en/championships/' + CH,
    'https://www.faceit.com/en/ow2/championship/' + CH + '/Cup/matches',
    'https://www.faceit.com/en/ow2/tournament/' + CH + '/Cup',
    'https://faceit.com/championship/' + CH,
    'www.faceit.com/en/championship/' + CH.toUpperCase() + '/Cup?tab=bracket',
    'https://www.faceit.com/{lang}/championship/' + CH,
  ].forEach((u) => assert.deepStrictEqual(parseFaceitCompetition(u), champ, u));
  [
    'https://www.faceit.com/en/hub/' + HUB + '/Ladder',
    'https://www.faceit.com/en/cs2/hub/' + HUB + '/Ladder/matches',
    'https://www.faceit.com/en/hubs/' + HUB,
  ].forEach((u) => assert.deepStrictEqual(parseFaceitCompetition(u), { id: HUB, type: 'hub' }, u));
});
test('a match room, team or league link is named for what it is and explained', () => {
  assert.strictEqual(parseFaceitCompetition('https://www.faceit.com/en/cs2/room/1-' + CH + '/scoreboard').type, 'room');
  assert.strictEqual(parseFaceitCompetition('https://www.faceit.com/en/teams/' + CH).type, 'team');
  assert.strictEqual(parseFaceitCompetition('https://www.faceit.com/en/league/ESEA%20League/' + CH + '/x').type, 'league');
  assert.match(faceitInputProblem('https://www.faceit.com/en/cs2/room/1-' + CH), /match room/);
  assert.match(faceitInputProblem('OW2 Community Cup'), /not a FACEIT link or ID/);
  assert.match(faceitInputProblem('https://www.faceit.com/en/players/someone'), /no championship, hub or organizer id/);
  assert.strictEqual(faceitInputProblem('https://www.faceit.com/en/championship/' + CH), '');
  assert.strictEqual(faceitInputProblem(CH), '');
});
test('the load summary says "no matches yet" instead of an error before the bracket is seeded', () => {
  assert.match(faceitLoadSummary({ name: 'OW2 Cup', type: 'championship', teamsCount: 12, matchesCount: 0 }), /12 teams signed up\. No matches scheduled yet: they fill in once FACEIT seeds the bracket/);
  assert.strictEqual(faceitLoadSummary({ name: 'OW2 Cup', type: 'championship', teamsCount: 8, matchesCount: 7 }), 'Loaded "OW2 Cup": 8 teams, 7 matches.');
});

// ── Canned FACEIT Data API v4 ──
// routes: path (no query) -> [status, body]. Unlisted paths are 404, like the real API.
function withFaceit(routes, fn) {
  const real = https.request;
  const calls = [];
  https.request = (opts, cb) => {
    const req = new EventEmitter();
    req.setTimeout = () => req;
    req.destroy = () => {};
    req.end = () => {
      const p = String(opts.path || '');
      calls.push(p);
      let route = routes[p.split('?')[0]];
      if (typeof route === 'function') route = route(p);
      const [status, body] = route || [404, { errors: [{ message: 'The resource was not found.' }] }];
      const res = new EventEmitter();
      res.statusCode = status;
      process.nextTick(() => {
        cb(res);
        res.emit('data', typeof body === 'string' ? body : JSON.stringify(body));
        res.emit('end');
      });
    };
    return req;
  };
  return Promise.resolve().then(() => fn(calls)).finally(() => { https.request = real; });
}
const V4 = '/data/v4';
const page = (items) => [200, { items, start: 0, end: items.length }];

test('a championship that exists but has no matches yet loads with its sign-ups', () => withFaceit({
  [`${V4}/championships/${CH}`]: [200, { championship_id: CH, name: 'OW2 Cup', game_id: 'ow2', status: 'join' }],
  // two teams signed up (first page), then an empty page. /matches and /results are not listed:
  // they 404 until FACEIT seeds the bracket.
  [`${V4}/championships/${CH}/subscriptions`]: (p) => (/offset=0&/.test(p)
    ? page([{ team: { team_id: 't1', name: 'Alpha' } }, { team: { team_id: 't2', name: 'Beta' } }]) : page([])),
}, async (calls) => {
  const r = await faceit.fetchFaceitCompetition('k', CH, 'championship');
  assert.strictEqual(r.type, 'championship');
  assert.strictEqual(r.comp.name, 'OW2 Cup');
  assert.deepStrictEqual(r.matches, [], 'no match list yet is an empty list, not "Not found"');
  assert.strictEqual(r.subs.length, 2);
  assert.ok(calls.some((c) => c.startsWith(`${V4}/championships/${CH}/matches`)), 'the match list was asked for');
}));

test('a hub id loaded with the type on Championship still loads (the other kind is tried once)', () => withFaceit({
  [`${V4}/hubs/${HUB}`]: [200, { hub_id: HUB, name: 'OW2 Ladder', game_id: 'ow2' }],
  [`${V4}/hubs/${HUB}/matches`]: page([]),
}, async (calls) => {
  const r = await faceit.fetchFaceitCompetition('k', HUB, 'championship');
  assert.strictEqual(r.type, 'hub');
  assert.strictEqual(r.comp.name, 'OW2 Ladder');
  assert.ok(calls[0].startsWith(`${V4}/championships/${HUB}`) && calls[1].startsWith(`${V4}/hubs/${HUB}`), calls.join(', '));
}));

test('an id that is neither says so plainly (and that any public championship works)', () => withFaceit({}, async () => {
  await assert.rejects(faceit.fetchFaceitCompetition('k', CH, 'championship'), (e) => e.status === 404 && /no public championship or hub with the ID/.test(e.message));
}));

test('a bad key is still reported as the key, not as "not found"', () => withFaceit({
  [`${V4}/championships/${CH}`]: [401, { errors: [{ message: 'unauthorized' }] }],
}, async () => {
  await assert.rejects(faceit.fetchFaceitCompetition('k', CH, 'championship'), /rejected the API key/);
}));

test('links, ids and short names never reach the search endpoint', () => withFaceit({
  [`${V4}/search/championships`]: page([{ championship_id: CH, name: 'OW2 Cup' }]),
}, async (calls) => {
  await assert.rejects(faceit.searchFaceitChampionships('k', { name: 'https://www.faceit.com/en/championship/' + CH }), /loads directly/);
  await assert.rejects(faceit.searchFaceitChampionships('k', { name: CH }), /loads directly/);
  assert.deepStrictEqual(await faceit.searchFaceitChampionships('k', { name: 'ow' }), []);
  assert.strictEqual(calls.length, 0, 'nothing was sent to FACEIT');
  const found = await faceit.searchFaceitChampionships('k', { name: 'OW2 Cup' });
  assert.strictEqual(found.length, 1);
  assert.match(calls[0], /name=OW2\+Cup/);
}));

test('FACEIT refusing a search ("invalid search query") becomes advice, not the raw error', () => withFaceit({
  [`${V4}/search/championships`]: [400, { errors: [{ message: 'invalid search query' }] }],
}, async () => {
  await assert.rejects(faceit.searchFaceitChampionships('k', { name: 'Cup #3' }), /could not search for "Cup #3"\. Try a longer part of the championship name, or paste the championship link/);
}));
