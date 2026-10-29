'use strict';
// Per-game rosters inside one saved team (backend/team-rosters.js).
const test = require('node:test');
const assert = require('node:assert');
const { usesGameRosters, rosterForGame, teamPlaysGame, mergeGameRoster } = require('../backend/team-rosters');

const NE = [
  { id: 'a', name: 'Jonzey', game: 'rocket-league' },
  { id: 'b', name: 'Storm', game: 'rocket-league' },
  { id: 'c', name: 'Kure', game: 'valorant' },
  { id: 'd', name: 'Coach Dee' },                 // every game
];
const names = (l) => l.map((p) => p.name).join(',');

test('a team without game tags behaves as before', () => {
  const old = [{ name: 'A' }, { name: 'B' }];
  assert.strictEqual(usesGameRosters(old), false);
  assert.strictEqual(names(rosterForGame(old, 'valorant')), 'A,B');
  assert.strictEqual(teamPlaysGame({ players: old }, 'valorant'), true);
  assert.strictEqual(names(mergeGameRoster(old, [{ name: 'C' }], 'valorant')), 'C');
});

test('the roster for a game is that game\'s players plus the every-game ones', () => {
  assert.strictEqual(names(rosterForGame(NE, 'rocket-league')), 'Jonzey,Storm,Coach Dee');
  assert.strictEqual(names(rosterForGame(NE, 'valorant')), 'Kure,Coach Dee');
  assert.strictEqual(names(rosterForGame(NE, 'overwatch')), 'Coach Dee');
});

test('the pickers offer a team for the games it has players in', () => {
  assert.strictEqual(teamPlaysGame({ players: NE }, 'overwatch'), true);   // Coach Dee plays every game
  const rlOnly = NE.filter((p) => p.game === 'rocket-league');
  assert.strictEqual(teamPlaysGame({ players: rlOnly }, 'rocket-league'), true);
  assert.strictEqual(teamPlaysGame({ players: rlOnly }, 'valorant'), false);
  assert.strictEqual(teamPlaysGame({ players: [] }, 'valorant'), true);
});

test('writing a game\'s roster back never touches another game\'s players', () => {
  // the Rocket League side dropped Storm and added Beast
  const side = rosterForGame(NE, 'rocket-league').filter((p) => p.name !== 'Storm').concat({ id: 'e', name: 'Beast' });
  const out = mergeGameRoster(NE, side, 'rocket-league');
  assert.strictEqual(names(out), 'Kure,Jonzey,Coach Dee,Beast');
  assert.strictEqual(out.find((p) => p.name === 'Kure').game, 'valorant');
  assert.strictEqual(out.find((p) => p.name === 'Beast').game, 'rocket-league', 'a new player is filed under the game on air');
  assert.strictEqual(out.find((p) => p.name === 'Coach Dee').game, undefined, 'an every-game player stays every-game');
});

test('an import of the Valorant roster keeps the Rocket League players and the every-game coach', () => {
  const out = mergeGameRoster(NE, [{ name: 'Kure' }, { name: 'Nova' }], 'valorant', { keepEveryGame: true });
  assert.strictEqual(names(out), 'Jonzey,Storm,Kure,Nova,Coach Dee');
  assert.ok(out.filter((p) => p.name === 'Kure' || p.name === 'Nova').every((p) => p.game === 'valorant'));
});
