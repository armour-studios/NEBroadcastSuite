// node test/gfx-lifecycle.test.js
// Graphics that could not be taken off air, and series state that leaked into the next series.
// Part 1 boots the REAL server (plain node, temp userData, spare ports) and drives panel messages;
// part 2 drives the Flow engine and the start.gg library merge directly with stand-in handles.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ne-gfx-life-'));
process.env.NE_USERDATA = TMP;
process.env.NE_HTTP_PORT = '3340';
process.env.NE_WS_PORT = '3341';
process.env.NE_LAN_AGENT_HOST = '127.0.0.1';
process.env.NE_LAN_AGENT_PORT = '3345';
const HTTP = 3340, WSP = 3341;
const ROOT = path.join(__dirname, '..');
const WS = require('ws');

let pass = 0, fail = 0;
const check = (name, okay, detail) => { if (okay) pass++; else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '  -> ' + JSON.stringify(detail) : '')); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (fn()) return true; } catch (e) {} await wait(40); } return false; }
const get = (p) => new Promise((resolve) => {
  http.get({ host: '127.0.0.1', port: HTTP, path: p }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }).on('error', () => resolve(0));
});

const quiet = [console.log, console.warn, console.error];
const serverErrors = [];
console.log = () => {}; console.warn = () => {};
console.error = (...a) => serverErrors.push(a.map(String).join(' '));
const server = require(path.join(ROOT, 'server.js'));
server.start(ROOT);
const restoreConsole = () => { [console.log, console.warn] = quiet; console.error = quiet[2]; };

async function serverPart() {
  for (let i = 0; i < 100 && (await get('/api/time')) !== 200; i++) await wait(100);
  restoreConsole();
  const state = {};
  const sock = new WS('ws://127.0.0.1:' + WSP);
  await new Promise((res, rej) => { sock.on('open', res); sock.on('error', rej); });
  sock.on('message', (raw) => {
    let m; try { m = JSON.parse(String(raw)); } catch (e) { return; }
    if ((m.type === 'full_state' || m.type === 'state_update') && m.data) Object.assign(state, m.data);
  });
  const send = (type, data) => sock.send(JSON.stringify({ type, data }));
  check('full state on connect', await until(() => state.teams && state.series));

  // ── Map Pool: show / hide keeps a guided veto in progress ──
  send('veto_start', { game: 'csgo', bestOf: 3, teamStart: 'a' });
  const started = await until(() => state.veto && Array.isArray(state.veto.sequence) && state.veto.sequence.length > 0);
  check('a guided veto starts', started, state.veto);
  const seqLen = (state.veto && state.veto.sequence || []).length;
  send('set_veto', { visible: true });
  await until(() => state.veto.visible === true);
  send('set_veto', { visible: false });
  await until(() => state.veto.visible === false);
  check('Push Live / Clear keep the guided veto (sequence, pool)', (state.veto.sequence || []).length === seqLen && Array.isArray(state.veto.pool), state.veto);

  // ── Teams to Watch is the 'spotlight' layer and is exclusive like every other graphic ──
  send('set_watchlist', { visible: true });
  check('Teams to Watch on -> spotlight layer on air', await until(() => state.gfxActive === 'spotlight'), state.gfxActive);
  send('set_winner', { visible: true, side: 'blue' });
  check('Winner replaces it and clears watchlist.visible', await until(() => state.gfxActive === 'winner' && state.watchlist.visible === false), [state.gfxActive, state.watchlist && state.watchlist.visible]);
  send('set_watchlist', { visible: false });
  await wait(250);
  check('hiding Teams to Watch then leaves the Winner alone', state.gfxActive === 'winner', state.gfxActive);
  send('set_watchlist', { visible: true });
  await until(() => state.gfxActive === 'spotlight');
  send('set_watchlist', { visible: false });
  check('hiding Teams to Watch takes its layer off', await until(() => !state.gfxActive), state.gfxActive);

  // ── Schedule pushed as 'schedule' hides via set_upcoming ──
  send('set_gfx_active', { scene: 'schedule' });
  await until(() => state.gfxActive === 'schedule');
  send('set_upcoming', { visible: false });
  check("Schedule pushed as 'schedule' comes off with set_upcoming {visible:false}", await until(() => !state.gfxActive), state.gfxActive);

  // ── Winner on air across a series change keeps the finished series' result ──
  send('set_team', { side: 'blue', name: 'Alpha Club' });
  send('set_team', { side: 'orange', name: 'Bravo Club' });
  await until(() => state.teams.blue.name === 'Alpha Club' && state.teams.orange.name === 'Bravo Club');
  send('adjust_series', { side: 'blue', delta: 1 });
  send('adjust_series', { side: 'blue', delta: 1 });
  await until(() => state.series.blue === 2);
  send('set_winner', { visible: true, side: 'blue' });
  await until(() => state.gfxActive === 'winner');
  send('reset_series', {});
  await until(() => state.series.blue === 0);
  const w = state.winner || {};
  check('series reset freezes the on-air Winner: champion, beaten team, score',
    w.name === 'Alpha Club' && w.frozen && w.frozen.loser === 'Bravo Club' && w.frozen.score === '2 | 0', w);
  send('set_team', { side: 'blue', name: 'Charlie Club' });
  await until(() => state.teams.blue.name === 'Charlie Club');
  check('loading the next teams does not rename the champion', state.winner.name === 'Alpha Club', state.winner);
  send('set_winner', { visible: false });
  await until(() => state.winner.visible === false);
  check('a fresh set_winner drops the frozen result', !state.winner.frozen, state.winner);

  // ── Handlers sent without data (Stream Deck / API) change nothing ──
  send('set_event_name', { name: 'Lifecycle Cup' });
  await until(() => state.eventName === 'Lifecycle Cup');
  sock.send(JSON.stringify({ type: 'set_event_name' }));
  sock.send(JSON.stringify({ type: 'set_show_series' }));
  await wait(250);
  check('set_event_name without data leaves the name alone', state.eventName === 'Lifecycle Cup', state.eventName);

  const crashes = serverErrors.filter((e) => /TypeError|ReferenceError|is not a function|is not defined|Cannot read prop/.test(e));
  check('no TypeError / ReferenceError logged by the server', !crashes.length, crashes.slice(0, 3));
  sock.close();
}

// ── Flow engine: actions reach the server's handles (the trigger's data used to shadow them) ──
async function flowPart() {
  const calls = [];
  const noop = () => {};
  const st = { obs: {}, vmix: {}, flows: [], series: { blue: 2, orange: 1 }, game: { number: 3 }, bestOf: 5, teams: { blue: { name: 'A' }, orange: { name: 'B' } },
    winner: {}, breakScreen: {}, twitch: { predictions: {} }, startgg: {} };
  const eng = require(path.join(ROOT, 'backend/flows/engine'))({
    get obsClient() { return { isConnected: () => true, switchScene: (s) => calls.push('switch ' + s), call: async (n) => calls.push('obs ' + n) }; },
    get bridgeClients() { return new Set(); }, get predictionManager() { return null; }, get twitchClient() { return null; },
    get chatManager() { return null; }, get RL_SCENE_FAIL_MESSAGES() { return {}; },
    axios: {}, powerMonitor: { on: noop }, EventEmitter: require('events'), matchTitle: {}, tl: noop, state: st, saveAppState: noop,
    broadcast: (c, m) => calls.push('broadcast ' + m.type), aiShielded: () => false, tagObsSwitch: noop, syncReplayBufferAvailability: noop,
    replayBufferErrorMessage: noop, logAuto: noop, setGfxActive: noop, vmixDo: noop, switcherIsVmix: () => false, switcherAutoCut: noop,
    vmixMarkReplay: noop, currentMatchFields: noop, clearBreakAutoSwitch: noop, scheduleBreakAutoSwitch: noop, broadcastFullState: noop,
    setExclusiveGfxVisible: (k, v) => calls.push('layer ' + k + ' ' + v), finalizeAndResetSeries: () => calls.push('finalize')
  });
  const trigger = { winner: 'orange' };   // what a series_ended trigger passes
  await eng._executeFlowAction({ type: 'obs_scene', params: { scene: 'Desk' } }, trigger);
  check('Flow "Cut to scene" reaches OBS', calls.includes('switch Desk'), calls);
  await eng._executeFlowAction({ type: 'obs_save_replay', params: {} }, trigger);
  check('Flow "Save replay" reaches OBS', calls.includes('obs SaveReplayBuffer'), calls);
  await eng._executeFlowAction({ type: 'overlay_reload', params: {} }, trigger);
  check('Flow "Reload overlays" broadcasts', calls.includes('broadcast reload'), calls);
  calls.length = 0;
  await eng._executeFlowAction({ type: 'overlay_break_show', params: {} }, trigger);
  await eng._executeFlowAction({ type: 'overlay_break_hide', params: {} }, trigger);
  await eng._executeFlowAction({ type: 'overlay_countdown_start', params: { seconds: 60 } }, trigger);
  check('break show / hide / countdown drive the on-screen layer', ['layer break true', 'layer break false', 'layer break true'].every((c, i) => calls[i] === c), calls);
  calls.length = 0;
  await eng._executeFlowAction({ type: 'overlay_winner', params: {} }, trigger);
  check('Flow winner uses the trigger\'s winner and goes on air', st.winner.side === 'orange' && calls.includes('layer winner true'), [st.winner, calls]);
  await eng._executeFlowAction({ type: 'overlay_winner_hide', params: {} }, trigger);
  check('Flow winner hide takes the layer off', calls.includes('layer winner false'), calls);
  // A Bo10 finished 5-5: series_ended passes { winner: null, draw: true } and the graphic reads DRAW.
  Object.assign(st, { bestOf: 10, series: { blue: 5, orange: 5 } });
  await eng._executeFlowAction({ type: 'overlay_winner', params: {} }, { winner: null, draw: true });
  check('Flow winner on a drawn Bo10 shows a draw, not a team', st.winner.side === 'draw' && st.winner.name === '', st.winner);
  await eng._executeFlowAction({ type: 'overlay_winner', params: { side: 'auto' } }, {});
  check('Flow winner on auto with a level series is a draw too', st.winner.side === 'draw', st.winner);
  Object.assign(st, { bestOf: 5, series: { blue: 2, orange: 1 } });
  await eng._executeFlowAction({ type: 'match_reset_series', params: {} }, trigger);
  check('Flow reset series runs the full series close-out', calls.includes('finalize'), calls);
}

// ── start.gg: merging entrants into the team library ──
function startggPart() {
  const saved = [{ name: 'Old Team', players: [] }];
  const st = { startgg: {}, teamVault: null };
  const fn = () => {};
  const base = {
    state: st, teamDb: { applyEntrant: () => ({ rec: null }), norm: (s) => String(s || '').toLowerCase() },
    get savedTeams() { return saved; }
  };
  const ctx = new Proxy(base, { get: (t, k) => (k in t ? t[k] : fn) });
  const sgg = require(path.join(ROOT, 'backend/platforms/startgg'))(ctx);
  let r, err = null;
  try { r = sgg.mergeEntrantsIntoLibrary([{ id: 7, name: 'New Team', participants: [{ gamerTag: 'Ace' }] }, { id: 8, name: 'Old Team', participants: [] }], { eventSlug: 'tournament/x/event/y' }); }
  catch (e) { err = e.message; }
  check('merging start.gg entrants into the library does not throw', !err, err);
  check('new teams are added, existing ones matched', r && r.teamsAdded === 1 && saved.some((t) => t.name === 'New Team' && t.startggId === '7') && saved.find((t) => t.name === 'Old Team').startggId === '8', saved);
  try { sgg.mergeEntrantsIntoLibrary([{ id: 9, name: 'Third Team', participants: [] }]); err = null; } catch (e) { err = e.message; }
  check('the full-event import (no event context) works too', !err && saved.some((t) => t.name === 'Third Team'), err);
}

(async () => {
  try { await serverPart(); } catch (e) { restoreConsole(); fail++; console.log('  FAIL server part: ' + (e && e.stack || e)); }
  console.log = () => {};
  try { server.shutdown(); } catch (e) {}
  restoreConsole();
  try { await flowPart(); } catch (e) { fail++; console.log('  FAIL flow part: ' + (e && e.stack || e)); }
  try { startggPart(); } catch (e) { fail++; console.log('  FAIL start.gg part: ' + (e && e.stack || e)); }
  console.log(fail ? `gfx-lifecycle: ${fail} failed, ${pass} passed` : `gfx-lifecycle: all ${pass} checks passed`);
  setTimeout(() => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {} process.exit(fail ? 1 : 0); }, 200);
})();
