'use strict';
// Which teams the credits roll (overlay/preflight-core.js creditsTeams, run by stream-credits.html and
// the control panel). Reported from 0.9.5 (GitHub #6): on 11/1 the credits still showed the teams and
// logos of a 10/28 event, teams removed from the listing and the Vault kept rolling, and the teams
// logged since never appeared.
const test = require('node:test');
const assert = require('node:assert');
const { creditsTeams, bracketEntrants } = require('../overlay/preflight-core');
const { resetBracketContent } = require('../backend/bracket-reset');

const names = (r) => r.teams.map((t) => t.name);

// A hand-built bracket from the old event: the builder stored the whole team library of the day as
// the bracket's logo list, while only two teams are actually in the bracket.
function world() {
  return {
    activeEvent: null,
    startgg: { eventSlug: '', eventTeams: [{ name: 'Paradise Ghosts' }] },   // an old start.gg list, no event linked
    savedTeams: [{ name: 'Coe College', logo: 'coe.png', players: [{ name: 'Zed' }, { name: 'Amy' }] }, { name: 'Grinnell', logo: 'grin.png' }],
    bracket: {
      mode: 'manual',
      phases: [{ id: 'ph1', winners: [{ name: 'R1', sets: [{ a: { name: 'Oct Team A' }, b: { name: 'Oct Team B' } }, { a: { name: 'TBD' }, b: { name: 'BYE' } }] }] }],
      teams: [{ name: 'Oct Team A', logo: 'a.png' }, { name: 'Oct Team B', logo: 'b.png' }, { name: 'Deleted Team', logo: 'deleted.png' }, { name: 'Another Old One', logo: 'x.png' }],
    },
    teams: { blue: { name: 'Blue' }, orange: { name: 'Orange' } },
  };
}

test('the bracket step rolls the teams IN the bracket, not its logo list (a frozen copy of an old library)', () => {
  const r = creditsTeams(world());
  assert.strictEqual(r.source, 'bracket');
  assert.deepStrictEqual(names(r), ['Oct Team A', 'Oct Team B'], 'a team deleted from the listing is not rolled because the bracket\'s logo list still has it');
  assert.strictEqual(r.teams[0].logo, 'a.png', 'the logo list still supplies logos');
});

test('clearing the bracket hands the roll to the current team listing, removals included', () => {
  const s = world();
  resetBracketContent(s.bracket);
  let r = creditsTeams(s);
  assert.strictEqual(r.source, 'library');
  assert.deepStrictEqual(names(r), ['Coe College', 'Grinnell'], 'teams logged since show up');
  assert.deepStrictEqual(r.teams[0].players.map((p) => p.name), ['Amy', 'Zed'], 'players A-Z');
  s.savedTeams = s.savedTeams.filter((t) => t.name !== 'Grinnell');
  r = creditsTeams(s);
  assert.deepStrictEqual(names(r), ['Coe College'], 'removing a team from the listing takes it off the roll');
});

test('an empty (generated, unfilled) bracket does not hide the team listing', () => {
  const s = world();
  s.bracket.phases = [{ id: 'ph1', winners: [{ sets: [{ a: { name: 'TBD' }, b: { name: '' } }] }] }];
  assert.strictEqual(creditsTeams(s).source, 'library');
});

test('the loaded event\'s teams win, from its own platform; a stale start.gg list does not', () => {
  const s = world();
  s.activeEvent = { platform: 'faceit' };
  s.faceit = { eventTeams: [{ name: 'FACEIT Team', players: ['P1'] }] };
  const r = creditsTeams(s);
  assert.strictEqual(r.source, 'event');
  assert.deepStrictEqual(names(r), ['FACEIT Team']);
});

test('with no event, bracket or listing the two match teams roll; with nothing at all, no source', () => {
  const s = world();
  s.bracket = {}; s.savedTeams = [];
  assert.strictEqual(creditsTeams(s).source, 'match');
  assert.deepStrictEqual(names(creditsTeams(s)), ['Blue', 'Orange']);
  assert.deepStrictEqual(creditsTeams({}), { source: '', teams: [] });
});

test('bracket entrants come from sets, round-robin rosters, tables and pools', () => {
  const b = { phases: [
    { winners: [{ sets: [{ a: { name: 'A' }, b: { name: 'b' } }] }], losers: [{ sets: [{ a: { name: 'B' }, b: { name: 'C' } }] }] },
    { roster: ['D', 'A'], standings: [{ name: 'E' }], pools: [{ roster: ['F'], schedule: [{ sets: [{ a: { name: 'G' }, b: { name: 'Bye' } }] }] }] },
  ] };
  assert.deepStrictEqual(bracketEntrants(b).sort(), ['A', 'C', 'D', 'E', 'F', 'G', 'b'], 'each team once, TBD / BYE left out');
  assert.deepStrictEqual(bracketEntrants({ winners: [{ sets: [{ a: { name: 'Flat' }, b: { name: 'TBD' } }] }] }), ['Flat'], 'an older flat bracket');
});
