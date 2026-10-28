// node test/valorant-manual.test.js
// Valorant scored by hand (backend/valorant-manual.js) and the HUD's manual mode
// (overlay/valorant.html manualVal / atkSideForRound): the round score, undo, typed scores, the
// starting side and the side swap at 13, pulled from source and run together.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('../backend/valorant-manual');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };

// ── the state ──
let m = vm.defaults();
ok(vm.score(m).blue === 0 && vm.score(m).orange === 0, 'starts 0-0');
m = vm.apply(m, { op: 'round', side: 'blue' });
m = vm.apply(m, { op: 'round', side: 'blue' });
m = vm.apply(m, { op: 'round', side: 'orange' });
ok(vm.score(m).blue === 2 && vm.score(m).orange === 1, 'rounds add up');
m = vm.apply(m, { op: 'spike', state: 'planted' });
ok(m.spike === 'planted', 'spike planted');
m = vm.apply(m, { op: 'round', side: 'orange' });
ok(m.spike === '' && vm.score(m).orange === 2, 'recording the round clears the spike');
m = vm.apply(m, { op: 'undo' });
ok(vm.score(m).orange === 1 && m.history.length === 3, 'undo takes the last round back');
m = vm.apply(m, { op: 'round', side: 'purple' });
ok(m.history.length === 3, 'an unknown side is ignored');
m = vm.apply(m, { op: 'spike', state: 'exploded' });
ok(m.spike === '', 'an unknown spike state is ignored');
m = vm.apply(m, { op: 'set', blue: 7, orange: 5 });
ok(vm.score(m).blue === 7 && vm.score(m).orange === 5 && m.history.length === 12, 'a typed score rebuilds the rounds');
m = vm.apply(m, { op: 'set', blue: 99, orange: 99 });
ok(m.history.length <= vm.MAX_ROUNDS, 'a typed score is capped');
m = vm.apply(m, { op: 'map', map: '  Ascent  ' });
m = vm.apply(m, { op: 'side', blueAtkFirst: false });
m = vm.apply(m, { op: 'reset' });
ok(m.history.length === 0 && m.map === 'Ascent' && m.blueAtkFirst === false, 'new map clears the score, keeps map and side');
ok(vm.sanitize({ history: ['blue', 'x', 'orange'], spike: 'nope', map: 5 }).history.length === 2, 'sanitize drops junk');
ok(vm.sanitize(null).blueAtkFirst === true, 'blue attacks first by default');

// ── the HUD ──
const src = fs.readFileSync(path.join(__dirname, '..', 'overlay', 'valorant.html'), 'utf8');
const grab = (name) => { const r = src.match(new RegExp('function ' + name + '\\([^)]*\\)\\s*\\{[\\s\\S]*?\\r?\\n\\}')); assert.ok(r, name + ' found'); return r[0]; };
const hud = new Function('let _sideFlip = false; let valState = null; let appValManual = null; const location = { search: "" };'
  + grab('atkSideForRound') + grab('manualVal') + grab('effectiveVal')
  + 'return { atk: atkSideForRound, eff: effectiveVal, set: (v, m) => { valState = v; appValManual = m; } };')();

hud.set(null, { history: ['blue', 'orange', 'blue'], map: 'Bind', blueAtkFirst: true, spike: 'planted' });
let v = hud.eff();
ok(v.connected && v.manual, 'no relay: the HUD runs from the manual score');
ok(v.order.score === 2 && v.chaos.score === 1 && v.round.number === 4, 'score and round number');
ok(v.round.startTime > 0 && v.round.phase === 'live', 'a round is in progress (ROUND N, not WARMUP)');
ok(v.spikeState === 'planted' && v.map.displayName === 'Bind', 'spike and map');
ok(v.roundHistory[2].winner === 'ORDER', 'round history for the round-win panel');
ok(hud.atk(1) === 'order' && hud.atk(13) === 'chaos', 'blue (ORDER) attacks first, sides swap at 13');
hud.set(null, { history: [], blueAtkFirst: false });
hud.eff();
ok(hud.atk(1) === 'chaos' && hud.atk(13) === 'order', 'blue starting on defence flips the sides');
const live = { connected: true, order: { score: 9 }, chaos: { score: 9 } };
hud.set(live, { history: ['blue'], blueAtkFirst: false });
ok(hud.eff() === live && hud.atk(1) === 'order', 'the relay wins when it is sending, with no flip');

// ── wiring ──
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
ok(/valManual: valManual\.defaults\(\)/.test(server), 'state.valManual has a default');
ok(/state\.valManual = \{ \.\.\.valManual\.sanitize\(saved\.valManual\), spike: '' \}/.test(server), 'restored at launch without a live spike');
ok(/val_manual\(msg, ws\)/.test(fs.readFileSync(path.join(__dirname, '..', 'backend', 'ws', 'other-games.js'), 'utf8')), 'panel message handled');
const panel = fs.readFileSync(path.join(__dirname, '..', 'control-panel', 'index.html'), 'utf8');
ok(/data-valm="round" data-side="blue"/.test(panel) && /id="valm-map"/.test(panel), 'panel controls exist');

console.log('valorant-manual: all ' + pass + ' checks passed');
