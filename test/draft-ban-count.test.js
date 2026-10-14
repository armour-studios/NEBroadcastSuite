// node test/draft-ban-count.test.js
// Pick / Ban "Bans per team": the order each count builds, the limits the panel offers, and that
// the panel has one set of draft settings (the Full board used to carry a second, competing set).
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const draft = require('../backend/draft');
const server = require('./lib/server-source').serverSource().replace(/\r\n/g, '\n');
const html = fs.readFileSync(path.join(root, 'control-panel', 'index.html'), 'utf8');
let pass = 0;
const ok = (cond, why) => { assert.ok(cond, why); pass++; };
const order = (g, n) => draft.buildDraft(g, n).map((s) => (s.teamIdx ? 'B' : 'A') + s.action[0]).join(' ');
const bans = (g, n, t) => draft.buildDraft(g, n).filter((s) => s.action === 'ban' && s.teamIdx === t).length;
const picks = (g, n) => draft.buildDraft(g, n).filter((s) => s.action === 'pick').length;

// No override = the game's own format.
ok(order('league', null) === order('league'), 'null keeps the LoL format');
ok(order('league', 5) === order('league'), 'the default count keeps the LoL format');

// Fewer bans drop each team's LAST bans; picks are untouched.
ok(bans('league', 3, 0) === 3 && bans('league', 3, 1) === 3, 'LoL 3 bans each');
ok(order('league', 3).startsWith('Ab Bb Ab Bb Ab Bb Ap'), 'LoL 3 bans: the opening ban phase stays');
ok(picks('league', 3) === 10, 'LoL keeps 10 picks');
ok(order('league', 0) === 'Ap Bp Bp Ap Ap Bp Bp Ap Ap Bp', 'LoL 0 bans = picks only');

// More bans add alternating pairs before the first pick.
ok(bans('league', 7, 0) === 7 && bans('league', 7, 1) === 7, 'LoL 7 bans each');
ok(order('league', 7).startsWith('Ab Bb Ab Bb Ab Bb Ab Bb Ab Bb Ap'), 'LoL extra bans sit before the first pick');
ok(bans('dota2', 8, 0) === 8 && bans('dota2', 8, 1) === 8, 'Dota 8 bans each');

// Ban-only games rebuild their order.
ok(order('overwatch', 1) === 'Ab Bb', 'OW 1 per team');
ok(order('overwatch', 2) === 'Ab Bb Bb Ab', 'OW 2 per team keeps the snake');
ok(order('overwatch', 5) === 'Ab Bb Bb Ab', 'OW is capped at 2 per team (two HUD slots per side)');
ok(order('marvel-rivals', 3) === 'Ab Bb Ab Bb Ab Bb', 'Marvel Rivals 3 per team alternates');
ok(order('marvel-rivals', 0) === 'Ab Bb', 'a ban-only game keeps at least one ban each');

// Limits for the panel's picker.
const lim = draft.banLimits();
ok(lim.league.def === 5 && lim.league.min === 0 && lim.league.max === 8, 'LoL limits');
ok(lim.overwatch.def === 1 && lim.overwatch.max === 2, 'OW limits (default one ban per team)');
ok(lim['marvel-rivals'].min === 1, 'ban-only games start at 1');

// Server: live client boards (LoL champ select, Dota GSI) keep the real order; no LoL fallback.
ok(/draftStart\(\{ game: 'dota2', teamStart, standard: true \}\)/.test(server), 'Dota GSI uses the standard order');
ok(/draftStart\(\{ game: 'league'.*standard: true \}\)/.test(server), 'LoL champ select uses the standard order');
ok(!/hasDraft\(state\.activeGame\) \? state\.activeGame : 'league'/.test(server), 'no silent fallback to a LoL board');
ok(/draftBanLimits: draftData\.banLimits\(\)/.test(server), 'limits reach the panel');
ok(/draftLook: \{[^\n]*banCounts:/.test(server) && /dl\.banCounts[\s\S]{0,300}clampBans/.test(server), 'bans per team survive a restart (saved + clamped on load)');

// Panel: one set of draft settings (the front card). The Full board has no game / goes-first / start.
ok(html.includes('id="draft-front-bans"'), 'Bans per team picker on the card');
ok(!html.includes('id="draft-game"') && !html.includes('id="draft-start"') && !html.includes('id="btn-draft-start"'),
  'Full board carries no second game / goes-first / start controls');

console.log('draft-ban-count: all ' + pass + ' checks passed');
