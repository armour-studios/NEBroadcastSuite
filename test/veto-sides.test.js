// node test/veto-sides.test.js
// Map veto starting sides: which team starts on attack (T side in CS2) on each played map. The
// value is `atk: 'a' | 'b' | ''` on a veto map, written by the Map Pool editor (set_veto) and the
// guided board (veto_side), kept by the guided rebuild, and shown on the map pick overlay.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const server = read('server.js');
ok(/atk: \['a', 'b'\]\.includes\(m\.atk\) \? m\.atk : ''/.test(server), 'set_veto keeps a valid starting side and drops junk');
ok(/veto_side\(msg\)/.test(server), 'veto_side handler for the guided board');
ok(/\(action === 'pick' \|\| action === 'decider'\) && \['a', 'b'\]\.includes\(prev\.atk\)/.test(server), 'the guided rebuild keeps the side, only on played maps');

const panel = read('control-panel/app/02-graphics.js');
ok(/className = 'mp-atk'/.test(panel) && /score: \{ a: sa, b: sb \}, atk/.test(panel), 'Map Pool editor sends the side with each map');

// The overlay's chip builder, run on its own.
const html = read('overlay/mapscreen.html');
const m = html.match(/function buildSides\(atk, d\) \{[\s\S]*?\n {6}\}/);
ok(m, 'buildSides found');
const doc = { createElement: () => { const n = { children: [], style: { setProperty() {} }, textContent: '', appendChild(c) { this.children.push(c); } }; return n; } };
const buildSides = new Function('document', 'blue', 'orange', 'shortTag', 'return ' + m[0])(doc, { abbr: 'COE', color: '#c00' }, { abbr: 'BVU', color: '#fc0' }, (t) => t.abbr);
const text = (row) => row.children.map((c) => c.children.map((x) => x.textContent).join(' ')).join(' / ');
ok(text(buildSides('b', { veto: { game: 'valorant' } })) === 'BVU ATTACK / COE DEFENSE', 'Valorant: attack / defense');
ok(text(buildSides('a', { veto: { game: 'csgo' } })) === 'COE T SIDE / BVU CT SIDE', 'CS2: T side / CT side');
ok(text(buildSides('a', { veto: { game: 'overwatch' } })) === 'COE ATTACK / BVU DEFENSE', 'other games: attack / defense');
ok(/!completed && \(m\.action === 'pick' \|\| m\.action === 'decider'\)/.test(html), 'sides show only on maps still to be played');

console.log('veto-sides: all ' + pass + ' checks passed');
