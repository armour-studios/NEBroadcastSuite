// Rocket League gameplay simulator — what is on SCREEN through a real series, not what the code says.
//   Run:  node_modules/electron/dist/electron scripts/sim-rl.js   (unset ELECTRON_RUN_AS_NODE first)
//
// Boots the real server (temp userData, spare ports, NE_RL_PORT -> a fake Rocket League Stats API
// this script hosts), loads the real overlay/rl-hud.html in an offscreen window wired to that
// server, then plays scripted event sequences the way Rocket League sends them and checks the
// post-game scoreboard on the overlay: does it appear, hold, and clear at the right moment, and do
// the series score and game number come out right. Each scenario prints PASS / FAIL with timings.
// Never touches OBS, Twitch or the producer's own app (its ports are 3400-3409).
'use strict';
const { app, BrowserWindow, session } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), net = require('net');

const ROOT = path.join(__dirname, '..');
const HTTP = 3400, WSP = 3401, RLP = 3409;
process.env.NE_HTTP_PORT = String(HTTP); process.env.NE_WS_PORT = String(WSP); process.env.NE_RL_PORT = String(RLP);
process.env.NE_LAN_AGENT_HOST = '127.0.0.1'; process.env.NE_LAN_AGENT_PORT = '3405';
process.env.NE_GAME_RELAY_HOST = '127.0.0.1';
process.env.NE_USERDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ne-sim-rl-'));
app.setPath('userData', process.env.NE_USERDATA);
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, Number(process.env.MAXMS || 15 * 60 * 1000));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = process.env.VERBOSE ? null : [console.log, console.warn, console.error];
function say(...a) { (quiet ? quiet[0] : console.log)(...a); }

// ── Fake Rocket League Stats API (RL is the TCP server; the app connects to it) ────────────────────
let rlSock = null;
const rlServer = net.createServer((s) => { rlSock = s; s.on('error', () => {}); s.on('close', () => { if (rlSock === s) rlSock = null; }); });
rlServer.listen(RLP, '127.0.0.1');
function rl(Event, data) {
  if (!rlSock) throw new Error('Rocket League not connected');
  rlSock.write(JSON.stringify({ Event, Data: JSON.stringify(data || {}) }));
}
const ROSTER = [
  ['Alpha1', 0], ['Alpha2', 0], ['Alpha3', 0], ['Bravo1', 1], ['Bravo2', 1], ['Bravo3', 1]
];
function players(fresh, goals) {
  return ROSTER.map(([Name, TeamNum], i) => ({
    Name, PrimaryId: 'Steam|' + (1000 + i) + '|0', Shortcut: i + 1, TeamNum,
    Score: fresh ? 0 : 100 + i * 37, Goals: fresh ? 0 : (goals && goals[Name]) || 0, Shots: fresh ? 0 : 2, Assists: 0, Saves: fresh ? 0 : 1,
    Touches: fresh ? 0 : 20, Demos: 0, Boost: 33, Speed: 1000, bBoosting: false, bOnGround: true, bDemolished: false, bSupersonic: false
  }));
}
function update(t, blue, orange, opts = {}) {
  rl('UpdateState', {
    MatchGuid: opts.guid || 'match-1',
    Players: players(opts.fresh, opts.goals),
    Game: {
      Teams: [{ Name: 'ALPHA', TeamNum: 0, Score: blue }, { Name: 'BRAVO', TeamNum: 1, Score: orange }],
      TimeSeconds: t, bOvertime: !!opts.ot, bReplay: !!opts.replay, bHasWinner: !!opts.winner, Winner: opts.winner || '',
      Ball: { Speed: 0, TeamNum: 255 }, Arena: 'Stadium_P', bHasTarget: false
    }
  });
}

// ── App side: the real server + the real overlay ───────────────────────────────────────────────────
let ws = null;
const appState = {};
const msgs = [];
function send(type, data) { ws.send(JSON.stringify({ type, data })); }
async function overlay(js) { return win.webContents.executeJavaScript(js).catch((e) => ({ err: e.message })); }
// On screen: the post-game board is shown when #sb is not hidden.
const boardUp = () => overlay(`!document.getElementById('sb').classList.contains('hidden')`);
async function waitFor(fn, ms, step = 100) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return Date.now() - t0; await sleep(step); } return -1; }
let win = null;

const results = [];
async function scenario(name, fn) {
  if (ONLY.length && !ONLY.some((o) => name.toLowerCase().includes(o.toLowerCase()))) return;
  const checks = [];
  const check = (what, ok, detail) => checks.push({ what, ok: !!ok, detail });
  const t0 = Date.now();
  try { await fn(check); } catch (e) { checks.push({ what: 'scenario ran', ok: false, detail: e.message }); }
  const ok = checks.every((c) => c.ok);
  results.push({ name, ok, checks, secs: Math.round((Date.now() - t0) / 100) / 10 });
  say((ok ? 'PASS ' : 'FAIL ') + name + '  (' + results[results.length - 1].secs + 's)');
  checks.filter((c) => !c.ok || process.env.VERBOSE).forEach((c) => say('   ' + (c.ok ? 'ok   ' : 'FAIL ') + c.what + (c.detail !== undefined ? '  -> ' + JSON.stringify(c.detail) : '')));
}

// One full game: kickoff, a goal with its replay, the end. winner 'blue' | 'orange'.
async function playGame(n, winner, opts = {}) {
  if (!opts.noCreate) { rl('MatchCreated', {}); rl('MatchInitialized', {}); }
  if (opts.lobbyFresh !== false) for (let i = 0; i < 3; i++) { update(300, 0, 0, { fresh: true, guid: 'g' + n }); await sleep(120); }
  if (!opts.noKickoff) { rl('CountdownBegin', {}); await sleep(150); rl('RoundStarted', {}); }
  for (let t = 299; t > 296; t--) { update(t, 0, 0, { guid: 'g' + n }); await sleep(80); }
  const b = winner === 'blue' ? 1 : 0, o = winner === 'orange' ? 1 : 0;
  const scorer = winner === 'blue' ? 'Alpha1' : 'Bravo1';
  rl('GoalScored', { GoalSpeed: 90, GoalTime: 10, Scorer: { Name: scorer, Shortcut: 1, TeamNum: winner === 'blue' ? 0 : 1 } });
  update(250, b, o, { guid: 'g' + n, goals: { [scorer]: 1 } });
  if (opts.endInReplay) {
    rl('GoalReplayStart', {}); update(250, b, o, { replay: true, guid: 'g' + n });
    await sleep(300);
    rl('MatchEnded', { WinnerTeamNum: winner === 'blue' ? 0 : 1 });
    update(0, b, o, { replay: true, winner: winner === 'blue' ? 'ALPHA' : 'BRAVO', guid: 'g' + n });
    await sleep(1200);
    rl('GoalReplayWillEnd', {}); await sleep(200); rl('GoalReplayEnd', {});
  } else {
    rl('GoalReplayStart', {}); await sleep(250); rl('GoalReplayWillEnd', {}); await sleep(100); rl('GoalReplayEnd', {});
    for (let t = 30; t >= 0; t -= 10) { update(t, b, o, { guid: 'g' + n }); await sleep(60); }
    rl('MatchEnded', { WinnerTeamNum: winner === 'blue' ? 0 : 1 });
  }
  update(0, b, o, { winner: winner === 'blue' ? 'ALPHA' : 'BRAVO', guid: 'g' + n });
  rl('PodiumStart', {});
}

async function resetSeries() {
  send('reset_series', {});
  await waitFor(async () => appState.series && appState.series.blue === 0 && appState.series.orange === 0, 3000);
}

app.whenReady().then(async () => {
  if (quiet) { console.log = () => {}; console.warn = () => {}; console.error = () => {}; }
  const server = require(path.join(ROOT, 'server.js'));
  server.start(ROOT);
  for (let i = 0; i < 100; i++) { const ok = await new Promise((r) => http.get({ host: '127.0.0.1', port: HTTP, path: '/api/time' }, (res) => { res.resume(); r(res.statusCode === 200); }).on('error', () => r(false))); if (ok) break; await sleep(100); }

  const WS = require('ws');
  ws = new WS('ws://127.0.0.1:' + WSP);
  await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
  ws.on('message', (raw) => { let m; try { m = JSON.parse(String(raw)); } catch (e) { return; } if ((m.type === 'full_state' || m.type === 'state_update') && m.data) Object.assign(appState, m.data); else msgs.push(m); });
  send('set_active_game', { game: 'rocket-league' });
  send('set_best_of', { value: 5 });
  send('set_team', { side: 'blue', name: 'ALPHA' });
  send('set_team', { side: 'orange', name: 'BRAVO' });
  if ((await waitFor(async () => !!rlSock, 8000)) < 0) { say('FAIL the app never connected to the simulated Stats API'); app.exit(1); return; }

  // The overlay, as OBS loads it, pointed at this server.
  const ses = session.fromPartition('sim-rl');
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
  win = new BrowserWindow({ show: false, width: 1920, height: 1080, webPreferences: { offscreen: true, session: ses, backgroundThrottling: false } });
  const overlayErrors = [];
  win.webContents.on('console-message', (e) => { const p = e.params || e; if ((p.level === 'error' || p.level === 3) && !/net::ERR|favicon/.test(p.message)) overlayErrors.push(String(p.message).slice(0, 160)); });
  await win.loadURL('http://127.0.0.1:3000/rl-hud.html');
  await sleep(2500);

  // ── Scenarios ────────────────────────────────────────────────────────────────────────────────
  await scenario('1. normal game end: board shows, next match created clears it', async (check) => {
    await resetSeries();
    await playGame(1, 'blue');
    const up = await waitFor(boardUp, 5000);
    check('board on screen after the game ends', up >= 0, up + 'ms');
    check('series 1-0, next game is 2', appState.series.blue === 1 && appState.series.orange === 0 && appState.game.number === 2, [appState.series, appState.game && appState.game.number]);
    await sleep(3000);
    check('board holds through the lobby (3s later)', await boardUp());
    rl('MatchDestroyed', {});
    await sleep(800);
    check('board still holds after the lobby is torn down', await boardUp());
    rl('MatchCreated', {});
    const gone = await waitFor(async () => !(await boardUp()), 3000);
    check('next match created: board leaves within 3s', gone >= 0, gone + 'ms');
  });

  await scenario('2. winning goal in the replay: board waits for the replay to finish', async (check) => {
    await resetSeries();
    await playGame(1, 'orange', { endInReplay: true });
    const up = await waitFor(boardUp, 6000);
    check('board on screen after the winning replay', up >= 0, up + 'ms');
    check('orange credited once (0-1)', appState.series.blue === 0 && appState.series.orange === 1, appState.series);
    rl('MatchCreated', {});
    check('cleared by the next match', (await waitFor(async () => !(await boardUp()), 3000)) >= 0);
  });

  await scenario('3. observer joins the next lobby late (no MatchCreated): live packets clear the board', async (check) => {
    await resetSeries();
    await playGame(1, 'blue');
    check('board up', (await waitFor(boardUp, 5000)) >= 0);
    await sleep(3500);   // the clear waits 3s after the board went up
    for (let i = 0; i < 4; i++) { update(300, 0, 0, { fresh: true, guid: 'next' }); await sleep(150); }
    const gone = await waitFor(async () => !(await boardUp()), 3000);
    check('fresh-match packets clear the board', gone >= 0, gone + 'ms');
  });

  await scenario('4. no MatchCreated and no fresh packets: the kickoff clears the board', async (check) => {
    await resetSeries();
    await playGame(1, 'blue');
    check('board up', (await waitFor(boardUp, 5000)) >= 0);
    rl('CountdownBegin', {});
    const gone = await waitFor(async () => !(await boardUp()), 3000);
    check('kickoff countdown clears it', gone >= 0, gone + 'ms');
  });

  await scenario('5. series won, next series loaded (Reset series): board leaves after its 15s hold', async (check) => {
    await resetSeries();
    send('set_best_of', { value: 3 });
    await sleep(300);
    await playGame(1, 'blue');
    await waitFor(boardUp, 5000);
    rl('MatchCreated', {});
    await waitFor(async () => !(await boardUp()), 3000);
    await playGame(2, 'blue', { noCreate: true });
    const up = await waitFor(boardUp, 5000);
    check('final board up, series 2-0', up >= 0 && appState.series.blue === 2, appState.series);
    await sleep(2000);
    send('reset_series', {});
    await sleep(1000);
    check('still up right after the reset (hold)', await boardUp());
    const gone = await waitFor(async () => !(await boardUp()), 16000, 250);
    check('gone within the 15s hold', gone >= 0, gone + 'ms');
    check('series 0-0, game 1', appState.series.blue === 0 && appState.series.orange === 0 && appState.game.number === 1, [appState.series, appState.game && appState.game.number]);
    send('set_best_of', { value: 5 });
  });

  await scenario('6. match abandoned (no MatchEnded): no board, no stuck replay', async (check) => {
    await resetSeries();
    rl('MatchCreated', {}); rl('CountdownBegin', {}); rl('RoundStarted', {});
    update(280, 1, 0);
    rl('GoalScored', { Scorer: { Name: 'Alpha1', Shortcut: 1, TeamNum: 0 } });
    rl('GoalReplayStart', {});
    await sleep(500);
    rl('MatchDestroyed', {});
    await sleep(1500);
    check('no board on screen', !(await boardUp()));
    check('view back to the HUD (not stuck on the replay)', appState.view === 'hud', appState.view);
    check('nothing credited', appState.series.blue === 0 && appState.series.orange === 0, appState.series);
  });

  await scenario('7. duplicate MatchEnded (reconnect / repeat) does not double-count', async (check) => {
    await resetSeries();
    await playGame(1, 'blue');
    rl('MatchEnded', { WinnerTeamNum: 0 });
    await sleep(800);
    check('series 1-0, not 2-0', appState.series.blue === 1, appState.series);
    rl('MatchCreated', {});
    await waitFor(async () => !(await boardUp()), 3000);
  });

  await scenario('8. Stats API drops in the post-game and reconnects: board still clears at the next match', async (check) => {
    await resetSeries();
    await playGame(1, 'orange');
    check('board up', (await waitFor(boardUp, 5000)) >= 0);
    const dropped = rlSock; rlSock = null; dropped.destroy();
    const back = await waitFor(async () => !!rlSock, 10000, 200);
    check('the app reconnects by itself', back >= 0, back + 'ms');
    await sleep(500);
    rl('MatchCreated', {});
    check('next match still clears the board', (await waitFor(async () => !(await boardUp()), 3000)) >= 0);
  });

  await waitFor(async () => !!rlSock, 10000, 200);   // whatever the scenario before did to the connection
  await scenario('9. back-to-back games: no board flash when the next match is created before it shows', async (check) => {
    await resetSeries();
    await playGame(1, 'blue', { endInReplay: true });
    rl('MatchCreated', {});   // next match created while the winning replay is still settling
    await sleep(2500);
    check('board not left on screen', !(await boardUp()));
  });

  await scenario('10. producer presses Clear Scoreboard: the board leaves at once', async (check) => {
    await resetSeries();
    await playGame(1, 'blue');
    check('board up', (await waitFor(boardUp, 5000)) >= 0);
    send('clear_scoreboard', {});
    const gone = await waitFor(async () => !(await boardUp()), 2000);
    check('cleared within 2s', gone >= 0, gone + 'ms');
    rl('MatchCreated', {});
    await sleep(500);
  });

  await scenario('11. switching the active game away and back with the board up leaves no board behind', async (check) => {
    await resetSeries();
    await waitFor(async () => !!rlSock, 10000, 200);
    await playGame(1, 'orange');
    check('board up', (await waitFor(boardUp, 5000)) >= 0);
    send('set_active_game', { game: 'csgo' });
    await sleep(1500);
    send('set_active_game', { game: 'rocket-league' });
    await waitFor(async () => !!rlSock, 10000, 200);
    await sleep(1500);
    rl('MatchCreated', {});
    const gone = await waitFor(async () => !(await boardUp()), 3000);
    check('the next match still clears it', gone >= 0, gone + 'ms');
  });

  const ok = results.filter((r) => r.ok).length;
  say('\n' + ok + '/' + results.length + ' scenarios passed' + (overlayErrors.length ? '  · overlay errors: ' + JSON.stringify(overlayErrors.slice(0, 5)) : ''));
  try { fs.writeFileSync(path.join(process.env.NE_USERDATA, '..', 'sim-rl-results.json'), JSON.stringify(results, null, 1)); } catch (e) {}
  try { server.shutdown(); } catch (e) {}
  rlServer.close();
  setTimeout(() => app.exit(ok === results.length ? 0 : 1), 300);
});
