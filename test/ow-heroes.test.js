// node test/ow-heroes.test.js
// Overwatch heroes (GitHub #2, "overwatch — missing characters"): every hero on the live roster is
// in the panel's hero picker, the Pick / Ban roster (with a role) and the overlays' role table,
// each has a portrait, and the overlays resolve every way a hero name arrives to that portrait.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };

// The roster on overwatch.blizzard.com/en-us/heroes, checked 2026-11-14.
const LIVE = ['Ana', 'Anran', 'Ashe', 'Baptiste', 'Bastion', 'Brigitte', 'Cassidy', 'D.Mon', 'D.Va', 'Doctrine',
  'Domina', 'Doomfist', 'Echo', 'Emre', 'Freja', 'Genji', 'Hanzo', 'Hazard', 'Illari', 'Jetpack Cat',
  'Junker Queen', 'Junkrat', 'Juno', 'Kiriko', 'Lifeweaver', 'Lúcio', 'Mauga', 'Mei', 'Mercy', 'Mizuki', 'Moira',
  'Orisa', 'Pharah', 'Ramattra', 'Reaper', 'Reinhardt', 'Roadhog', 'Shion', 'Sierra', 'Sigma', 'Sojourn',
  'Soldier: 76', 'Sombra', 'Symmetra', 'Torbjörn', 'Tracer', 'Vendetta', 'Venture', 'Widowmaker', 'Winston',
  'Wrecking Ball', 'Wuyang', 'Zarya', 'Zenyatta'];

// SceneBase.owHeroSlug + its id table, lifted out of scene-base.js (the file itself needs a browser).
const sb = read('overlay/scene-base.js');
const idsSrc = sb.match(/const OW_HERO_IDS = [\s\S]*?\];\n\s*const OW_HERO_BY_KEY = \{\};\n\s*OW_HERO_IDS\.forEach[^\n]*\n/);
const fnSrc = sb.match(/owHeroSlug\(name\) \{[\s\S]*?\n {4}\},/);
ok(idsSrc && fnSrc, 'scene-base.js has OW_HERO_IDS and owHeroSlug');
const { OW_HERO_IDS, slug } = new Function(idsSrc[0] + 'const o = { ' + fnSrc[0] + ' }; return { OW_HERO_IDS, slug: (n) => o.owHeroSlug(n) };')();

const portraits = fs.readdirSync(path.join(ROOT, 'assets/overwatch/heroes')).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)).sort();
ok(JSON.stringify(OW_HERO_IDS.slice().sort()) === JSON.stringify(portraits), 'OW_HERO_IDS lists exactly the portraits in assets/overwatch/heroes');

// Every live hero: a portrait the overlays find, from the display name and from Overwolf's caps.
LIVE.forEach((n) => {
  const id = slug(n);
  ok(portraits.includes(id), n + ' resolves to a portrait (' + id + ')');
  const caps = n.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  ok(slug(caps) === id, n + ' as "' + caps + '" resolves the same');
  ok(slug(caps.replace(/[^A-Z0-9]/g, '')) === id, n + ' run together resolves the same');
});
ok(slug('D.Va') === 'dva' && slug('d-va') === 'dva', 'D.Va is dva, not d-va');
ok(slug('Lúcio') === 'lucio' && slug('Torbjörn') === 'torbjorn', 'accents fold');
ok(slug('') === '' && slug(null) === '', 'no name, no portrait');
ok(slug('New Hero') === 'new-hero', 'a hero not in the table still gets the display-name slug');

// Pick / Ban roster: every live hero, each with a role.
const draft = require('../backend/draft');
const roster = draft.ROSTERS.overwatch;
LIVE.forEach((n) => {
  const h = roster.find((r) => r.name === n);
  ok(h, n + ' is on the Pick / Ban roster');
  ok(h && ['Tank', 'Damage', 'Support'].includes(h.role), n + ' has a role on the Pick / Ban roster');
});

// The Overwatch overlay's role table covers every portrait.
const roles = read('overlay/overwatch.html').match(/const HERO_ROLES = \{([\s\S]*?)\};/);
ok(roles, 'overwatch.html has HERO_ROLES');
portraits.forEach((id) => ok(new RegExp("(^|[,\\s{])'?" + id + "'?:'(tank|damage|support)'").test(roles[1]), id + ' has a role in overwatch.html'));

// The panel's hero picker: every live hero, each with an image file.
const { HEROES_BY_GAME } = require('../control-panel/heroes-data.js');
const picker = HEROES_BY_GAME.overwatch;
LIVE.forEach((n) => {
  const h = picker.find((x) => x.n === n);
  ok(h, n + ' is in the panel hero picker');
  ok(h && h.img && fs.existsSync(path.join(ROOT, 'assets/heroes/overwatch', h.img + '.png')), n + ' has picker art');
});

// The three overlays share the one resolver, and a missing portrait keeps the HUD row's grid cell.
['overlay/overwatch.html', 'overlay/ow-hud.html', 'overlay/mapscreen.html'].forEach((f) =>
  ok(/function heroSlug\(n\)\s*\{\s*return SceneBase\.owHeroSlug\(n\);\s*\}/.test(read(f)), f + ' uses SceneBase.owHeroSlug'));
ok(/class="hero-box/.test(read('overlay/ow-hud.html')), 'ow-hud keeps a tile with the initial when a portrait is missing');

console.log('ow-heroes: all ' + pass + ' checks passed');
