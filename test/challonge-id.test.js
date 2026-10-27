// node test/challonge-id.test.js
// Any pasted Challonge link becomes the id Challonge's API takes (backend/platforms/challonge-id.js).
// Community / organisation tournaments are "<subdomain>-<url>": the bare url is a 404.
'use strict';
const assert = require('assert');
const { normalizeChallongeId, challongeNotFound } = require('../backend/platforms/challonge-id');
let pass = 0;
const eq = (a, b) => { assert.strictEqual(a, b); pass++; };

eq(normalizeChallongeId('https://leaguetrolli.challonge.com/LTPGAFDS2'), 'leaguetrolli-LTPGAFDS2');
eq(normalizeChallongeId('leaguetrolli.challonge.com/LTPGAFDS2'), 'leaguetrolli-LTPGAFDS2');
eq(normalizeChallongeId('https://leaguetrolli.challonge.com/LTPGAFDS2/standings'), 'leaguetrolli-LTPGAFDS2');
eq(normalizeChallongeId('https://leaguetrolli.challonge.com/fr/LTPGAFDS2'), 'leaguetrolli-LTPGAFDS2');
eq(normalizeChallongeId('leaguetrolli/LTPGAFDS2'), 'leaguetrolli-LTPGAFDS2');
eq(normalizeChallongeId('leaguetrolli-LTPGAFDS2'), 'leaguetrolli-LTPGAFDS2');
eq(normalizeChallongeId('https://challonge.com/abc123'), 'abc123');
eq(normalizeChallongeId('https://www.challonge.com/es/abc123/module'), 'abc123');
eq(normalizeChallongeId('  abc123  '), 'abc123');
eq(normalizeChallongeId('12345678'), '12345678');
eq(normalizeChallongeId(''), '');
eq(normalizeChallongeId('https://example.com/abc'), 'https://example.com/abc');
assert.ok(/name-url/.test(challongeNotFound('leaguetrolli-LTPGAFDS2'))); pass++;
console.log('challonge-id: all ' + pass + ' checks passed');
