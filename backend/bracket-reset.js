'use strict';
// Empty the bracket: everything an import or the builder put in it (phases, pools, sets, teams,
// standings, the event it follows), keeping how the producer likes it DISPLAYED (view, rounds,
// colours, logo / watermark / reset / round filters). Used by the Bracket panel's "Clear bracket"
// and by "Clear event", whose confirmation promises the event's bracket goes with it.
function resetBracketContent(b) {
  if (!b || typeof b !== 'object') return;
  Object.assign(b, {
    visible: false,
    eventSlug: '',
    followActive: true,
    title: '',
    subtitle: '',
    mode: '',
    source: '',
    type: '',
    winners: [], losers: [], finals: [], standings: [], schedule: [], roster: [], matches: [],
    phases: [], activePhaseId: '', pools: [], activePoolId: '', matrix: null,
    lastFetchAt: null,
    lastError: null,
  });
}

module.exports = { resetBracketContent };
