'use strict';
// One loaded event at a time, whatever platform it comes from.
//
// Organizers move between start.gg, Challonge, FACEIT, NXGEN, Challengermode and the website from one
// show to the next. Each platform used to keep the data of the last event loaded from it (its teams,
// match queue, live feed, top 8), saved, and the bracket and standings copied from it stayed on the
// graphics, so an old cup's teams kept showing in the credits / bracket / standings of a show run on
// another platform. Loading an event from a platform now clears what the OTHER platforms loaded, and
// the shared bracket / standings an event filled; clearing the event clears all of it. The producer's
// own work stays: a hand-built bracket, manual / league / sheet standings, saved teams, API keys.
const { resetBracketContent } = require('./bracket-reset');

// What one platform keeps about the event loaded from it (not its settings or keys).
const EVENT_FIELDS = {
  startgg: { tournamentSlug: '', eventSlug: '', setId: '', queue: [], teamQueue: [], focusTeam: '', matchFeed: [], matchFeedEventSlug: '',
    lastPushedSetId: '', selectedEvent: null, eventTeams: [] },
  challonge: { tournamentSlug: '', selectedTournament: null, eventTeams: [], queue: [], matchFeed: [], lastAutoFollowMatchId: null },
  nxgen: { eventSlug: '', selectedEvent: null, eventTeams: [], queue: [], matchFeed: [], lastAutoFollowMatchId: null },
  faceit: { competitionId: '', selectedEvent: null, eventTeams: [], queue: [], lastAutoFollowMatchId: null },
  challengermode: { tournamentId: '', selectedTournament: null, eventTeams: [], queue: [], matchFeed: [], lastAutoFollowMatchId: null },
};
const PLACEMENTS = { startgg: 'startggPlacements', challonge: 'challongePlacements', challengermode: 'challengermodePlacements' };
const PLATFORMS = Object.keys(EVENT_FIELDS);

const fresh = (v) => (Array.isArray(v) ? [] : v);

function clearPlatformEvent(state, platform) {
  const f = EVENT_FIELDS[platform];
  if (!state || !f || !state[platform] || typeof state[platform] !== 'object') return;
  Object.keys(f).forEach((k) => { if (k in state[platform]) state[platform][k] = fresh(f[k]); });
  const pk = PLACEMENTS[platform];
  if (pk && state[pk] && typeof state[pk] === 'object') {
    state[pk] = { ...state[pk], rows: [], complete: false, error: '', ...('slug' in state[pk] ? { slug: '' } : {}), ...('id' in state[pk] ? { id: '' } : {}) };
  }
}

// The bracket and standings an event filled (a hand-built bracket and the producer's own standings stay).
function clearSharedEvent(state) {
  if (!state) return;
  if (state.bracket && state.bracket.mode !== 'manual') resetBracketContent(state.bracket);
  const src = String((state.standings && state.standings.source) || '');
  if (state.standings && !/^(manual|league|sheet|feed)$/.test(src)) state.standings.rows = [];
}

// A platform's event is being loaded (`next`), `prev` was active before: every OTHER platform's event
// data goes, and unless this is the same platform reloading, so does the shared bracket / standings
// (the loader fills them right after). Covers leftovers saved by older versions too.
function switchEventPlatform(state, prev, next) {
  if (!next) return;
  PLATFORMS.forEach((p) => { if (p !== next) clearPlatformEvent(state, p); });
  if (prev !== next) clearSharedEvent(state);
}

// "Clear event": everything any platform loaded.
function clearAllEvents(state) {
  PLATFORMS.forEach((p) => clearPlatformEvent(state, p));
  clearSharedEvent(state);
  lastLoaded = null;
}

// Which platform's event was loaded last. Kept HERE, not read from state.activeEvent: every loader
// writes the new state.activeEvent before it calls setActivePlatform, so reading it there always saw
// the new platform and a switch never cleared the old bracket / standings.
let lastLoaded;   // undefined = nothing loaded this run yet
function platformLoaded(state, platform, opts) {
  if (!platform) return;
  // On launch, the saved active platform counts as loaded: nothing to clear for it.
  const prev = (opts && opts.restoring) ? platform : (lastLoaded === undefined ? null : lastLoaded);
  switchEventPlatform(state, prev, platform);
  lastLoaded = platform;
}
function _resetMemory() { lastLoaded = undefined; }   // tests

module.exports = { switchEventPlatform, clearAllEvents, clearPlatformEvent, clearSharedEvent, platformLoaded, _resetMemory, EVENT_FIELDS };
