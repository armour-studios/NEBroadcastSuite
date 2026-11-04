// Overlay sweep: boots server.js on spare ports with a temp userData, then opens every overlay page
// through an http interceptor that rewrites :3000/:3001 to the spare ports, so nothing reaches the
// producer's running app. Reports page errors, console errors and failed requests; exits 1 when any
// page has a problem (the nightly patrol runs it).
//   node_modules/electron/dist/electron scripts/sweep-overlays.js [page.html ...]
// Env: SWP (http port, default 3290), SEED (a module that fills the temp userData), SETTLE_MS.
const { app, BrowserWindow, session } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = process.env.ROOT || path.join(__dirname, '..'), HTTP = Number(process.env.SWP || 3290), WSP = HTTP + 1;
process.env.NE_HTTP_PORT = String(HTTP); process.env.NE_WS_PORT = String(WSP);
process.env.NE_LAN_AGENT_HOST = '127.0.0.1'; process.env.NE_LAN_AGENT_PORT = String(HTTP + 5);
const _ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ne-sweep-')); app.setPath('userData', _ud); if (process.env.SEED) require(process.env.SEED)(_ud);
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const only = process.argv.slice(2).filter((a) => a.endsWith('.html'));

function pages() {
  const out = [];
  const walk = (dir, rel) => fs.readdirSync(dir, { withFileTypes: true }).forEach((d) => {
    const r = rel ? rel + '/' + d.name : d.name;
    if (d.isDirectory()) { if (!['vendor', 'static', 'node_modules'].includes(d.name)) walk(path.join(dir, d.name), r); }
    else if (d.name.endsWith('.html')) out.push(r);
  });
  walk(path.join(ROOT, 'overlay'), '');
  return out.sort();
}

app.whenReady().then(async () => {
  require(path.join(ROOT, 'server.js')).start(ROOT);
  for (let i = 0; i < 40; i++) {
    const ok = await new Promise((r) => http.get({ host: '127.0.0.1', port: HTTP, path: '/api/time' }, (res) => { res.resume(); r(res.statusCode === 200); }).on('error', () => r(false)));
    if (ok) break; await sleep(500);
  }
  const ses = session.fromPartition('sweep');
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
  // Outside requests (CDNs, vdo.ninja) are blocked: offline like a locked-down OBS box.
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(http|ws):\/\/(127\.0\.0\.1|localhost)|^(data|blob|file|devtools):/.test(d.url) }));
  const list = only.length ? only : pages();
  let bad = 0;
  for (const p of list) {
    const win = new BrowserWindow({ show: false, width: 1920, height: 1080, webPreferences: { offscreen: true, session: ses, backgroundThrottling: false } });
    const errs = [];
    win.webContents.on('console-message', (e) => {
      const m = String(e.message || (e.params && e.params.message) || ''); const lv = e.level;
      if ((lv === 'error' || lv === 3) && !/net::ERR_BLOCKED|ERR_FAILED|favicon|vdo\.ninja|Failed to load resource/.test(m)) errs.push('console: ' + m.slice(0, 200));
    });
    win.webContents.on('render-process-gone', (_e, d) => errs.push('crashed: ' + d.reason));
    try { await win.loadURL('http://127.0.0.1:3000/' + p); } catch (e) { errs.push('load: ' + e.message); }
    await sleep(Number(process.env.SETTLE_MS || 2200));
    try {
      const pe = await win.webContents.executeJavaScript('JSON.stringify(window.__sweepErrs || [])');
      JSON.parse(pe).forEach((x) => errs.push(x));
    } catch (e) {}
    if (errs.length) { bad++; console.log('FAIL  ' + p); [...new Set(errs)].slice(0, 6).forEach((x) => console.log('        ' + x)); }
    else console.log('ok    ' + p);
    win.destroy();
  }
  console.log(list.length - bad + ' clean, ' + bad + ' with problems');
  app.exit(bad ? 1 : 0);
});
