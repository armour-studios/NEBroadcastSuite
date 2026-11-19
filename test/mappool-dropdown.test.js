// node test/mappool-dropdown.test.js
// Map Pool map / mode dropdowns (GitHub #5): the wheel scrolls the open list and never the page
// under it (a page scroll closes the list), Esc closes them, and the map list follows the row's
// mode: that mode's maps only, or every map grouped by mode in the game's own mode order.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };

const src = read('control-panel/app/02-graphics.js');
const lift = (name) => {
  const m = src.match(new RegExp('\\n  function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}\\n'));
  assert.ok(m, name + ' is in 02-graphics.js');
  return m[0];
};
const { mpWheelEscapes, mpMapsForMode } = new Function(lift('mpWheelEscapes') + lift('mpMapsForMode') + 'return { mpWheelEscapes, mpMapsForMode };')();

// Wheel: held inside the list only where the browser would otherwise hand it to the page.
ok(mpWheelEscapes(0, 200, 200, 100) && mpWheelEscapes(0, 200, 200, -100), 'a list with nothing to scroll keeps the wheel');
ok(mpWheelEscapes(0, 280, 900, -100), 'at the top, wheel up stays in the list');
ok(!mpWheelEscapes(0, 280, 900, 100), 'at the top, wheel down scrolls the list');
ok(!mpWheelEscapes(300, 280, 900, -100) && !mpWheelEscapes(300, 280, 900, 100), 'mid-list, the list scrolls both ways');
ok(mpWheelEscapes(620, 280, 900, 100), 'at the bottom, wheel down stays in the list');
ok(mpWheelEscapes(619.5, 280, 900, 100), 'a fractional scroll position still counts as the bottom');
ok(!mpWheelEscapes(0, 280, 900, 0), 'a sideways turn is left alone');

// Both dropdowns hold the wheel, keep ignoring their own scroll, and close on Esc.
ok((src.match(/mpHoldWheel\(dd\);/g) || []).length === 2, 'the map and mode lists both hold the wheel');
ok(/addEventListener\('wheel', \(e\) => \{\s*if \(mpWheelEscapes\([\s\S]*?e\.preventDefault\(\);\s*\}, \{ passive: false \}\)/.test(src), 'the wheel guard can cancel (not passive)');
ok((src.match(/dd\.contains\(e\.target\)\)\) close\(\); \}, \{ capture: true, passive: true \}\)/g) || []).length === 2, 'a scroll inside the list still does not close it');
ok(/e\.key === 'Escape'\) \{ close\(\); inp\.blur\(\); \}/.test(src), 'Esc closes the map list');
ok(/btn\.addEventListener\('keydown', \(e\) => \{ if \(e\.key === 'Escape' && dd\.classList\.contains\('show'\)\)/.test(src), 'Esc closes the mode list');
ok(/\.team-dd \{[^}]*overscroll-behavior: contain;/.test(read('control-panel/styles.css')), 'the list CSS stops scroll chaining too');

// Mode filter, on the real Overwatch pool.
const veto = require('../backend/veto');
const pool = veto.mapPool('overwatch');
const modes = veto.VETO_META.overwatch.modes;
ok(pool.length > 20 && pool.every((p) => modes.includes(p.type)), 'every Overwatch map carries a mode from the game\'s mode list');
['Control', 'Hybrid', 'Escort', 'Push', 'Flashpoint', 'Clash'].forEach((m) => {
  const list = mpMapsForMode(pool, m, modes);
  ok(list.length && list.every((p) => p.type === m), m + ' shows only ' + m + ' maps');
  ok(list.length === pool.filter((p) => p.type === m).length, m + ' shows all of its maps');
});
ok(mpMapsForMode(pool, 'escort', modes).every((p) => p.type === 'Escort'), 'the mode match ignores case');
const all = mpMapsForMode(pool, '', modes);
ok(all.length === pool.length, 'no mode: every map');
const runs = all.map((p) => p.type).filter((t, i, a) => i === 0 || a[i - 1] !== t);
ok(JSON.stringify(runs) === JSON.stringify(modes.filter((m) => pool.some((p) => p.type === m))), 'no mode: one block per mode, in the game\'s order (' + runs.join(', ') + ')');
const ctrl = all.filter((p) => p.type === 'Control').map((p) => p.name);
ok(JSON.stringify(ctrl) === JSON.stringify(ctrl.slice().sort((a, b) => a.localeCompare(b))), 'A-Z inside a mode');
ok(mpMapsForMode(pool, 'Capture the Flag', modes).length === pool.length, 'a mode with no maps falls back to every map');

// Games without modes keep a plain A-Z list.
const cs = veto.mapPool('csgo');
const csList = mpMapsForMode(cs, '', []).map((p) => p.name);
ok(csList.length === cs.length && JSON.stringify(csList) === JSON.stringify(cs.map((p) => p.name).sort((a, b) => a.localeCompare(b))), 'a game with no modes: every map A-Z');

// The combo uses it, with the active game's mode order.
ok(/const modeOrder = mpModeOptions\(\);\s*const sorted = mpMapsForMode\(pool, '', modeOrder\);\s*const forMode = \(\) => mpMapsForMode\(pool, getMode \? getMode\(\) : '', modeOrder\);/.test(src), 'the map combo filters / groups through mpMapsForMode');

console.log('mappool-dropdown: all ' + pass + ' checks passed');
