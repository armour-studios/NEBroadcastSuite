'use strict';
// FACEIT links (backend/integrations/faceit-client.js parseFaceitCompetition): the id is the one after
// the page kind. An organizer page link used to hand its organizer id over as a championship id
// (FACEIT: "Not found"), reported from 0.9.5 (GitHub #7).
const test = require('node:test');
const assert = require('node:assert');
const { parseFaceitCompetition } = require('../backend/integrations/faceit-client');

const ORG = '5f3c2a10-1b2c-4d5e-8f90-0a1b2c3d4e5f';
const CH = '9e8d7c6b-5a49-4382-9171-6f5e4d3c2b1a';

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
test('a bare id is a championship; no id is nothing', () => {
  assert.deepStrictEqual(parseFaceitCompetition(CH.toUpperCase()), { id: CH, type: 'championship' });
  assert.strictEqual(parseFaceitCompetition('https://www.faceit.com/en/ow2'), null);
});
