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
  // logoMap: entrant name -> crest. start.gg's is the fallback every platform's logo lookup uses, so an
  // old event's crest went onto a new event's same-named entrant that has none.
  startgg: { tournamentSlug: '', eventSlug: '', setId: '', queue: [], teamQueue: [], focusTeam: '', matchFeed: [], matchFeedEventSlug: '',
    lastPushedSetId: '', selectedEvent: null, eventTeams: [], logoMap: {}, streams: [], pendingEvents: [], roundLabelSetId: null },
  challonge: { tournamentSlug: '', selectedTournament: null, eventTeams: [], queue: [], matchFeed: [], lastAutoFollowMatchId: null, logoMap: {} },
  nxgen: { eventSlug: '', selectedEvent: null, eventTeams: [], queue: [], matchFeed: [], lastAutoFollowMatchId: null, logoMap: {} },
  faceit: { competitionId: '', selectedEvent: null, eventTeams: [], queue: [], lastAutoFollowMatchId: null, logoMap: {} },
  challengermode: { tournamentId: '', selectedTournament: null, eventTeams: [], queue: [], matchFeed: [], lastAutoFollowMatchId: null, logoMap: {} },
};
const PLACEMENTS = { startgg: 'startggPlacements', challonge: 'challongePlacements', challengermode: 'challengermodePlacements' };
const PLATFORMS = Object.keys(EVENT_FIELDS);

// a new empty array / object each time (never the shared default)
const fresh = (v) => (Array.isArray(v) ? [] : (v && typeof v === 'object') ? {} : v);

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
  // The Schedule board's matches from an event (its queue, or a team search in it): a league / manual
  // schedule stays. It kept listing the last event's matches through a clear or a platform switch.
  if (state.upcoming && /^(event|team)$/.test(String(state.upcoming.source || ''))) state.upcoming.matches = [];
  // A ticker fed by an event's live scores (a hand-typed or league ticker stays)
  if (state.ticker && /^(startgg|nxgen|challengermode)$/.test(String(state.ticker.source || ''))) state.ticker.feed = [];
  // A round label the event's set filled in ("GRAND FINALS"); a hand-typed one stays
  if (state.startgg && state.startgg.roundLabelAuto) { state.roundLabel = ''; state.startgg.roundLabelAuto = false; state.startgg.roundLabelSetId = null; }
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
