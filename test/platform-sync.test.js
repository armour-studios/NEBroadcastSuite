'use strict';
// Platform imports that lost or misdrew data:
// - a Google Sheets team sync rebuilt every roster from bare names (new ids, photos / socials /
//   cameras gone) on every tick;
// - Challonge sets carried no state, so a bracket before the event drew every match as 0 - 0.
const test = require('node:test');
const assert = require('node:assert');

test('a Sheets team sync keeps the records of players the team already has', () => {
  const savedTeams = [{ name: 'Nameless', players: [
    { id: 'p1', name: 'Zen', photo: 'zen.png', country: 'US', game: 'rocketleague' },
    { id: 'p2', name: 'Beast', twitter: '@beast', game: 'rocketleague' },
    { id: 'v1', name: 'Aim', game: 'valorant' },
  ] }];
  const sheets = require('../backend/platforms/sheets')({
    sheets: require('../backend/sheets'), state: { activeGame: 'rocketleague', sheets: {} },
    saveTeams() {}, pollLoop() {}, saveAppState() {}, broadcastFullState() {},
    get savedTeams() { return savedTeams; },
  });
  sheets.importTeamsFromRows([{ team: 'Nameless', 'player 1': 'Zen', 'player 2': 'Rise' }]);
  const ps = savedTeams[0].players;
  const zen = ps.find((p) => p.name === 'Zen');
  assert.strictEqual(zen.id, 'p1');
  assert.strictEqual(zen.photo, 'zen.png');
  assert.ok(ps.some((p) => p.name === 'Rise'), 'a new player is added');
  assert.ok(!ps.some((p) => p.name === 'Beast'), 'a player the sheet dropped goes');
  assert.ok(ps.some((p) => p.name === 'Aim' && p.game === 'valorant'), 'another game\'s roster stays');
});

test('Challonge sets say whether they were played', () => {
  const ch = require('../backend/platforms/challonge')({ state: { teams: {}, challonge: {} }, GAMES: {} });
  const parts = [{ participant: { id: 1, name: 'A' } }, { participant: { id: 2, name: 'B' } }, { participant: { id: 3, name: 'C' } }, { participant: { id: 4, name: 'D' } }];
  const matches = [
    { match: { id: 10, round: 1, player1_id: 1, player2_id: 2, state: 'complete', scores_csv: '2-1', winner_id: 1 } },
    { match: { id: 11, round: 1, player1_id: 3, player2_id: 4, state: 'open', scores_csv: '', underway_at: '2026-11-01T10:00:00Z' } },
    { match: { id: 12, round: 2, player1_id: null, player2_id: null, state: 'pending', scores_csv: '' } },
  ];
  const bd = ch.buildChalongeBracket({ tournament_type: 'single elimination' }, parts, matches);
  const sets = bd.winners.flatMap((r) => r.sets);
  assert.deepStrictEqual(sets.map((s) => s.state).sort(), [1, 2, 3]);
});
