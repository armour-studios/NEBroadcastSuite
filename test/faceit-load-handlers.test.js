'use strict';
// The FACEIT panel messages (backend/ws/tournaments.js), as GitHub #7 hit them from the Apps card
// and the Event page: the pasted link's own kind beats the Championship / Hub dropdown, an organizer
// or match room link is never saved as the competition the live poll asks for, a name is answered
// with what to paste instead of going to FACEIT, and a load with no matches yet reads as a success.
const test = require('node:test');
const assert = require('node:assert');
const faceit = require('../backend/integrations/faceit-client');

const CH = '9e8d7c6b-5a49-4382-9171-6f5e4d3c2b1a';
const HUB = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const ORG = '5f3c2a10-1b2c-4d5e-8f90-0a1b2c3d4e5f';

function setup(loadResult) {
  const state = { faceit: { enabled: false, competitionId: '', competitionType: 'championship', organizerId: '', organizerName: '' } };
  const loads = [];
  const polls = [];
  const fn = () => {};
  const base = {
    state, faceit,
    faceitApiKey: 'key',
    loadFaceitCompetition: async (id, type) => { loads.push([id, type]); return loadResult || { name: 'OW2 Cup', type, teamsCount: 12, matchesCount: 0 }; },
    setFaceitPolling: (on) => polls.push(on),
  };
  const ctx = new Proxy(base, { get: (t, k) => (k in t ? t[k] : fn), set: (t, k, v) => { t[k] = v; return true; } });
  delete require.cache[require.resolve('../backend/ws/tournaments')];
  const h = require('../backend/ws/tournaments')(ctx);
  const sent = [];
  const ws = { send: (s) => sent.push(JSON.parse(s)) };
  const settle = () => new Promise((r) => setTimeout(r, 10));
  return { h, state, loads, polls, sent, ws, settle };
}

test('Apps card: a pasted hub link stays a hub with the dropdown on Championship', () => {
  const { h, state, ws } = setup();
  h.set_faceit_settings({ data: { enabled: true, competitionId: 'https://www.faceit.com/en/ow2/hub/' + HUB + '/Ladder', competitionType: 'championship' } }, ws);
  assert.strictEqual(state.faceit.competitionId, HUB);
  assert.strictEqual(state.faceit.competitionType, 'hub');
});

test('Apps card: a bare id takes the dropdown', () => {
  const { h, state, ws } = setup();
  h.set_faceit_settings({ data: { competitionId: HUB, competitionType: 'hub' } }, ws);
  assert.deepStrictEqual([state.faceit.competitionId, state.faceit.competitionType], [HUB, 'hub']);
});

test('Apps card: an organizer link is remembered as the organizer, never polled as a championship', () => {
  const { h, state, ws } = setup();
  h.set_faceit_settings({ data: { enabled: true, competitionId: 'https://www.faceit.com/en/organizers/' + ORG + '/BGG', competitionType: 'championship' } }, ws);
  assert.strictEqual(state.faceit.organizerId, ORG);
  assert.strictEqual(state.faceit.competitionId, '');
});

test('Apps card: a name or a match room link is not saved, and says what to paste', () => {
  const { h, state, ws, sent } = setup();
  state.faceit.competitionId = CH;
  h.set_faceit_settings({ data: { competitionId: 'OW2 Community Cup', competitionType: 'championship' } }, ws);
  h.set_faceit_settings({ data: { competitionId: 'https://www.faceit.com/en/ow2/room/1-' + HUB, competitionType: 'championship' } }, ws);
  assert.strictEqual(state.faceit.competitionId, CH, 'the saved championship is left alone');
  assert.match(sent[0].data.message, /not a FACEIT link or ID/);
  assert.match(sent[1].data.message, /match room/);
});

test('Load: a name never goes to FACEIT', async () => {
  const { h, ws, sent, loads, settle } = setup();
  h.load_faceit_event({ data: { id: 'OW2 Community Cup', competitionType: 'championship' } }, ws);
  await settle();
  assert.strictEqual(loads.length, 0);
  assert.strictEqual(sent[0].data.ok, false);
  assert.match(sent[0].data.message, /Paste the championship link/);
});

test('Load: a championship link with no matches yet is a success with a clear message', async () => {
  const { h, ws, sent, loads, settle } = setup();
  h.load_faceit_event({ data: { id: 'https://www.faceit.com/en/championship/' + CH + '/OW2%20Cup', competitionType: 'hub' } }, ws);
  await settle();
  assert.deepStrictEqual(loads, [[CH, 'championship']], 'the link\'s kind wins over the type sent along');
  const done = sent.find((m) => m.data.loaded);
  assert.ok(done && done.data.ok && done.data.noMatchesYet);
  assert.match(done.data.message, /No matches scheduled yet: they fill in once FACEIT seeds the bracket/);
});
