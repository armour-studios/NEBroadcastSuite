#!/usr/bin/env node
/*
 * Downloads each game's cover art from start.gg, keyed by the `startggId` on the game's entry in
 * the GAMES registry (server.js). Run when a game is added or start.gg changes its art (needs
 * internet):
 *
 *     node scripts/download-startgg-game-art.js            # every game in GAME_IDS
 *     node scripts/download-startgg-game-art.js kof15      # just one
 *
 * Output: assets/games/covers/<game>.<jpg|png> (the registry's `cover` field points here).
 *
 * start.gg's videogame images are portrait box art (264x352), NOT transparent marks, so they are
 * covers only. They can't stand in for `logo`: every logo spot in the panel forces the mark white
 * (filter: brightness(0) invert(1)), which turns a JPG into a solid white rectangle.
 *
 * Videogame lookups need no token: the public api.start.gg endpoint wants one, the website's own
 * endpoint does not. Set STARTGG_TOKEN to use the official API instead.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const OUT_DIR = path.join(__dirname, '..', 'assets', 'games', 'covers');

// GAMES registry id -> start.gg videogame id (keep in step with `startggId` in server.js).
const GAME_IDS = {
  'kof15': 36963,        // The King of Fighters XV
  'fatal-fury': 73221,   // Fatal Fury: City of the Wolves
  'samsho': 3568,        // SAMURAI SHODOWN (2019)
  'garou': 10838         // Garou: Mark of the Wolves
};

const QUERY = 'query G($id: ID!) { videogame(id: $id) { id name images { type url width height } } }';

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

// 'primary-quality' is the un-recompressed upload; 'primary' is the fallback every game has.
function pickCover(images) {
  const list = Array.isArray(images) ? images : [];
  return list.find((i) => i.type === 'primary-quality') || list.find((i) => i.type === 'primary') || list[0] || null;
}

async function main() {
  const only = process.argv.slice(2);
  const ids = only.length ? only : Object.keys(GAME_IDS);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let failed = 0;
  for (const game of ids) {
    const sggId = GAME_IDS[game];
    if (!sggId) { console.error(`✗ ${game}: no start.gg id in GAME_IDS`); failed++; continue; }
    try {
      const vg = await videogame(sggId);
      const img = pickCover(vg.images);
      if (!img || !img.url) throw new Error('start.gg has no image for ' + vg.name);
      const res = await fetch(img.url, { headers: { 'User-Agent': 'ne-broadcast-suite' } });
      if (!res.ok) throw new Error('image HTTP ' + res.status);
      const ext = /png/i.test(res.headers.get('content-type') || '') ? 'png' : 'jpg';
      // Drop a stale copy in the other format so the registry never points at an old file.
      ['jpg', 'png'].filter((e) => e !== ext).forEach((e) => { try { fs.unlinkSync(path.join(OUT_DIR, game + '.' + e)); } catch (_) {} });
      const file = path.join(OUT_DIR, game + '.' + ext);
      fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      console.log(`✓ ${game}: ${vg.name} (${img.width}x${img.height}) -> assets/games/covers/${game}.${ext}`);
    } catch (e) {
      console.error(`✗ ${game}: ${e.message}`);
      failed++;
    }
  }
  if (failed) process.exitCode = 1;
}

main();
