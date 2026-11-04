// node test/overwolf-relay.test.js
// The Overwolf relay (companion-overwolf/) and the app's side of it (backend/game-relay.js).
// Part 1: relay-core.js folds Overwolf GEP payloads, shaped as Overwolf documents them, into the
//         bodies each suite route expects.
// Part 2: the REAL server's opt-in LAN listener: pairing, refusal without the code, forwarding to
//         the game routes, and the relay list the panel shows.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const Core = require(path.join(ROOT, 'companion-overwolf', 'relay-core.js'));
let pass = 0, fail = 0;
const check = (name, okay, detail) => { if (okay) pass++; else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '  -> ' + JSON.stringify(detail) : '')); } };

// ── Part 1: relay-core ─────────────────────────────────────────────────────────────────────────
{
  check('running ids map to class ids (class*10 + instance)', Core.forRunningGame(216401).key === 'val' && Core.forRunningGame(108261).key === 'r6' && Core.forRunningGame(108266).key === 'r6' && !Core.forRunningGame(54261));

  // Valorant, from the documented shapes: scoreboard_N / match_score are JSON strings.
  const v = new Core.Session(Core.GAMES[21640]);
  v.onInfo({ info: { match_info: {
    scoreboard_0: JSON.stringify({ name: 'Ace', player_id: 'p1', character: 'Jett_PC_C', team: 0, alive: true, kills: 3, deaths: 1, assists: 2, money: 3900, shield: 2, weapon: 'TX_Hud_Vandal', ult_points: 5, ult_max: 7 }),
    match_score: JSON.stringify({ team_0: 4, team_1: 2 }), round_number: '7', round_phase: 'combat', map: 'Ascent', observing: 'Ace'
  } } });
  v.onEvents({ events: [{ name: 'planted_location', data: 'B' }, { name: 'kill_feed', data: JSON.stringify({ attacker: 'Ace', victim: 'Zed', weapon: 'TX_Hud_Vandal', headshot: true }) }, { name: 'kill', data: '4' }] });
  const vb = v.take();
  check('Valorant: scoreboard row relayed with money, shield, weapon, ult', vb && vb.scoreboard[0].money === 3900 && vb.scoreboard[0].ult_points === 5, vb && vb.scoreboard);
  check('Valorant: score / round / phase / map / observing', vb.match_score.team_0 === 4 && vb.round_number === 7 && vb.round_phase === 'combat' && vb.map === 'Ascent' && vb.observing === 'Ace', vb);
  check('Valorant: planted_location becomes a spike_planted event with the site', vb.events.some((e) => e && e.name === 'spike_planted' && e.data.site === 'B'), vb.events);
  check('Valorant: kill_feed relayed, local-player counters are not', vb.events.some((e) => e && e.name === 'kill_feed' && e.data.headshot === true) && !vb.events.some((e) => e === 'kill' || (e && e.name === 'kill')), vb.events);
  check('nothing new -> nothing posted', v.take() === null);

  // Rainbow Six, from the documented shapes.
  const r = new Core.Session(Core.GAMES[10826]);
  r.onInfo({ info: { match_info: { map_id: 'BANK', game_mode: JSON.stringify({ playlist: 'ranked', game_type: 'bomb', mode_name: 'Bomb' }), match_id: 'm-1' } } });
  r.onInfo({ info: { round: { number: '5' }, match: { score: JSON.stringify({ blue: 3, orange: 1 }) } } });
  r.onInfo({ info: { players: {
    roster_0: JSON.stringify({ player: 'Shaiiko', player_id: 'u1', team: 'Blue', operator: 'Ash', kills: 2, deaths: 1, assists: 0, score: 450, is_local: false }),
    roster_1: JSON.stringify({ player: 'Beaulo', player_id: 'u2', team: 'Orange', operator: 'Jager', kills: 1, deaths: 2, assists: 1, score: 300, is_local: true })
  } } });
  r.onEvents({ events: [{ name: 'roundStart' }, { name: 'kill_feed', data: JSON.stringify({ attacker: 'Shaiiko', victim: 'Beaulo', weapon_type: 'rifle', headshot: true }) }, { name: 'defuser_planted' }] });
  const rb = r.take();
  check('R6: map, mode, match id, round', rb.map === 'BANK' && rb.game_mode === 'Bomb' && rb.match_id === 'm-1' && rb.round === 5, rb);
  check('R6: score {blue,orange} -> {a,b}', rb.score.a === 3 && rb.score.b === 1, rb.score);
  check('R6: roster normalised with operators', rb.roster.length === 2 && rb.roster[0].name === 'Shaiiko' && rb.roster[0].operator === 'Ash' && rb.operators.join(',') === 'Ash,Jager', rb.roster);
  check('R6: roundStart -> round_start, kill feed, defuser events', rb.events.includes('round_start') && rb.events.includes('defuser_planted') && rb.events.some((e) => e && e.name === 'kill_feed' && e.data.weapon === 'rifle'), rb.events);
  r.onInfo({ info: { players: { roster_1: null } } });
  check('R6: a player who left is dropped (roster_XX set to null)', r.take().roster.length === 1);

  // Where it sends.
  check('local mode posts to this PC\'s API', Core.target({ mode: 'local' }, 'val').url === 'http://127.0.0.1:3000/api/val-gep');
  const lan = Core.target({ mode: 'lan', host: 'http://192.168.1.20/', port: '3006', code: 'abcd-efgh' }, 'r6');
  check('LAN mode posts to the relay listener with the code', lan.url === 'http://192.168.1.20:3006/relay/r6' && lan.headers['X-NE-Relay-Code'] === 'ABCD-EFGH', lan);
  check('LAN mode without an address or code sends nothing', Core.target({ mode: 'lan', host: '', code: 'X' }, 'val') === null);

  // The relay's pages at least parse (they run inside Overwolf, which this test cannot load).
  for (const f of ['background.html', 'settings.html']) {
    const html = fs.readFileSync(path.join(ROOT, 'companion-overwolf', f), 'utf8');
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    let ok = scripts.length > 0, err = '';
    for (const s of scripts) { try { new vm.Script(s); } catch (e) { ok = false; err = e.message; } }
    check(f + ' script parses', ok, err);
  }
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'companion-overwolf', 'manifest.json'), 'utf8'));
  const ids = Object.keys(Core.GAMES).map(Number).sort();
  check('manifest targets and launches on exactly the relayed games',
    JSON.stringify(man.data.game_targeting.game_ids.slice().sort()) === JSON.stringify(ids) && JSON.stringify(man.data.launch_events[0].event_data.game_ids.slice().sort()) === JSON.stringify(ids));
  check('manifest icons exist', ['icon', 'icon_gray', 'launcher_icon', 'window_icon'].every((k) => fs.existsSync(path.join(ROOT, 'companion-overwolf', man.meta[k]))));
}

// ── Part 2: the app's LAN listener ─────────────────────────────────────────────────────────────
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ne-relay-'));
process.env.NE_USERDATA = TMP;
process.env.NE_HTTP_PORT = '3350';
process.env.NE_WS_PORT = '3351';
process.env.NE_LAN_AGENT_HOST = '127.0.0.1';
process.env.NE_LAN_AGENT_PORT = '3355';
process.env.NE_GAME_RELAY_HOST = '127.0.0.1';
const RELAY_PORT = 3356;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (fn()) return true; } catch (e) {} await wait(40); } return false; }
function req(port, method, p, body, headers) {
  return new Promise((resolve) => {
    const data = body == null ? null : JSON.stringify(body);
    const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: Object.assign({ 'Content-Type': 'application/json' }, data ? { 'Content-Length': Buffer.byteLength(data) } : {}, headers || {}) },
      (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch (e) {} resolve({ status: res.statusCode, body: j }); }); });
    r.on('error', () => resolve({ status: 0, body: null }));
    if (data) r.write(data);
    r.end();
  });
}
const quiet = [console.log, console.warn, console.error];
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const server = require(path.join(ROOT, 'server.js'));
server.start(ROOT);
const restore = () => { [console.log, console.warn, console.error] = quiet; };

(async () => {
  try {
    for (let i = 0; i < 100 && (await req(3350, 'GET', '/api/time')).status !== 200; i++) await wait(100);
    restore();
    const WS = require('ws');
    const state = {};
    const sock = new WS('ws://127.0.0.1:3351');
    await new Promise((res, rej) => { sock.on('open', res); sock.on('error', rej); });
    sock.on('message', (raw) => { let m; try { m = JSON.parse(String(raw)); } catch (e) { return; } if ((m.type === 'full_state' || m.type === 'state_update') && m.data) Object.assign(state, m.data); });
    const send = (type, data) => sock.send(JSON.stringify({ type, data }));
    await until(() => state.gameRelay);
    check('relay listener is off by default', state.gameRelay && state.gameRelay.enabled === false, state.gameRelay);
    check('nothing listens on the relay port while off', (await req(RELAY_PORT, 'GET', '/relay/hello?code=x')).status === 0);

    send('set_game_relay', { enabled: true, port: RELAY_PORT });
    await until(() => state.gameRelay.enabled && state.gameRelay.code);
    const code = state.gameRelay.code;
    check('turning it on makes a pairing code', /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code), code);
    let ready = false;
    for (let i = 0; i < 40 && !ready; i++) { ready = (await req(RELAY_PORT, 'GET', '/relay/hello?code=' + code)).status === 200; if (!ready) await wait(50); }
    check('pairing check answers with the right code', ready);
    check('wrong code is refused', (await req(RELAY_PORT, 'GET', '/relay/hello?code=AAAA-BBBB')).status === 403);
    check('code is case-insensitive as typed', (await req(RELAY_PORT, 'GET', '/relay/hello?code=' + code.toLowerCase())).status === 200);
    check('a post without the code is refused', (await req(RELAY_PORT, 'POST', '/relay/val', { map: 'Ascent' })).status === 403);
    check('only relay routes exist on that port', (await req(RELAY_PORT, 'GET', '/api/time')).status === 404 && (await req(RELAY_PORT, 'POST', '/relay/../api/val-gep', {}, { 'X-NE-Relay-Code': code })).status === 404);

    await req(RELAY_PORT, 'POST', '/relay/val', { map: 'Ascent', match_score: { team_0: 2, team_1: 1 }, round_number: 4, round_phase: 'combat' }, { 'X-NE-Relay-Code': code, 'X-NE-Relay-Id': 'obs-pc' });
    const r = await req(RELAY_PORT, 'POST', '/relay/val', { round_number: 4, events: [{ name: 'spike_planted', data: { site: 'A' } }] }, { 'X-NE-Relay-Code': code, 'X-NE-Relay-Id': 'obs-pc' });
    check('a coded post is forwarded to the Valorant route', r.status === 200, r);
    check('...and reaches Valorant state, plant site included', await until(() => state.valorant && state.valorant.map && state.valorant.map.name === 'Ascent' && state.valorant.spikeSite === 'A'), state.valorant && { map: state.valorant.map, site: state.valorant.spikeSite });
    await req(RELAY_PORT, 'POST', '/relay/hello', { code, relayId: 'obs-pc', version: '0.3.0', game: 'val', name: 'Observer 1' });
    check('the panel lists the relay: name, game, network, version', await until(() => { const x = state.gameRelay.relays && state.gameRelay.relays['obs-pc']; return x && x.name === 'Observer 1' && x.game === 'val' && x.via === 'lan' && x.version === '0.3.0'; }), state.gameRelay.relays);
    await req(3350, 'POST', '/api/relay/hello', { relayId: 'local-1', version: '0.3.0', game: 'r6', name: 'Desk PC' });
    check('a relay on this PC reports through the app API', await until(() => state.gameRelay.relays['local-1'] && state.gameRelay.relays['local-1'].via === 'local'), state.gameRelay.relays);

    send('set_game_relay', { newCode: true });
    await until(() => state.gameRelay.code && state.gameRelay.code !== code);
    check('New code retires the old one', (await req(RELAY_PORT, 'GET', '/relay/hello?code=' + code)).status === 403 && (await req(RELAY_PORT, 'GET', '/relay/hello?code=' + state.gameRelay.code)).status === 200);
    send('set_game_relay', { enabled: false });
    await until(() => state.gameRelay.enabled === false);
    // the listener closes asynchronously: poll until the port refuses (a fixed 150 ms wait flaked)
    let closed = false;
    for (let i = 0; i < 60 && !closed; i++) { closed = (await req(RELAY_PORT, 'GET', '/relay/hello?code=' + state.gameRelay.code)).status === 0; if (!closed) await wait(50); }
    check('turning it off closes the port', closed);
    sock.close();
  } catch (e) { restore(); fail++; console.log('  FAIL ' + (e && e.stack || e)); }
  console.log = () => {};
  try { server.shutdown(); } catch (e) {}
  restore();
  console.log(fail ? `overwolf-relay: ${fail} failed, ${pass} passed` : `overwolf-relay: all ${pass} checks passed`);
  setTimeout(() => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {} process.exit(fail ? 1 : 0); }, 200);
})();
