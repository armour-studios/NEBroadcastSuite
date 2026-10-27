// node_modules/electron/dist/electron.exe scripts/measure-desk-holes.js
//
// Measures every desk overlay's transparent camera holes at 1920x1080 (?cams=off, no show data)
// from the real pages and compares them with the starting frames in obs/show-suite.js (live, the
// overlays report their holes and the app keeps the cameras on them). Run it after changing a desk
// overlay's layout: a hole a few pixels off shows as a seam or a cut-off face on stream.
// Exit code 1 when any frame is more than 2px off. Serves overlay/ itself. Close the app first:
// overlays connect to it on :3001 and would lay out with live show data instead.
'use strict';
const { app, BrowserWindow } = require('electron');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const SUITE = require('../obs/show-suite');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };
const PORT = 3297;

const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  for (const dir of ['overlay', '.']) {
    const f = path.join(ROOT, dir, u);
    if (f.startsWith(ROOT) && fs.existsSync(f) && !fs.statSync(f).isDirectory()) {
      res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream');
      return fs.createReadStream(f).pipe(res);
    }
  }
  res.statusCode = 404; res.end();
}).listen(PORT);

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, frame: false, enableLargerThanScreen: true, width: 1920, height: 1080, useContentSize: true, webPreferences: { offscreen: true } });
  w.setContentSize(1920, 1080);
  let bad = 0;
  for (const sc of SUITE.SCENES) {
    const framed = (sc.layers || []).filter((l) => l.frame);
    const overlay = (sc.layers || []).map((l) => SUITE.SOURCES[l.src]).find((s) => s && /cams=off/.test(s.url || ''));
    if (!framed.length || !overlay) continue;
    try { await w.loadURL('http://127.0.0.1:' + PORT + overlay.url); } catch (e) {}
    await new Promise((r) => setTimeout(r, 2500));
    const holes = await w.webContents.executeJavaScript("[].map.call(document.querySelectorAll('.cam-hole, .sp-cam-hole, .sp-player-hole'), function (h) { var r = h.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] : null; }).filter(Boolean)");
    if (!holes.length) { console.log('skip ' + sc.name + ': this overlay only draws camera cards once casters are seated'); continue; }
    framed.forEach((l, i) => {
      const m = holes[i], f = l.frame;
      const off = m ? Math.max(...f.map((v, k) => Math.abs(v - m[k]))) : Infinity;
      if (off > 2) bad++;
      console.log((off > 2 ? 'OFF ' : 'ok  ') + sc.name + ' ' + l.src + ' suite ' + JSON.stringify(f) + ' page ' + JSON.stringify(m || null));
    });
  }
  srv.close();
  console.log(bad ? bad + ' frame(s) off: update obs/show-suite.js' : 'every frame matches its overlay');
  app.exit(bad ? 1 : 0);
});
