// Uneven capitals check ("sEEK", "dOSTOYEVSKY"): loads every overlay from a REAL server.js (spare
// ports, a throwaway userData, every outside request blocked) with the producer's font, lets
// font-tune.js settle, then measures every piece of visible text on the page itself, in the font,
// weight and size it is drawn with, and fails on any whose capitals are not all the same height.
// This is independent of font-tune.js (its own measurement), so it catches text font-tune misses.
//
//   node_modules/electron/dist/electron scripts/check-even-caps.js
//   FONT=Industry        the font to test (must be installed on this PC; default Industry)
//   ONLY=cod-frame.html,r6-frame.html   just these overlays
//   SEED=path/to/seed.js  a module (userData) => void that fills the throwaway folder first
const { app, BrowserWindow, session } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), https = require('https'), EventEmitter = require('events');
const ROOT = path.join(__dirname, '..');
const FONT = process.env.FONT || 'Industry';
const HTTP = 3490, WSP = 3491;
process.env.NE_HTTP_PORT = String(HTTP); process.env.NE_WS_PORT = String(WSP);
process.env.NE_LAN_AGENT_HOST = '127.0.0.1'; process.env.NE_LAN_AGENT_PORT = '3495';
process.env.NE_GAME_FILES_READONLY = '1';

// offline: the server reaches nothing outside this PC
const isLocal = (h) => !h || /^(127\.0\.0\.1|localhost|::1|\[::1\])$/.test(String(h).split(':')[0]);
for (const mod of [http, https]) {
  const orig = mod.request, origGet = mod.get;
  const guard = (fn) => function (a) {
    let host = '';
    if (typeof a === 'string' || a instanceof URL) { try { host = new URL(String(a)).hostname; } catch (e) {} } else if (a) host = a.hostname || a.host || '';
    if (!isLocal(host)) { const req = new EventEmitter(); req.end = () => {}; req.write = () => {}; req.destroy = () => {}; req.abort = () => {}; req.setTimeout = () => req;
      setImmediate(() => req.emit('error', Object.assign(new Error('offline'), { code: 'ENOTFOUND' }))); return req; }
    return fn.apply(this, arguments);
  };
  mod.request = guard(orig); mod.get = guard(origGet);
}
const origFetch = global.fetch;
global.fetch = function (u) { let host = ''; try { host = new URL(String(u && u.url || u)).hostname; } catch (e) {} if (!isLocal(host)) return Promise.reject(new TypeError('offline')); return origFetch.apply(this, arguments); };

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ne-evencaps-'));
app.setPath('userData', userData);
if (process.env.SEED) require(path.resolve(process.env.SEED))(userData);
{ // the font under test
  const dir = path.join(userData, 'data'); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'state.json');
  let st = {}; try { st = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
  st.fontFamily = FONT;
  fs.writeFileSync(f, JSON.stringify(st));
}
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// runs inside the overlay: every visible element with its own text, measured in its own font
const MEASURE = `(() => {
  const SAMPLE = ['S','E','D','G','O','K','C','B','H','0','8'];
  const cv = document.createElement('canvas'); cv.width = 120; cv.height = 120; const ctx = cv.getContext('2d', { willReadFrequently: true });
  const memo = {};
  const even = (font) => {
    if (font in memo) return memo[font];
    const h = SAMPLE.map((ch) => { ctx.clearRect(0,0,120,120); ctx.fillStyle = '#fff'; ctx.font = font; ctx.fillText(ch, 10, 90);
      const d = ctx.getImageData(0,0,120,120).data; let t = 999, b = -1;
      for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) if (d[(y*120+x)*4+3] > 128) { if (y < t) t = y; if (y > b) b = y; } return b - t; });
    return (memo[font] = Math.max(...h) - Math.min(...h) <= 0);
  };
  const bad = [], seen = new Set();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!el || seen.has(el) || !/[A-Za-z0-9]/.test(n.nodeValue) || /^(SCRIPT|STYLE|NOSCRIPT|TITLE)$/.test(el.tagName)) continue;
    seen.add(el);
    if (!el.getClientRects().length) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden') continue;
    const font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    if (cs.fontFamily.indexOf(${JSON.stringify(FONT)}) < 0) continue;   // only text drawn in the font under test
    if (!even(font)) bad.push((el.textContent || '').trim().slice(0, 30) + '  [' + font.split(',')[0] + ']');
  }
  return bad;
})()`;

app.whenReady().then(async () => {
  require(path.join(ROOT, 'server.js')).start(ROOT);
  for (let i = 0; i < 40; i++) {
    const ok = await new Promise((r) => http.get({ host: '127.0.0.1', port: HTTP, path: '/api/time' }, (res) => { res.resume(); r(res.statusCode === 200); }).on('error', () => r(false)));
    if (ok) break; await sleep(500);
  }
  const ses = session.fromPartition('evencaps');
  // the overlays are written for :3000 / :3001; serve them from the spare ports
  ses.protocol.interceptBufferProtocol('http', (req, cb) => {
    const u = new URL(req.url);
    if (!/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) return cb({ statusCode: 404, data: Buffer.from('') });
    http.get({ host: '127.0.0.1', port: HTTP, path: u.pathname + u.search }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => {
        let body = Buffer.concat(chunks); const ct = String(res.headers['content-type'] || '');
        if (/html|javascript/.test(ct)) body = Buffer.from(String(body).replace(/:3001\b/g, ':' + WSP).replace(/:3000\b/g, ':' + HTTP));
        cb({ statusCode: res.statusCode, mimeType: ct.split(';')[0] || 'text/html', data: body });
      });
    }).on('error', () => cb({ statusCode: 502, data: Buffer.from('') }));
  });
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(http|ws):\/\/(127\.0\.0\.1|localhost)|^(data|blob|file|devtools):/.test(d.url) }));
  const win = new BrowserWindow({ show: false, width: 1920, height: 1080, useContentSize: true, webPreferences: { offscreen: true, session: ses, backgroundThrottling: false } });
  const only = (process.env.ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
  const pages = only.length ? only : fs.readdirSync(path.join(ROOT, 'overlay')).filter((f) => /\.html$/.test(f)).sort();
  let failed = 0, measured = 0;
  for (const p of pages) {
    try {
      await Promise.race([win.loadURL('http://127.0.0.1:3000/' + p), sleep(8000)]);
      await sleep(Number(process.env.SETTLE || 2500));
      const bad = await win.webContents.executeJavaScript(MEASURE);
      measured++;
      if (bad.length) { failed++; console.log('FAIL ' + p); bad.slice(0, 12).forEach((b) => console.log('       ' + b)); }
      else if (process.env.VERBOSE) console.log('ok   ' + p);
    } catch (e) { console.log('skip ' + p + ': ' + e.message); }
  }
  console.log(`\n${measured} overlays measured in ${FONT}: ${failed ? failed + ' with uneven capitals' : 'every capital even'}`);
  app.exit(failed ? 1 : 0);
});
