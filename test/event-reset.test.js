'use strict';
// One loaded event at a time across platforms (backend/event-reset.js). Organizers move between
// platforms show to show; an old start.gg cup's teams / bracket / standings kept showing in a FACEIT show.
const test = require('node:test');
const assert = require('node:assert');
const { switchEventPlatform, clearAllEvents } = require('../backend/event-reset');

function world() {
  return {
    activeEvent: { platform: 'startgg' },
    startgg: { eventSlug: 'tournament/paradise-cup/event/rl', tournamentSlug: 'paradise-cup', eventTeams: [{ name: 'Paradise Ghosts' }], queue: [{ id: 1 }],
      matchFeed: [{ id: 1 }], focusTeam: 'Ghosts', selectedEvent: { slug: 'x' }, autoFollow: false, apiNote: 'keep me' },
    startggPlacements: { slug: 'paradise-cup', rows: [{ name: 'Paradise Ghosts' }], complete: true, fetchedAt: 1, error: '' },
    challonge: { tournamentSlug: 'old', eventTeams: [{ name: 'Old Challonge Team' }], queue: [{ id: 2 }], matchFeed: [], selectedTournament: { id: 1 } },
    challongePlacements: { slug: 'old', rows: [{ name: 'Old Challonge Team' }], complete: true },
    faceit: { competitionId: '', organizerId: 'org-1', eventTeams: [], queue: [] },
    nxgen: { eventSlug: '', eventTeams: [], queue: [], matchFeed: [] },
    challengermode: { tournamentId: '', eventTeams: [], queue: [], matchFeed: [] },
    challengermodePlacements: { id: '', rows: [] },
    bracket: { mode: 'imported', source: 'startgg', title: 'Paradise Cup', winners: [{ sets: [{}] }], phases: [{ id: 'p' }], watermarkOpacity: 12 },
    standings: { source: 'startgg', rows: [{ name: 'Paradise Ghosts' }] },
  };
}

test('moving from start.gg to FACEIT clears what start.gg loaded and the bracket / standings it filled', () => {
  const s = world();
  s.faceit.eventTeams = [{ name: 'Coe College OW' }];   // the FACEIT loader fills its own first
  switchEventPlatform(s, 'startgg', 'faceit');
  assert.deepStrictEqual(s.startgg.eventTeams, []);
  assert.deepStrictEqual(s.startgg.queue, []);
  assert.strictEqual(s.startgg.eventSlug, '', 'the old start.gg event can no longer pull the bracket back');
  assert.deepStrictEqual(s.startggPlacements.rows, []);
  assert.deepStrictEqual(s.challonge.eventTeams, [], 'an even older Challonge event goes too');
  assert.deepStrictEqual(s.challongePlacements.rows, []);
  assert.deepStrictEqual(s.bracket.phases, [], 'the start.gg bracket is gone');
  assert.strictEqual(s.bracket.watermarkOpacity, 12, 'display settings stay');
  assert.deepStrictEqual(s.standings.rows, []);
  assert.deepStrictEqual(s.faceit.eventTeams, [{ name: 'Coe College OW' }], 'the platform being loaded keeps its data');
  assert.strictEqual(s.faceit.organizerId, 'org-1', 'settings are not event data');
  assert.strictEqual(s.startgg.apiNote, 'keep me');
});

test('reloading on the same platform leaves its bracket for the loader to replace', () => {
  const s = world();
  switchEventPlatform(s, 'startgg', 'startgg');
  assert.strictEqual(s.bracket.phases.length, 1);
  assert.strictEqual(s.startgg.eventTeams.length, 1);
  assert.deepStrictEqual(s.challonge.eventTeams, [], 'other platforms\' leftovers still go');
});

test('leftovers saved by an older version go even when nothing was active', () => {
  const s = world(); s.activeEvent.platform = null;
  switchEventPlatform(s, null, 'faceit');
  assert.deepStrictEqual(s.startgg.eventTeams, []);
  assert.deepStrictEqual(s.bracket.phases, []);
});

test('the producer\'s own work stays: a hand-built bracket and manual / league standings', () => {
  for (const src of ['manual', 'league', 'sheet', 'feed']) {
    const s = world();
    s.bracket.mode = 'manual';
    s.standings = { source: src, rows: [{ name: 'Mine' }] };
    switchEventPlatform(s, 'startgg', 'challonge');
    assert.strictEqual(s.bracket.phases.length, 1, src + ': hand-built bracket');
    assert.strictEqual(s.standings.rows.length, 1, src + ' standings');
  }
});

test('Clear event clears every platform', () => {
  const s = world();
  s.faceit.eventTeams = [{ name: 'x' }];
  clearAllEvents(s);
  ['startgg', 'challonge', 'faceit', 'nxgen', 'challengermode'].forEach((p) => assert.deepStrictEqual(s[p].eventTeams, [], p));
  assert.deepStrictEqual(s.bracket.phases, []);
  assert.deepStrictEqual(s.standings.rows, []);
});

// The loaders write the new state.activeEvent BEFORE calling setActivePlatform, so the switch has to
// remember the previous platform itself (it used to read activeEvent and never saw a switch).
const { platformLoaded, _resetMemory } = require('../backend/event-reset');
test('a loader switching platforms clears the old bracket even though activeEvent was already overwritten', () => {
  _resetMemory();
  const s = world();
  platformLoaded(s, 'startgg', { restoring: true });            // launch: start.gg was active last session
  assert.strictEqual(s.bracket.phases.length, 1, 'nothing cleared on launch');
  s.activeEvent = { platform: 'faceit' };                       // what loadFaceitCompetition does first
  platformLoaded(s, 'faceit');
  assert.deepStrictEqual(s.bracket.phases, [], 'the start.gg bracket goes');
  assert.deepStrictEqual(s.standings.rows, [], 'and its standings');
  s.bracket.phases = [{ id: 'faceit' }]; s.bracket.mode = 'imported';
  platformLoaded(s, 'faceit');                                   // FACEIT reload / auto-follow toggle
  assert.strictEqual(s.bracket.phases.length, 1, 'same platform: kept');
});
test('the first load in a run with nothing restored clears leftovers saved by an older version', () => {
  _resetMemory();
  const s = world(); s.activeEvent.platform = null;
  platformLoaded(s, 'challonge');
  assert.deepStrictEqual(s.bracket.phases, []);
});

test('a switch also clears the event-fed schedule, score ticker, round label and crests', () => {
  const s = world();
  s.startgg.logoMap = { 'paradise ghosts': 'old.png' }; s.startgg.roundLabelAuto = true;
  s.roundLabel = 'GRAND FINALS';
  s.upcoming = { source: 'team', matches: [{ teamA: 'Paradise Ghosts' }] };
  s.ticker = { source: 'nxgen', feed: [{ text: '2-1' }], messages: ['keep'] };
  switchEventPlatform(s, 'startgg', 'challonge');
  assert.deepStrictEqual(s.startgg.logoMap, {});
  assert.deepStrictEqual(s.upcoming.matches, []);
  assert.deepStrictEqual(s.ticker.feed, []);
  assert.deepStrictEqual(s.ticker.messages, ['keep']);
  assert.strictEqual(s.roundLabel, '');
});

test('a league schedule, hand-typed round label and hand-typed ticker stay', () => {
  const s = world();
  s.roundLabel = 'WEEK 3'; s.startgg.roundLabelAuto = false;
  s.upcoming = { source: 'league', matches: [{ teamA: 'A' }] };
  s.ticker = { source: 'manual', feed: [{ text: 'x' }] };
  clearAllEvents(s);
  assert.strictEqual(s.roundLabel, 'WEEK 3');
  assert.strictEqual(s.upcoming.matches.length, 1);
  assert.strictEqual(s.ticker.feed.length, 1);
});
