// Player cams on the Rocket League HUDs, end to end: the real server, the real overlay offscreen and a
// fake Rocket League Stats API. Checks what is ON SCREEN: the spectated player's cam, switching,
// bots' shared "0" ids, name spelling, account ids, a player with no cam, edited links, the replay
// grid, cams off/on and LAN seats. Camera links are answered with a plain page (nothing goes online).
//   node_modules/electron/dist/electron scripts/sim-cams.js            React HUD (rl-hud.html)
//   WORLDS=1 node_modules/electron/dist/electron scripts/sim-cams.js   Worlds HUD (rl-worlds.html)
//   SHOTS=1 also saves cams-play.png / cams-replay.png / cams-worlds.png (SHOT_DIR, default the temp folder).
// Ports 3420-3429; never touches the producer's own app, OBS or the network.
'use strict';
const { app, BrowserWindow, session } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), net = require('net');
const ROOT = process.env.ROOT || path.join(__dirname, '..');
const HTTP = 3420, WSP = 3421, RLP = 3429;
process.env.NE_HTTP_PORT = String(HTTP); process.env.NE_WS_PORT = String(WSP); process.env.NE_RL_PORT = String(RLP);
process.env.NE_LAN_AGENT_HOST = '127.0.0.1'; process.env.NE_LAN_AGENT_PORT = '3425';
process.env.NE_GAME_RELAY_HOST = '127.0.0.1';
process.env.NE_USERDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ne-sim-cams-'));
app.setPath('userData', process.env.NE_USERDATA);
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 5 * 60 * 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = console.log.bind(console);

let rlSock = null;
net.createServer((s) => { rlSock = s; s.on('error', () => {}); s.on('close', () => { if (rlSock === s) rlSock = null; }); }).listen(RLP, '127.0.0.1');
function rl(Event, data) { if (rlSock) rlSock.write(JSON.stringify({ Event, Data: JSON.stringify(data || {}) })); }

let ROSTER = [['Alpha1', 0, 'Steam|1001|0'], ['Alpha2', 0, 'Steam|1002|0'], ['Alpha3', 0, 'Epic|abc3|0'], ['Bravo1', 1, 'Steam|2001|0'], ['Bravo2', 1, 'Unknown|0|0'], ['Bravo3', 1, 'Unknown|0|0']];
// Spectator feed: Boost is present only for the player the camera is on; Game.Target names them too.
let clock = 290;
function update(target, opts = {}) {
  clock = clock > 5 ? clock - 1 : 290;
  rl('UpdateState', {
    MatchGuid: 'cams-1',
    Players: ROSTER.map(([Name, TeamNum, PrimaryId], i) => Object.assign({ Name, PrimaryId, Shortcut: i + 1, TeamNum, Score: 100, Goals: 0, Shots: 1, Assists: 0, Saves: 0, Touches: 5, Demos: 0, Speed: 900, bOnGround: true },
      (opts.boostAll || Name === target) ? { Boost: 50, bBoosting: false, bSupersonic: false, bDemolished: false } : {})),
    Game: { Teams: [{ Name: 'ALPHA', TeamNum: 0, Score: 0 }, { Name: 'BRAVO', TeamNum: 1, Score: 0 }], TimeSeconds: clock, bOvertime: false, bReplay: !!opts.replay, bHasWinner: false, Winner: '',
      Ball: { Speed: 0, TeamNum: 255 }, Arena: 'Stadium_P', bHasTarget: !!(target && !opts.noTarget), Target: target && !opts.noTarget ? { Name: target, Shortcut: 1, TeamNum: 0 } : undefined }
  });
}

let ws = null; const appState = {};
function send(type, data) { ws.send(JSON.stringify({ type, data })); }
let win = null;
const ov = (js) => win.webContents.executeJavaScript(js).catch((e) => ({ err: e.message }));
async function waitFor(fn, ms = 4000, step = 100) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return Date.now() - t0; await sleep(step); } return -1; }
const results = [];
async function scenario(name, fn) {
  const checks = []; const check = (what, ok, detail) => checks.push({ what, ok: !!ok, detail });
  try { await fn(check); } catch (e) { checks.push({ what: 'ran', ok: false, detail: e.stack }); }
  const ok = checks.every((c) => c.ok); results.push(ok);
  out((ok ? 'PASS ' : 'FAIL ') + name);
  checks.filter((c) => !c.ok || process.env.VERBOSE).forEach((c) => out('   ' + (c.ok ? 'ok   ' : 'FAIL ') + c.what + (c.detail !== undefined ? '  -> ' + JSON.stringify(c.detail) : '')));
}
// What the HUD shows: the visible cam's id/src, whether the cam box is on and actually on screen.
const WORLDS = !!process.env.WORLDS;
const camView = () => WORLDS ? ov(`(function(){
  var cam=document.querySelector('#pl .cam'); if(!cam) return {missing:true};
  var names=${JSON.stringify(['Alpha1','Alpha2','Alpha3','Bravo1','Bravo2','Bravo3','NoCam'])};
  var key=function(s){ return String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\([^)]*\)/g,'').replace(/[\s_.\-]+/g,''); };
  var act=cam.querySelector('iframe.active'); var r=cam.getBoundingClientRect(); var cs=getComputedStyle(cam);
  var map=function(id){ var k=id.replace(/^wcam-/,''); var n=names.find(function(x){return x.toLowerCase()===k;}); return 'cam-'+(n||k); };
  var ar=act&&act.getBoundingClientRect();
  return { on: document.body.classList.contains('has-fc'), ids:[...cam.querySelectorAll('iframe')].map(f=>map(f.id)), active: act?map(act.id):null, src: act&&act.getAttribute('src'),
    box:[Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)], vis: cs.display!=='none'&&cs.visibility!=='hidden',
    actBox: ar?[Math.round(ar.width),Math.round(ar.height)]:null, actOpacity: act?getComputedStyle(act).opacity:null };
})()`) : ov(`(function(){
  var cam=document.getElementById('cam'); if(!cam) return {missing:true};
  var act=cam.querySelector('iframe.active'); var r=cam.getBoundingClientRect(); var cs=getComputedStyle(cam);
  var ar=act&&act.getBoundingClientRect();
  return { on: cam.classList.contains('on'), ids:[...cam.querySelectorAll('iframe')].map(f=>f.id), active: act&&act.id, src: act&&act.getAttribute('src'),
    box:[Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)], vis: cs.display!=='none'&&cs.visibility!=='hidden'&&+cs.opacity>0,
    actBox: ar?[Math.round(ar.width),Math.round(ar.height)]:null, actOpacity: act?getComputedStyle(act).opacity:null, spec: (window.currentState||{}).spectatedPlayer };
})()`);
const link = (n) => 'https://vdo.ninja/?view=' + n.toLowerCase() + '&solo&cleanoutput';

app.whenReady().then(async () => {
  const quiet = [console.log, console.warn, console.error];
  console.log = () => {}; console.warn = () => {}; console.error = () => {};
  const server = require(path.join(ROOT, 'server.js'));
  server.start(ROOT);
  for (let i = 0; i < 100; i++) { const ok = await new Promise((r) => http.get({ host: '127.0.0.1', port: HTTP, path: '/api/time' }, (res) => { res.resume(); r(res.statusCode === 200); }).on('error', () => r(false))); if (ok) break; await sleep(100); }
  const WS = require(path.join(ROOT, 'node_modules', 'ws'));
  ws = new WS('ws://127.0.0.1:' + WSP);
  await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
  ws.on('message', (raw) => { let m; try { m = JSON.parse(String(raw)); } catch (e) { return; } if ((m.type === 'full_state' || m.type === 'state_update') && m.data) Object.assign(appState, m.data); });
  send('set_active_game', { game: 'rocket-league' });
  send('set_facecams_enabled', { enabled: true });
  await waitFor(async () => !!rlSock, 8000);

  const ses = session.fromPartition('sim-cams');
  ses.protocol.interceptBufferProtocol('http', (req, cb) => {
    const u = new URL(req.url);
    if (!/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) return cb({ statusCode: 200, mimeType: 'text/html', data: Buffer.from('<html><body style="background:#0a0">cam</body></html>') });
    http.get({ host: '127.0.0.1', port: HTTP, path: u.pathname + u.search }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => {
        let body = Buffer.concat(chunks); const ct = String(res.headers['content-type'] || '');
        if (/html|javascript/.test(ct)) body = Buffer.from(String(body).replace(/:3001\b/g, ':' + WSP).replace(/:3000\b/g, ':' + HTTP));
        cb({ statusCode: res.statusCode, mimeType: ct.split(';')[0] || 'text/html', data: body });
      });
    }).on('error', () => cb({ statusCode: 502, data: Buffer.from('') }));
  });
  ses.protocol.interceptBufferProtocol('https', (req, cb) => cb({ statusCode: 200, mimeType: 'text/html', data: Buffer.from('<html><body style="background:#0a0">cam</body></html>') }));
  win = new BrowserWindow({ show: false, width: 1920, height: 1080, webPreferences: { offscreen: true, session: ses, backgroundThrottling: false } });
  const errs = [];
  win.webContents.on('console-message', (e) => { const p = e.params || e; if ((p.level === 'error' || p.level === 3) && !/net::ERR|favicon/.test(p.message)) errs.push(String(p.message).slice(0, 200)); });
  await win.loadURL('http://127.0.0.1:3000/' + (WORLDS ? 'rl-worlds.html' : 'rl-hud.html') + (process.env.HUDQ || ''));
  await sleep(2500);
  console.log = quiet[0];

  rl('MatchCreated', {}); rl('MatchInitialized', {});
  for (const [n] of ROSTER) send('save_facecam', { name: n, platform: '', platformId: '', link: link(n) });
  await waitFor(async () => (appState.facecams || []).length >= 6);

  await scenario('1. spectating a player shows their cam, on screen', async (check) => {
    for (let i = 0; i < 4; i++) { update('Alpha2'); await sleep(150); }
    const ok = await waitFor(async () => (await camView()).active === 'cam-Alpha2', 4000);
    const v = await camView();
    check('the spectated player\'s cam is the visible one', ok >= 0, v);
    check('its link is the saved one', v.src === link('Alpha2'), v.src);
    check('every player with a cam has one ready (no load on switch)', v.ids && v.ids.length === 6, v.ids);
    check('the cam box is on and actually on screen', v.on && v.vis && v.box[2] > 50 && v.box[3] > 30 && v.box[0] >= 0 && v.box[0] + v.box[2] <= 1920, v);
    if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOT_DIR || os.tmpdir(), WORLDS ? 'cams-worlds.png' : 'cams-play.png'), (await win.webContents.capturePage()).toPNG());
    check('the active cam fills its box', v.actBox && v.actBox[0] > 50 && v.actBox[1] > 30 && Number(v.actOpacity) > 0, [v.actBox, v.actOpacity]);
  });

  await scenario('2. switching the spectated player swaps the cam instantly, no reload', async (check) => {
    await ov(`(function(){ var f=document.getElementById(${JSON.stringify(WORLDS ? 'wcam-bravo1' : 'cam-Bravo1')}); if(f) f._mark=1; })()`);
    for (let i = 0; i < 3; i++) { update('Bravo1'); await sleep(120); }
    const t = await waitFor(async () => (await camView()).active === 'cam-Bravo1', 3000, 50);
    check('cam follows within a second', t >= 0 && t < 1000, t + 'ms');
    check('same iframe, not recreated (no reload flash)', await ov(`(document.getElementById(${JSON.stringify(WORLDS ? 'wcam-bravo1' : 'cam-Bravo1')})||{})._mark===1`));
  });

  await scenario('3. bots / hidden accounts (Unknown|0|0) each get their own cam, not the first', async (check) => {
    for (let i = 0; i < 3; i++) { update('Bravo3'); await sleep(120); }
    await waitFor(async () => (await camView()).active === 'cam-Bravo3', 3000);
    const v = await camView();
    check('Bravo3 shows Bravo3\'s cam (not Bravo2\'s shared 0 id)', v.active === 'cam-Bravo3' && v.src === link('Bravo3'), v);
  });

  await scenario('4. saved under a differently spelled name still matches', async (check) => {
    send('delete_facecam', { name: 'Alpha3' });
    send('save_facecam', { name: 'alpha 3', platform: '', platformId: '', link: link('Alpha3x') });
    await sleep(500);
    for (let i = 0; i < 3; i++) { update('Alpha3'); await sleep(120); }
    await waitFor(async () => (await camView()).src === link('Alpha3x'), 3000);
    const v = await camView();
    check('"alpha 3" matches in-game "Alpha3"', v.on && v.src === link('Alpha3x'), v);
  });

  await scenario('5. matched by account id even when the in-game name changed', async (check) => {
    send('save_facecam', { name: 'OldName', platform: 'steam', platformId: 'Steam|1001|0', link: link('ById') });
    await sleep(500);
    for (let i = 0; i < 3; i++) { update('Alpha1'); await sleep(120); }
    await waitFor(async () => (await camView()).active === 'cam-Alpha1', 3000);
    const v = await camView();
    check('id match wins (Steam 1001)', v.src === link('ById'), v);
    send('delete_facecam', { name: 'OldName' });
    await sleep(400);
  });

  await scenario('6. a player with no cam: the box goes off, nobody else\'s cam shows', async (check) => {
    ROSTER = ROSTER.concat([['NoCam', 0, 'Steam|9999|0']]);
    for (let i = 0; i < 3; i++) { update('NoCam'); await sleep(150); }
    await waitFor(async () => !(await camView()).on, 3000);
    const v = await camView();
    check('cam box off, no active cam', !v.on && !v.active, v);
    ROSTER = ROSTER.slice(0, 6);
  });

  await scenario('7. editing a link updates the cam in place', async (check) => {
    for (let i = 0; i < 3; i++) { update('Alpha2'); await sleep(120); }
    await waitFor(async () => (await camView()).active === 'cam-Alpha2', 3000);
    send('save_facecam', { name: 'Alpha2', platform: '', platformId: '', link: link('Alpha2new') });
    const t = await waitFor(async () => (await camView()).src === link('Alpha2new'), 3000);
    check('new link live within 3s', t >= 0, await camView());
  });

  if (!WORLDS) await scenario('8. replay: every cam in the replay grid, then back to the spectated cam', async (check) => {
    send('set_replay_cams', { enabled: true });
    await sleep(300);
    rl('GoalScored', { GoalSpeed: 90, GoalTime: 10, Scorer: { Name: 'Alpha1', Shortcut: 1, TeamNum: 0 } });
    rl('GoalReplayStart', {});
    for (let i = 0; i < 3; i++) { update('Alpha2', { replay: true }); await sleep(150); }
    const t = await waitFor(async () => (await ov(`document.querySelectorAll('#replay-cams .rc-cam iframe').length`)) >= 6, 4000);
    const grid = await ov(`(function(){ var w=document.getElementById('replay-cams'); var r=w&&w.getBoundingClientRect(); return { cells: w?w.querySelectorAll('.rc-cell').length:0, frames: w?w.querySelectorAll('.rc-cam iframe').length:0, vis: w?getComputedStyle(w).opacity:null, box: r?[r.width,r.height]:null }; })()`);
    if (process.env.SHOTS) { await sleep(3500); fs.writeFileSync(path.join(process.env.SHOT_DIR || os.tmpdir(), 'cams-replay.png'), (await win.webContents.capturePage()).toPNG()); }
    check('replay grid holds every cam', t >= 0, grid);
    rl('GoalReplayWillEnd', {}); await sleep(200); rl('GoalReplayEnd', {});
    for (let i = 0; i < 6; i++) { update('Alpha2'); await sleep(200); }
    const back = await waitFor(async () => { const v = await camView(); return v.active === 'cam-Alpha2' && v.ids.length >= 6; }, 5000);
    check('after the replay the cams are home and the spectated cam shows', back >= 0, await camView());
  });

  await scenario('9. spectated player found from Boost alone (no Game.Target)', async (check) => {
    for (let i = 0; i < 3; i++) { update('Bravo1', { noTarget: true }); await sleep(150); }
    const t = await waitFor(async () => (await camView()).active === 'cam-Bravo1', 3000);
    check('Bravo1 cam from the Boost field', t >= 0, await camView());
  });

  await scenario('10. cams turned off: nothing shows; back on: they return', async (check) => {
    send('set_facecams_enabled', { enabled: false });
    for (let i = 0; i < 3; i++) { update('Alpha2'); await sleep(150); }
    await waitFor(async () => !(await camView()).on, 3000);
    const v = await camView();
    check('no cam on screen when off', !v.on, v);
    send('set_facecams_enabled', { enabled: true });
    for (let i = 0; i < 4; i++) { update('Alpha2'); await sleep(150); }
    const t = await waitFor(async () => (await camView()).active === 'cam-Alpha2', 4000);
    check('back on: the cam returns', t >= 0, await camView());
  });

  if (!WORLDS) await scenario('11. LAN seat: seating a player gives them the seat cam', async (check) => {
    send('lan_seats_set', { enabled: true, perSide: 3 });
    await sleep(400);
    send('delete_facecam', { name: 'Bravo2' });
    await sleep(300);
    send('lan_seat_assign', { seatId: 'b2', name: 'Bravo2' });
    for (let i = 0; i < 3; i++) { update('Bravo2'); await sleep(150); }
    const t = await waitFor(async () => (await camView()).active === 'cam-Bravo2', 4000);
    const v = await camView();
    check('Bravo2 shows the seat b2 cam', t >= 0 && /seat_b2|b2/.test(String(v.src)), v);
  });

  if (errs.length) out('overlay console errors:\n  ' + [...new Set(errs)].slice(0, 8).join('\n  '));
  const ok = results.filter(Boolean).length;
  out('\n' + ok + '/' + results.length + ' scenarios passed');
  setTimeout(() => app.exit(ok === results.length ? 0 : 1), 300);
});
