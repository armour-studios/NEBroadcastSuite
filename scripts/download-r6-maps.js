/**
 * Download Rainbow Six Siege map art into assets/rainbow6/maps/<id>.jpg (1000x563, the size the
 * Valorant map art uses), for the Map Pool / veto cards and the Rainbow Six frame's map tiles.
 *
 * Source: Liquipedia Commons ("R6S map <name>" files, Ubisoft's official map art). Liquipedia asks
 * API users for a descriptive User-Agent and at most one request every two seconds, so this goes
 * slowly on purpose. The ids match backend/veto.js POOLS.rainbow6.
 *
 * Run with Electron (it resizes with nativeImage, no extra packages):
 *   node_modules/electron/dist/electron scripts/download-r6-maps.js
 */
const { app, nativeImage } = require('electron');
const https = require('https');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'assets', 'rainbow6', 'maps');
const UA = 'BroadcastStudio-asset-fetch/1.0 (map art for a local broadcast overlay app)';
// map id -> Liquipedia Commons file (the current version of the map where a rework replaced it)
const MAPS = {
  bank: 'R6S_map_bank.jpg',
  border: 'R6S_map_border_Rework.jpg',
  chalet: 'R6S_map_chalet.jpg',
  clubhouse: 'R6S_map_clubhouse.jpg',
  consulate: 'R6S_map_consulate.jpg',
  kafe: 'R6S_map_kafe.jpg',
  lair: 'R6S_map_Lair_loading.jpeg',
  labs: 'R6S_map_Nighthaven_Labs.jpg',
  skyscraper: 'R6S_map_skyscraper.jpg',
  oregon: 'R6S_map_oregon.jpg',
  villa: 'R6S_map_villa.jpg',
  coastline: 'R6S_map_coastline.jpg',
  outback: 'R6S_map_outback.jpg',
  themepark: 'R6S_map_Theme_Park_rework.jpg',
  fortress: 'R6S_map_fortress.jpg',
  kanal: 'R6S_map_kanal.jpg',
  favela: 'R6S_map_favela_Rework.jpg',
  hereford: 'R6S_map_hereford.jpg',
  house: 'R6S_map_house.jpg',
  yacht: 'R6S_map_yacht.jpg',
};
const W = 1000, H = 563;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function get(url, redirects = 3) {
  return new Promise((resolve, reject) => {
    // Liquipedia's API refuses requests that don't accept gzip (HTTP 406)
    https.get(url, { headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects) { res.resume(); return resolve(get(new URL(res.headers.location, url).href, redirects - 1)); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode + ' ' + url)); }
      const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => { const b = Buffer.concat(chunks); resolve(res.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(b) : b); });
    }).on('error', reject);
  });
}
// cover-crop to 16:9, then scale to W x H
function fit(buf) {
  const img = nativeImage.createFromBuffer(buf);
  const { width: w, height: h } = img.getSize();
  if (!w || !h) throw new Error('not an image');
  const want = W / H;
  const crop = w / h > want ? { x: Math.round((w - h * want) / 2), y: 0, width: Math.round(h * want), height: h }
                            : { x: 0, y: Math.round((h - w / want) / 2), width: w, height: Math.round(w / want) };
  return img.crop(crop).resize({ width: W, height: H, quality: 'best' }).toJPEG(84);
}

app.whenReady().then(main).catch((e) => { console.error(e.message); app.exit(1); });
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const titles = Object.values(MAPS).map((f) => 'File:' + f).join('|');
  const api = 'https://liquipedia.net/commons/api.php?action=query&prop=imageinfo&iiprop=url&format=json&titles=' + encodeURIComponent(titles);
  const info = JSON.parse(String(await get(api)));
  const urlOf = {};
  Object.values(info.query.pages).forEach((p) => { if (p.imageinfo && p.imageinfo[0]) urlOf[p.title.replace(/^File:/, '').replace(/ /g, '_')] = p.imageinfo[0].url; });
  let ok = 0;
  for (const [id, file] of Object.entries(MAPS)) {
    await sleep(2100);
    try {
      const url = urlOf[file];
      if (!url) throw new Error('not on Liquipedia Commons');
      fs.writeFileSync(path.join(OUT, id + '.jpg'), fit(await get(url)));
      ok++; console.log('ok   ' + id);
    } catch (e) { console.log('FAIL ' + id + ': ' + e.message); }
  }
  console.log(ok + ' / ' + Object.keys(MAPS).length + ' maps saved to ' + OUT);
  app.exit(0);
}
