// node test/brand-slot-removal.test.js
// applyBrandSlots (server.js): removing an image from the brand kit must take it off air. It used to
// stay: the removed image was in no kit any more, so it passed for a manual upload and was kept
// (producer: "I removed the replay background but it didn't work"). A real manual upload stays.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const m = src.match(/function applyBrandSlots\(\) \{[\s\S]*?\r?\n\}/);
ok(!!m, 'applyBrandSlots found');
const SKIN = 'data:image/png;base64,' + 'A'.repeat(400) + 'skin1';
const LOGO = 'data:image/png;base64,' + 'B'.repeat(300) + 'logo1';
const MANUAL = 'data:image/png;base64,' + 'C'.repeat(300) + 'manual';
let brand, kits;
const state = { overtime: { logo: null }, replay: { logo: null, outroLogo: null, skin: null }, scoreboardAd: { logo: null }, brandSlotValues: {} };
const run = new Function('state', 'activeBrand', 'getKits', 'var savedBrandKits; return function(){ savedBrandKits = getKits(); (' + m[0] + ')(); };')(state, () => brand, () => kits);
const spots = (o) => ({ overtime: null, replayGoal: null, replayOutro: null, scoreboard: null, ...o });

// The kit has a replay background and an overtime sponsor.
kits = [{ packages: [{ replaySkin: SKIN, sponsors: [{ logo: LOGO }] }] }];
brand = { replaySkin: SKIN, spots: spots({ overtime: LOGO }) };
run();
ok(state.replay.skin === SKIN && state.overtime.logo === LOGO, 'the kit fills the background and the overtime logo');

// The producer removes the background (and the sponsor) from the kit and saves.
kits = [{ packages: [{ replaySkin: null, sponsors: [] }] }];
brand = { replaySkin: null, spots: spots({}) };
run();
ok(state.replay.skin === null, 'a removed replay background comes off air');
ok(state.overtime.logo === null, 'a removed sponsor logo comes off air');

// A manual upload (not from any kit) is kept through later brand saves.
state.replay.skin = MANUAL; state.brandSlotValues.replaySkin = '';
run();
ok(state.replay.skin === MANUAL, 'a manual background stays when the kit has none');
brand = { replaySkin: SKIN, spots: spots({}) }; kits = [{ packages: [{ replaySkin: SKIN, sponsors: [] }] }];
run();
ok(state.replay.skin === SKIN, 'a kit background still replaces it when the kit has one');
console.log('brand-slot-removal: ' + pass + ' checks passed');
