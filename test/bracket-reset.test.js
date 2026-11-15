'use strict';
// Clear bracket (backend/bracket-reset.js) empties everything that filled the bracket, and it stays
// empty. Reported from 0.9.5 (GitHub #4): an Esports Nations Cup bracket could not be cleared for good.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { resetBracketContent } = require('../backend/bracket-reset');
const { clearAllEvents, _resetMemory } = require('../backend/event-reset');

function handBuilt() {
  return {
    visible: true, mode: 'manual', source: '', title: 'Esports Nations Cup', eventSlug: '', followActive: true,
    phases: [{ id: 'ph1', name: 'Playoffs', winners: [{ name: 'R1', sets: [{ a: { name: 'Nation A' }, b: { name: 'Nation B' } }] }] }],
    activePhaseId: 'ph1', winners: [{ name: 'R1', sets: [{ a: { name: 'Nation A' }, b: { name: 'Nation B' } }] }],
    // the builder pushes the whole team library as the logo list
    teams: [{ name: 'Nation A', logo: 'a.png' }, { name: 'Nation B', logo: 'b.png' }, { name: 'Deleted Team', logo: 'old.png' }],
    advancesTo: 'Grand Finals', progress: { done: 1, total: 2, phase: 'Pools' },
    view: 'winners', rounds: 3, watermarkOpacity: 12, hideLogos: true,
  };
}

test('Clear bracket empties its teams, sets and logo list and keeps the display settings', () => {
  const b = handBuilt();
  resetBracketContent(b);
  assert.deepStrictEqual(b.phases, []);
  assert.deepStrictEqual(b.winners, []);
  assert.deepStrictEqual(b.teams, [], 'the old teams and logos are gone (the credits and bracket logos read this list)');
  assert.strictEqual(b.advancesTo, '');
  assert.strictEqual(b.progress, null);
  assert.strictEqual(b.mode, '');
  assert.strictEqual(b.title, '');
  assert.strictEqual(b.visible, false);
  assert.strictEqual(b.view, 'winners');
  assert.strictEqual(b.rounds, 3);
  assert.strictEqual(b.watermarkOpacity, 12);
  assert.strictEqual(b.hideLogos, true);
});

test('Clear event empties an imported bracket\'s logo list too', () => {
  _resetMemory();
  const b = { ...handBuilt(), mode: 'imported', source: 'faceit' };
  const s = { bracket: b, standings: { source: 'faceit', rows: [] } };
  clearAllEvents(s);
  assert.deepStrictEqual(s.bracket.teams, []);
});

// The panel half of the fix lives in browser code; pin the two guards so they cannot quietly go.
test('the panel does not re-import a cleared bracket on launch, and empties the builder when it is cleared', () => {
  const dash = fs.readFileSync(path.join(__dirname, '..', 'control-panel', 'app', '10-dashboard.js'), 'utf8');
  const autoLoad = dash.slice(dash.indexOf('Auto-load bracket from the linked start.gg event'));
  assert.match(autoLoad.slice(0, 900), /send\('fetch_bracket'/, 'found the first-state auto-load');
  assert.match(autoLoad.slice(0, 900), /bracket\.followActive !== false/, 'the auto-load skips a bracket the producer cleared');
  assert.match(dash, /bbReset\(\)/, 'applyBracketState empties the builder when a hand-built bracket is cleared');
  const bb = fs.readFileSync(path.join(__dirname, '..', 'control-panel', 'bracket-builder.js'), 'utf8');
  assert.match(bb, /function bbReset\(\)/);
});
