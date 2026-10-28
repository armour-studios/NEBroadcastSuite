#!/usr/bin/env node
/*
 * Downloads fighting-game character art from start.gg for the games start.gg has it for, and adds
 * those games to the hero/character lists. Needs internet. Run it under Electron so the art is
 * resized (start.gg serves 512px renders, ~300 KB each); plain Node saves them full size:
 *
 *     node_modules/electron/dist/electron scripts/download-startgg-characters.js           # every game below
 *     node_modules/electron/dist/electron scripts/download-startgg-characters.js sf6 tekken8
 *
 * Output:
 *   assets/heroes/<game>/<slug>.png   transparent character renders, 256px
 *   control-panel/heroes-data.js      the game's entry in HEROES_BY_GAME ({ n, img }); every other
 *                                     game's entry is kept as it is
 *
 * What start.gg has (checked 2026-10): character art for the games below. It has NO map / stage
 * images (a stage is only an id and a name), and no characters at all for the team games
 * (Valorant, Overwatch, Marvel Rivals, CS2, Rainbow Six, Apex): their art comes from
 * scripts/download-heroes.js and the per-game scripts.
 *
 * start.gg's public API wants a token; the website's own endpoint does not, so this needs none.
 * Set STARTGG_TOKEN to use the official API instead.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const HERO_DIR = path.join(__dirname, '..', 'assets', 'heroes');
const DATA_OUT = path.join(__dirname, '..', 'control-panel', 'heroes-data.js');
const SIZE = 256;

// GAMES registry id -> start.gg videogame id.
const GAME_IDS = {
  tekken8: 49783,          // TEKKEN 8
  sf6: 43868,              // Street Fighter 6
  ggstrive: 33945,         // Guilty Gear: Strive
  '2xko': 64423,           // 2XKO
  'marvel-tokon': 107706,  // Marvel Tokon: Fighting Souls
  'fatal-fury': 73221      // Fatal Fury: City of the Wolves
};

const QUERY = 'query C($id: ID!) { videogame(id: $id) { id name characters { id name images { type url width height } } } }';

// Same slug rule as scripts/download-heroes.js, so a name always maps to the same file.
const slug = (s) => String(s).toLowerCase().replace(/[''.:]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function videogame(id) {
  const token = process.env.STARTGG_TOKEN;
  const res = await fetch(token ? 'https://api.start.gg/gql/alpha' : 'https://www.start.gg/api/-/gql', {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json', 'User-Agent': 'ne-broadcast-suite', 'client-version': '20' },
      token ? { Authorization: 'Bearer ' + token } : {}),
    body: JSON.stringify({ query: QUERY, variables: { id } })
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const body = await res.json();
  if (body.errors && body.errors.length) throw new Error(body.errors[0].message);
  if (!body.data || !body.data.videogame) throw new Error('no videogame ' + id);
  return body.data.videogame;
}

// 'icon' is the character render; 'stockIcon' is the fallback (some games only fill one).
function pickArt(images) {
  const list = Array.isArray(images) ? images : [];
  return list.find((i) => i.type === 'icon') || list.find((i) => i.type === 'stockIcon') || list[0] || null;
}

// Under Electron: resize with nativeImage. Under plain Node: keep the original.
let nativeImage = null;
try { const e = require('electron'); if (e && typeof e === 'object' && e.nativeImage) nativeImage = e.nativeImage; } catch (e) {}
function shrink(buf) {
  if (!nativeImage) return buf;
  const img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return buf;
  const { width, height } = img.getSize();
  if (width <= SIZE && height <= SIZE) return buf;
  const scale = SIZE / Math.max(width, height);
  return img.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'best' }).toPNG();
}

async function download(game, id) {
  const vg = await videogame(id);
  const dir = path.join(HERO_DIR, game);
  fs.mkdirSync(dir, { recursive: true });
  const list = [];
  for (const c of (vg.characters || [])) {
    if (!c || !c.name) continue;
    // Plain text only: start.gg spells Guilty Gear's "Asuka R#" with the music sharp sign, which
    // test/no-emoji.test.js (rightly) flags in anything the panel shows.
    c.name = String(c.name).replace(/\u266F/g, '#').trim();
    const s = slug(c.name);
    const art = pickArt(c.images);
    let ok = false;
    if (art && art.url) {
      try {
        const res = await fetch(art.url, { headers: { 'User-Agent': 'ne-broadcast-suite' } });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        fs.writeFileSync(path.join(dir, s + '.png'), shrink(Buffer.from(await res.arrayBuffer())));
        ok = true;
      } catch (e) { console.log('   ' + c.name + ': ' + e.message); }
    }
    list.push(ok ? { n: c.name, img: s } : { n: c.name });
  }
  list.sort((a, b) => a.n.localeCompare(b.n));
  return { name: vg.name, list };
}

function writeHeroes(updates) {
  let games = {};
  try { delete require.cache[require.resolve(DATA_OUT)]; games = require(DATA_OUT).HEROES_BY_GAME || {}; } catch (e) {}
  Object.assign(games, updates);
  const banner = '/* GENERATED by scripts/download-heroes.js and scripts/download-startgg-characters.js — do not edit by hand.\n'
    + ' * Per-game hero/agent/operator lists for the roster hero picker. Items: { n: name, img?: slug }.\n'
    + ' * Images live at assets/heroes/<game>/<slug>.png. Re-run the scripts to refresh. */\n';
  const body = 'const HEROES_BY_GAME = ' + JSON.stringify(games, null, 0) + ';\n'
    + "if (typeof module !== 'undefined' && module.exports) { module.exports = { HEROES_BY_GAME }; }\n";
  fs.writeFileSync(DATA_OUT, banner + body, 'utf8');
}

async function main() {
  const args = process.argv.slice(2).filter((a) => !a.startsWith('-') && !a.endsWith('.js') && GAME_IDS[a]);
  const want = args.length ? args : Object.keys(GAME_IDS);
  if (!nativeImage) console.log('Not running under Electron: saving start.gg art full size (512px).');
  const updates = {};
  let failed = 0;
  for (const game of want) {
    process.stdout.write('Fetching ' + game + '... ');
    try {
      const r = await download(game, GAME_IDS[game]);
      updates[game] = r.list;
      console.log(r.name + ': ' + r.list.length + ' characters (' + r.list.filter((x) => x.img).length + ' images)');
    } catch (e) { failed++; console.log('FAILED: ' + e.message); }
  }
  if (Object.keys(updates).length) writeHeroes(updates);
  console.log('\nUpdated ' + DATA_OUT + ' (' + Object.keys(updates).join(', ') + ').');
  return failed;
}

// Electron: wait for ready (nativeImage needs it), then quit. Node: just run.
let electronApp = null;
try { const e = require('electron'); if (e && typeof e === 'object' && e.app) electronApp = e.app; } catch (e) {}
if (electronApp) {
  electronApp.whenReady().then(main).then((f) => electronApp.exit(f ? 1 : 0), (e) => { console.error(e); electronApp.exit(1); });
} else {
  main().then((f) => process.exit(f ? 1 : 0), (e) => { console.error(e); process.exit(1); });
}
