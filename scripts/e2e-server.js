'use strict';
// End-to-end against a REAL server.js, isolated from the producer's running app: its own ports
// (NE_HTTP_PORT / NE_WS_PORT), its own throwaway userData folder, and a fake Streamlabs Desktop.
// Drives it over the same WebSocket the control panel uses and checks state, disk and HTTP.
//   Run:  node_modules/electron/dist/electron scripts/e2e-server.js
//   NE_E2E_SERVER_PROCESS=1 runs the server in its own utility process (backend/server-host.js),
//   the way the app does, and adds checks for that process: secrets, crash restart, clean stop.
// Never talks to a real OBS, Streamlabs, Twitch or start.gg.
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

process.env.NE_HTTP_PORT = process.env.NE_HTTP_PORT || '3170';
process.env.NE_WS_PORT = process.env.NE_WS_PORT || '3171';
// Seat-helper listener: loopback only in tests (no firewall prompt), on its own spare port.
process.env.NE_LAN_AGENT_HOST = '127.0.0.1';
process.env.NE_LAN_AGENT_PORT = process.env.NE_LAN_AGENT_PORT || '3175';
const HTTP = Number(process.env.NE_HTTP_PORT), WSP = Number(process.env.NE_WS_PORT);
const SERVER_PROCESS = process.env.NE_E2E_SERVER_PROCESS === '1';
let host = null;
const ROOT = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ne-e2e-'));
app.setPath('userData', TMP);
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});

const WS = require(path.join(ROOT, 'node_modules', 'ws'));
const { fakeStreamlabs, TOKEN } = require(path.join(ROOT, 'test', 'fixtures', 'fake-streamlabs'));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '  -> ' + detail : '')); }
}

// ── panel-side socket: keeps a merged view of state + every reply ───────────
let sock, state = {}, clips = null;
const replies = [];
function connect() {
  return new Promise((resolve, reject) => {
    sock = new WS('ws://127.0.0.1:' + WSP);
    sock.on('open', resolve);
    sock.on('error', reject);
    sock.on('message', (raw) => {
      let m; try { m = JSON.parse(String(raw)); } catch (e) { return; }
      if (m.type === 'full_state' && m.data) Object.assign(state, m.data);
      else if (m.type === 'clips_update') clips = m.data;
      else replies.push(m);
    });
  });
}
const send = (type, data) => sock.send(JSON.stringify({ type, data }));
async function until(fn, ms = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (fn()) return true; } catch (e) {} await wait(100); }
  return false;
}
function request(method, p, body, headers) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ host: '127.0.0.1', port: HTTP, path: p, method,
      headers: Object.assign({ 'Content-Type': 'application/json' }, data ? { 'Content-Length': Buffer.byteLength(data) } : {}, headers || {}) }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch (e) {} resolve({ status: res.statusCode, json: j, text: b }); });
    });
    req.on('error', (e) => resolve({ status: 0, error: e.message }));
    if (data) req.write(data);
    req.end();
  });
}

app.whenReady().then(async () => {
  console.log('e2e-server: userData ' + TMP + ', ports ' + HTTP + '/' + WSP + (SERVER_PROCESS ? ', server in its own process' : ''));
  if (SERVER_PROCESS) host = require(path.join(ROOT, 'backend', 'server-host')).startServerProcess(ROOT);
  else require(path.join(ROOT, 'server.js')).start(ROOT);
  await wait(4500);
  try {
    await connect();
  } catch (e) { console.log('FAIL could not connect to the bridge: ' + e.message); app.exit(1); return; }

  console.log('\nboot');
  check('full_state arrives', await until(() => state.teams && state.obs));
  check('streaming app defaults to OBS', state.obs && state.obs.app === 'obs', state.obs && state.obs.app);

  console.log('\nmatch');
  send('set_team_abbr', { side: 'blue', abbr: 'FRT' });
  send('set_team_abbr', { side: 'orange', abbr: 'EMB' });
  check('team tags saved', await until(() => state.teams.blue.abbr === 'FRT' && state.teams.orange.abbr === 'EMB'));
  const g0 = state.series ? state.series.blue : 0;
  send('adjust_series', { side: 'blue', delta: 1 });
  check('series +1 advances the game number', await until(() => state.series.blue === g0 + 1 && state.game.number === g0 + 2), JSON.stringify([state.series, state.game]));

  console.log('\nmap pool');
  send('reset_series', {});
  await until(() => state.series.blue === 0 && state.series.orange === 0 && state.game.number === 1);
  send('set_veto', { visible: false, title: 'Map Pool', maps: [
    { name: "King's Row", mode: 'hybrid', winner: 'a', score: { a: 3, b: 2 } },
    { name: 'Colosseo', mode: 'push', winner: 'draw', score: { a: 1, b: 1 } },
    { name: 'Ilios', mode: 'control' },
  ] });
  check('a draw is stored on the map', await until(() => state.veto && state.veto.maps[1] && state.veto.maps[1].winner === 'draw'));
  send('adjust_series', { side: 'blue', delta: 1 });
  check('after a win and a draw the next map is game 3', await until(() => state.series.blue === 1 && state.game.number === 3), JSON.stringify([state.series, state.game]));
  send('adjust_series', { side: 'orange', delta: 1 });
  check('the next win moves to game 4, not back to 3', await until(() => state.series.orange === 1 && state.game.number === 4), JSON.stringify([state.series, state.game]));
  send('ow_ban_hero', { mapIdx: 0, side: 'a', slot: 0, hero: 'Sombra' });
  send('ow_ban_hero', { mapIdx: 1, side: 'b', slot: 0, hero: 'Doctrine' });
  const ban = (i, side) => (((state.owMatch && state.owMatch.bansByMap) || [])[i] || {})[side];
  check('hero ban roles come from the game data (Sombra = support)', await until(() => ban(0, 'a') && ban(0, 'a')[0].role.toLowerCase() === 'support'), JSON.stringify(ban(0, 'a')));
  check('Doctrine is a known support', await until(() => ban(1, 'b') && ban(1, 'b')[0].role.toLowerCase() === 'support'), JSON.stringify(ban(1, 'b')));
  send('ow_move_map', { from: 0, to: 1 });
  check('moving a map card carries its bans', await until(() => ban(1, 'a') && ban(1, 'a')[0].hero === 'Sombra' && ban(0, 'b') && ban(0, 'b')[0].hero === 'Doctrine'), JSON.stringify(state.owMatch && state.owMatch.bansByMap));
  send('ow_remove_map', { idx: 0 });
  check('removing a map drops its bans and shifts the rest up', await until(() => ban(0, 'a') && ban(0, 'a')[0].hero === 'Sombra' && !(ban(0, 'b') && ban(0, 'b')[0] && ban(0, 'b')[0].hero)), JSON.stringify(state.owMatch && state.owMatch.bansByMap));
  send('reset_series', {});
  check('a new series clears results, draws and bans but keeps the maps', await until(() => state.game.number === 1 && state.veto.maps.length === 3 && state.veto.maps.every((m) => !m.winner) && !(ban(0, 'a') && ban(0, 'a')[0] && ban(0, 'a')[0].hero)), JSON.stringify([state.game, state.veto.maps.map((m) => m.winner)]));

  console.log('\noverlay style per game');
  const gameBefore = state.activeGame;
  send('set_active_game', { game: 'cod' });
  check('Call of Duty starts on the CDL HUD', await until(() => state.activeGame === 'cod' && state.activeOverlay === '/cod-frame.html'), state.activeOverlay);
  send('set_theme', { game: 'cod', theme: 'scorebar-bottom' });
  await until(() => state.themesByGame && state.themesByGame.cod === 'scorebar-bottom');
  send('set_active_game', { game: 'rocket-league' });
  await until(() => state.activeGame === 'rocket-league');
  send('set_active_game', { game: 'cod' });
  check('a picked style stays with its game across game switches', await until(() => state.activeGame === 'cod' && state.activeOverlay === '/scorebar.html?pos=bottom'), state.activeOverlay);
  send('set_theme', { game: 'cod', theme: 'cod-frame' });
  if (gameBefore) send('set_active_game', { game: gameBefore });
  await until(() => state.activeGame === gameBefore);

  console.log('\nswap sides mid-series');
  const gameBeforeSwap = state.activeGame;
  send('set_active_game', { game: 'overwatch' });
  await until(() => state.activeGame === 'overwatch');
  send('set_team', { side: 'blue', name: 'Coe College', logo: null, players: [] });
  send('set_team', { side: 'orange', name: 'Brock University', logo: null, players: [] });
  send('set_veto', { visible: false, title: '', maps: [
    { name: 'Kings Row', action: 'pick', by: 'a', winner: 'a', score: { a: 3, b: 1 }, atk: 'a' },
    { name: 'Ilios', action: 'pick', by: 'b', winner: 'b', score: { a: 0, b: 2 } },
    { name: 'Busan', action: 'decider' },
  ] });
  send('ow_set_map_winner', { mapIdx: 0, winner: 'a' });
  send('ow_set_map_winner', { mapIdx: 1, winner: 'b' });
  send('ow_ban_hero', { mapIdx: 0, side: 'a', slot: 0, hero: 'Ana' });
  await until(() => state.veto && state.veto.maps && state.veto.maps.length === 3 && state.owMatch && (state.owMatch.mapWinners || []).length >= 2
    && ((state.owMatch.bansByMap || [])[0] || {}).a);
  const vmap = (i) => (state.veto.maps || [])[i] || {};
  const before = { m0: vmap(0).winner, coeBan: (((state.owMatch.bansByMap[0] || {}).a || [])[0] || {}).hero };
  send('swap_teams', {});
  check('after a swap, Coe College is on the right', await until(() => state.teams.orange.name === 'Coe College'));
  check('the map Coe won is still Coe\'s (winner and score follow the team)', vmap(0).winner === 'b' && vmap(0).score.b === 3 && vmap(0).score.a === 1 && vmap(1).winner === 'a', JSON.stringify([vmap(0), vmap(1)]));
  check('who picked and who starts on attack follow too', vmap(0).by === 'b' && vmap(0).atk === 'b' && vmap(1).by === 'a');
  check('Overwatch map results follow the team', JSON.stringify(state.owMatch.mapWinners.slice(0, 2)) === '["b","a"]', JSON.stringify(state.owMatch.mapWinners));
  check('and Coe\'s hero ban stays Coe\'s', before.coeBan === 'Ana' && ((((state.owMatch.bansByMap[0] || {}).b) || [])[0] || {}).hero === 'Ana', JSON.stringify(state.owMatch.bansByMap[0]));
  send('swap_teams', {});
  check('swapping back restores everything', await until(() => state.teams.blue.name === 'Coe College' && vmap(0).winner === 'a' && vmap(0).score.a === 3 && JSON.stringify(state.owMatch.mapWinners.slice(0, 2)) === '["a","b"]'));
  send('set_veto', { visible: false, title: '', maps: ['Bank', 'Border', 'Chalet', 'Clubhouse', 'Consulate', 'Kafe', 'Lair', 'Labs', 'Skyscraper'].map((name) => ({ name, action: 'ban', by: 'a' })) });
  check('a 9-map board (Rainbow Six) keeps all nine maps when saved', await until(() => (state.veto.maps || []).length === 9), String((state.veto.maps || []).length));
  send('set_veto', { visible: false, title: '', maps: [] });
  if (gameBeforeSwap) send('set_active_game', { game: gameBeforeSwap });
  await until(() => state.activeGame === gameBeforeSwap);

  console.log('\nOverwatch / Marvel Rivals series');
  const gameBeforeA = state.activeGame;
  send('set_active_game', { game: 'marvel-rivals' });
  await until(() => state.activeGame === 'marvel-rivals');
  send('reset_series', {});
  await until(() => state.series.blue === 0 && state.series.orange === 0);
  send('draft_start', { game: 'marvel-rivals', teamStart: 'a' });
  await until(() => state.draft && state.draft.game === 'marvel-rivals' && (state.draft.sequence || []).length);
  const mrHero = () => ((((state.mrMatch.bansByMap || [])[0] || {}).a || [])[0] || {}).hero;
  const firstBy = state.draft.sequence[0].by;
  send('draft_action', { name: 'Hulk' });
  check('a Marvel Rivals ban from Pick / Ban reaches the HUD\'s per-map bans', await until(() => ((((state.mrMatch.bansByMap || [])[0] || {})[firstBy] || [])[0] || {}).hero === 'Hulk'), JSON.stringify(state.mrMatch.bansByMap));
  send('mr_set_map_winner', { mapIdx: 0, winner: 'a' });
  send('mr_set_map_winner', { mapIdx: 1, winner: 'a' });
  await until(() => state.series.blue === 2);
  send('reset_series', {});
  check('Reset series clears Marvel Rivals map results and bans', await until(() => !(state.mrMatch.mapWinners || []).length && !(state.mrMatch.bansByMap || []).length && state.series.blue === 0), JSON.stringify(state.mrMatch.mapWinners));
  send('mr_set_map_winner', { mapIdx: 0, winner: 'b' });
  check('and the next match counts from zero (it added the old wins)', await until(() => state.series.orange === 1 && state.series.blue === 0), JSON.stringify(state.series));
  send('set_active_game', { game: 'overwatch' });
  await until(() => state.activeGame === 'overwatch');
  send('reset_series', {});
  await until(() => state.series.blue === 0 && state.series.orange === 0);
  send('adjust_series', { side: 'blue', delta: 1 });
  await until(() => state.series.blue === 1);
  send('ow_set_map_winner', { mapIdx: 1, winner: 'b' });
  check('Overwatch: a +1 from the Match card survives the next map-winner click', await until(() => state.series.blue === 1 && state.series.orange === 1), JSON.stringify(state.series));
  send('reset_series', {});
  await until(() => state.series.blue === 0);
  send('veto_start', { game: 'overwatch', bestOf: 3, teamStart: 'a' });
  check('Overwatch guided veto ends on one decider, not ~39', await until(() => state.veto && state.veto.sequence && (state.veto.maps || []).length - state.veto.sequence.length === 1), String(state.veto && (state.veto.maps || []).length) + ' maps / ' + String(state.veto && (state.veto.sequence || []).length) + ' steps');
  const nextBy = state.veto.turn && state.veto.turn.team;
  send('veto_action', { mapId: (state.veto.maps[0] || {})._id });
  await until(() => (state.veto.ops || []).length === 1);
  send('swap_teams', {});
  await until(() => state.veto.ops[0].by !== nextBy);
  send('veto_action', { mapId: (state.veto.maps[1] || {})._id });
  await until(() => (state.veto.ops || []).length === 2);
  const m0 = state.veto.maps.find((m) => m._id === state.veto.ops[0].mapId) || state.veto.maps[0];
  check('Swap mid-veto: the first ban stays with the team that made it after the next click', m0.by === (nextBy === 'a' ? 'b' : 'a'), JSON.stringify([m0.by, nextBy, state.veto.ops]));
  send('swap_teams', {});
  send('veto_reset', {});
  if (gameBeforeA) send('set_active_game', { game: gameBeforeA });
  await until(() => state.activeGame === gameBeforeA);

  console.log('\nclearing the bracket');
  send('set_manual_bracket', { title: 'E2E Hand Built', type: 'SINGLE_ELIMINATION', teams: [{ name: 'A', logo: 'a.png' }, { name: 'Old Library Team', logo: 'old.png' }], winners: [{ name: 'R1', round: 1, sets: [{ a: { name: 'A', score: 1 }, b: { name: 'B', score: 0 } }] }] });
  await until(() => state.bracket && state.bracket.title === 'E2E Hand Built');
  send('clear_active_event', {});
  await wait(600);
  check('Clear event keeps a hand-built bracket', state.bracket.title === 'E2E Hand Built' && (state.bracket.winners || []).length === 1, JSON.stringify(state.bracket.title));
  send('set_standings', { source: 'startgg', rows: [{ placement: 1, name: 'Paradise Ghosts', wins: 3, losses: 0 }] });
  await until(() => (state.standings.rows || []).length === 1);
  send('clear_active_event', {});
  check('Clear event also clears standings copied from the event', await until(() => !(state.standings.rows || []).length), JSON.stringify(state.standings.rows));
  send('set_standings', { source: 'manual', rows: [{ placement: 1, name: 'My League Leader', wins: 5, losses: 1 }] });
  await until(() => (state.standings.rows || []).length === 1);
  send('clear_active_event', {});
  await wait(600);
  check('and keeps standings the producer typed in', (state.standings.rows || []).length === 1, JSON.stringify(state.standings.rows));
  send('set_standings', { source: 'manual', rows: [] });
  send('set_bracket_settings', { watermarkOpacity: 13 });
  send('clear_bracket', {});
  check('Clear bracket empties it', await until(() => state.bracket.title === '' && !(state.bracket.winners || []).length && !(state.bracket.phases || []).length && state.bracket.mode === ''), JSON.stringify(state.bracket.title));
  check('and its team logo list (the old teams the credits kept rolling)', !(state.bracket.teams || []).length, JSON.stringify(state.bracket.teams));
  check('and keeps how it is displayed', state.bracket.watermarkOpacity === 13, String(state.bracket.watermarkOpacity));
  check('and does not follow the loaded event back in', state.bracket.followActive === false);

  console.log('\nseries wording');
  send('set_series_label', { label: 'ft' });
  check('First to is saved for every overlay (and the Overwatch pill follows)', await until(() => state.seriesLabel === 'ft' && state.owMatch && state.owMatch.seriesLabel === 'ft'), state.seriesLabel);
  send('set_series_label', { label: 'nonsense' });
  await wait(300);
  check('an unknown wording is ignored', state.seriesLabel === 'ft');
  send('set_series_label', { label: 'bo' });
  check('and back to Best of', await until(() => state.seriesLabel === 'bo'));

  console.log('\nper-game rosters');
  const libT = (n) => (state.savedTeams || []).find((t) => t.name === n);
  const sideNames = (side) => ((state.teams[side] || {}).players || []).map((p) => p.name).join(',');
  send('set_active_game', { game: 'rocket-league' });
  await until(() => state.activeGame === 'rocket-league');
  const NE_ROSTER = [
    { id: 'r1', name: 'Jonzey', game: 'rocket-league' }, { id: 'r2', name: 'Storm', game: 'rocket-league' },
    { id: 'v1', name: 'Kure', game: 'valorant' }, { id: 'v2', name: 'Nova', game: 'valorant' },
    { id: 'c1', name: 'Coach Dee' },
  ];
  send('save_team', { oldName: '', name: 'E2E Multi', color: '#112233', players: NE_ROSTER });
  await until(() => libT('E2E Multi') && libT('E2E Multi').players.length === 5);
  // every picker sends the whole library roster; the server keeps the game on air's
  send('set_team', { side: 'blue', name: 'E2E Multi', logo: null, players: NE_ROSTER });
  check('picking the team on Rocket League brings its Rocket League roster', await until(() => sideNames('blue') === 'Jonzey,Storm,Coach Dee'), sideNames('blue'));
  send('set_active_game', { game: 'valorant' });
  check('switching to Valorant swaps the side to its Valorant roster', await until(() => state.activeGame === 'valorant' && sideNames('blue') === 'Kure,Nova,Coach Dee'), sideNames('blue'));
  send('add_player', { side: 'blue', player: { name: 'Ash' } });
  await until(() => sideNames('blue').indexOf('Ash') >= 0);
  const lib = () => (libT('E2E Multi') || {}).players || [];
  check('a player added on the Valorant side joins the Valorant roster', await until(() => (lib().find((p) => p.name === 'Ash') || {}).game === 'valorant'), JSON.stringify(lib()));
  check('and the Rocket League players are still in the library', lib().filter((p) => p.game === 'rocket-league').map((p) => p.name).join(',') === 'Jonzey,Storm', JSON.stringify(lib()));
  send('apply_saved_team', { side: 'orange', name: 'E2E Multi' });
  check('loading the saved team from the library on Valorant brings the Valorant roster', await until(() => sideNames('orange') === 'Kure,Nova,Coach Dee,Ash'), sideNames('orange'));
  send('set_team', { side: 'blue', name: 'TBD', logo: null, players: [] });
  send('set_team', { side: 'orange', name: 'TBD', logo: null, players: [] });
  send('delete_team', { name: 'E2E Multi' });
  await until(() => !libT('E2E Multi'));
  if (gameBefore) send('set_active_game', { game: gameBefore });
  await until(() => state.activeGame === gameBefore);

  console.log('\nplayer cams');
  send('save_facecam', { name: 'Beast', platformId: 'Unknown|0|0', link: 'https://vdo.ninja/?view=beast' });
  send('save_facecam', { name: 'Zen', platformId: 'Steam|76561198000000001|0', link: 'https://vdo.ninja/?view=zen' });
  send('save_facecam', { name: 'Rise', platformId: '0', link: 'https://vdo.ninja/?view=rise' });
  const fc = (n) => (state.facecams || []).find((f) => f.name === n);
  check('a placeholder id (bot / hidden account) is not saved', await until(() => fc('Beast') && fc('Beast').platformId === '' && fc('Rise') && fc('Rise').platformId === ''), JSON.stringify(state.facecams));
  check('a full RL PrimaryId is saved as the bare account id', fc('Zen') && fc('Zen').platformId === '76561198000000001', fc('Zen') && fc('Zen').platformId);
  send('set_facecams_enabled', { enabled: false });
  check('the Show on HUD switch reaches state', await until(() => state.facecamsEnabled === false));
  send('set_facecams_enabled', { enabled: true });
  await until(() => state.facecamsEnabled === true);

  console.log('\nLAN seats');
  send('lan_seats_set', { enabled: true, perSide: 3 });
  const seat = (id) => ((state.lanSeats && state.lanSeats.seats) || []).find((x) => x.id === id);
  check('turning seats on makes 6 seats with their own links', await until(() => state.lanSeats && state.lanSeats.seats.length === 6 && seat('a1').joinUrl.includes('push=seat_a1') && seat('b1').viewUrl.includes('view=seat_b1')), JSON.stringify(state.lanSeats && state.lanSeats.seats && state.lanSeats.seats[0]));
  const a1Link = seat('a1').viewUrl;
  send('lan_seats_set', { names: { a1: 'PC 1' } });
  check('seat links stay the same between changes', await until(() => seat('a1').label === 'PC 1' && seat('a1').viewUrl === a1Link));
  send('lan_seat_assign', { seatId: 'a2', name: 'Zen' });
  check('seating a player gives them the seat camera', await until(() => fc('Zen') && fc('Zen').link === seat('a2').viewUrl && fc('Zen').seatId === 'a2'), JSON.stringify(fc('Zen')));
  send('lan_seat_assign', { seatId: 'b1', name: 'Zen' });
  check('moving seats frees the old seat and follows the new one', await until(() => !state.lanSeats.assign.a2 && state.lanSeats.assign.b1 === 'Zen' && fc('Zen').link === seat('b1').viewUrl));
  send('lan_seat_link', { seatId: 'b1', link: 'https://capture.example/seat-b1' });
  check('a custom seat link carries to whoever sits there', await until(() => fc('Zen') && fc('Zen').link === 'https://capture.example/seat-b1'));
  const stateFile = path.join(TMP, 'data', 'state.json');
  let diskLan = {};
  await until(() => { diskLan = (JSON.parse(fs.readFileSync(stateFile, 'utf8')).lanSeats) || {}; return diskLan.links && diskLan.links.b1; }, 6000);
  check('seats are saved without the derived seat list', diskLan.enabled === true && diskLan.rooms && diskLan.rooms.a && !diskLan.seats, JSON.stringify(Object.keys(diskLan)));
  send('lan_seats_clear', {});
  check('clearing seats for the next match removes the seat cameras', await until(() => Object.keys(state.lanSeats.assign).length === 0 && !(state.facecams || []).some((f) => f.seatId)));

  // Seat helper, for real: a fake Rocket League Stats API (the seat PC's own game) reports "Zen" as
  // the local player; the downloaded helper runs in PowerShell and the server seats Zen at A1.
  send('lan_seats_agent', { enabled: true, port: Number(process.env.NE_LAN_AGENT_PORT) });
  check('seat helpers start the LAN listener', await until(() => state.lanSeats.agent.enabled && state.lanSeats.agent.token && !state.lanSeats.agentError), state.lanSeats.agentError);
  const bad = await new Promise((resolve) => {
    const r = http.request({ host: '127.0.0.1', port: Number(process.env.NE_LAN_AGENT_PORT), path: '/seat', method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => { res.resume(); resolve(res.statusCode); });
    r.on('error', () => resolve(0)); r.end(JSON.stringify({ token: 'wrong'.padEnd(32, '0'), seat: 'a1', name: 'Hacker' }));
  });
  check('a check-in without the token is refused', bad === 403 && !state.lanSeats.assign.a1, 'status ' + bad);
  const helper = await request('GET', '/api/lan-seats/helper?seat=a1');
  const enc = (helper.text.match(/-EncodedCommand (\S+)/) || [])[1];
  check('each seat gets a double-click helper', helper.status === 200 && !!enc && helper.text.startsWith('@echo off') && helper.text.length < 8000, 'status ' + helper.status + ', length ' + (helper.text || '').length);
  if (enc) {
    const net = require('net');
    const fakeRL = net.createServer((sock) => {
      const tick = (name, replay) => sock.write(JSON.stringify({ Event: 'UpdateState', Data: JSON.stringify({ Players: [{ Name: 'Zen', TeamNum: 0 }, { Name: 'Vatira', TeamNum: 1 }], Game: { bReplay: !!replay, bHasTarget: true, Target: { Name: name, TeamNum: 0 } } }) }) + '\n');
      let n = 0; const iv = setInterval(() => { n++; tick(n < 4 ? 'Vatira' : 'Zen', n < 4); if (n > 40) clearInterval(iv); }, 200);
      sock.on('error', () => clearInterval(iv)); sock.on('close', () => clearInterval(iv));
    });
    await new Promise((r) => fakeRL.listen(0, '127.0.0.1', r));
    const script = Buffer.from(enc, 'base64').toString('utf16le').replace(/\$StatsPort = \d+/, '$StatsPort = ' + fakeRL.address().port);
    const ps1 = path.join(TMP, 'helper-test.ps1');
    fs.writeFileSync(ps1, script);
    const child = require('child_process').spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { stdio: 'ignore', windowsHide: true });
    check('the helper seats the player its own game reports (and ignores goal replays)', await until(() => state.lanSeats.assign.a1 === 'Zen' && state.lanSeats.seen.a1 && state.lanSeats.seen.a1.name === 'Zen', 20000), JSON.stringify({ assign: state.lanSeats.assign, seen: state.lanSeats.seen }));
    check('the seated player gets the seat camera', fc('Zen') && fc('Zen').link === seat('a1').viewUrl);
    try { child.kill(); } catch (e) {}
    fakeRL.close();
  }
  send('lan_seats_agent', { enabled: false });
  send('lan_seats_set', { enabled: false });
  await until(() => state.lanSeats.enabled === false);

  console.log('\nbreak timer');
  send('set_break', { visible: true, seconds: 300 });
  check('break goes on air with a 5 minute countdown', await until(() => state.breakScreen && state.breakScreen.visible && Math.abs(state.breakScreen.endsAt - Date.now() - 300000) < 5000));
  send('set_break', { seconds: 240 });
  check('the dock\'s -1 min keeps it on air', await until(() => state.breakScreen.visible && Math.abs(state.breakScreen.endsAt - Date.now() - 240000) < 5000));
  send('set_break', { visible: false });
  check('break comes off air', await until(() => !state.breakScreen.visible));

  console.log('\nsecurity');
  const evil = await request('GET', '/api/time', null, { Origin: 'https://evil.example' });
  check('foreign web origin is refused', evil.status === 403, 'status ' + evil.status);
  const own = await request('GET', '/api/time');
  check('local caller is served', own.status === 200, 'status ' + own.status);

  console.log('\nstreamlabs');
  const sl = fakeStreamlabs({ port: 3159 });
  await new Promise((r) => sl.wss.once('listening', r));
  send('set_obs_settings', { enabled: true, app: 'streamlabs', slobsUrl: 'ws://127.0.0.1:3159', slobsToken: TOKEN });
  check('connects to Streamlabs', await until(() => state.obs.connected && state.obs.app === 'streamlabs', 8000), JSON.stringify({ c: state.obs.connected, e: state.obs.lastError }));
  check('scene list comes from Streamlabs', await until(() => (state.obs.availableScenes || []).includes('Break')), JSON.stringify(state.obs.availableScenes));
  check('program scene reported', state.obs.currentScene === 'Main', state.obs.currentScene);
  check('token is not broadcast', !JSON.stringify(state).includes(TOKEN) && state.obs.hasSlobsToken === true);
  send('obs_switch_scene', { sceneName: 'Break' });
  check('scene cut reaches Streamlabs', await until(() => sl.activeName() === 'Break' && state.obs.currentScene === 'Break'), JSON.stringify({ slobs: sl.activeName(), app: state.obs.currentScene }));
  replies.length = 0;
  send('obs_add_overlay', { sourceName: 'NE Graphics', url: 'http://localhost:' + HTTP + '/gfx.html', width: 1920, height: 1080 });
  const addOk = await until(() => replies.some((m) => m.type === 'obs-ensure-result'), 8000);
  const addMsg = (replies.find((m) => m.type === 'obs-ensure-result') || {}).data || {};
  check('Add to OBS works on Streamlabs', addOk && addMsg.ok, addMsg.message);
  check('overlay is the top layer', sl.order('Break')[0] === 'NE Graphics', JSON.stringify(sl.order('Break')));
  await wait(600);
  const disk = fs.readFileSync(path.join(TMP, 'data', 'state.json'), 'utf8');
  check('app choice saved to disk', /"app":\s*"streamlabs"/.test(disk));
  check('token is encrypted on disk', disk.includes('slobsToken') && !disk.includes('"' + TOKEN + '"'));
  send('set_obs_settings', { enabled: false, app: 'obs' });
  check('switching back to OBS drops Streamlabs', await until(() => !state.obs.connected && state.obs.app === 'obs'));
  sl.close();

  console.log('\nreplays');
  const src = path.join(TMP, 'replay-test.mp4');
  fs.writeFileSync(src, Buffer.alloc(2048, 1));
  const imp = await request('POST', '/api/clips/import-file', { filePath: src, label: 'Goal' });
  const clip = imp.json && imp.json.clip;
  check('import puts a moment in the library', imp.status === 200 && clip && clip.folder === 'replays', imp.text && imp.text.slice(0, 160));
  if (clip) {
    send('clip_copy_folder', { id: clip.id, folder: 'highlights' });
    check('star copies it to Highlights with copiedFrom', await until(() => clips && clips.library.some((c) => c.folder === 'highlights' && c.copiedFrom === clip.id)));
    const copy = clips.library.find((c) => c.copiedFrom === clip.id);
    send('clip_remove', { id: copy.id });
    check('unstar removes only the copy', await until(() => !clips.library.some((c) => c.id === copy.id) && clips.library.some((c) => c.id === clip.id)));
    send('montage_create', { name: 'E2E reel', clipIds: [clip.id], folder: 'replays' });
    await until(() => clips.montages && clips.montages.some((m) => m.name === 'E2E reel'));
    send('clip_remove', { id: clip.id });
    check('deleting a clip takes it out of the playlists using it', await until(() => { const m = clips.montages.find((x) => x.name === 'E2E reel'); return m && !(m.clipIds || []).length; }), JSON.stringify((clips.montages || []).map((m) => m.clipIds)));
  }

  console.log('\nMario Kart (race lobby)');
  const gameBeforeMk = state.activeGame;
  send('set_active_game', { game: 'mario-kart' });
  await until(() => state.activeGame === 'mario-kart');
  check('Mario Kart takes the lobby board: race mode, solo, 12-racer points table',
    await until(() => state.br && state.br.game === 'mario-kart' && state.brMeta && state.brMeta.mode && state.brMeta.mode.race && state.br.teamFormat === 'solo'
      && state.br.scoringPreset === 'mk8dx' && state.br.scoring.killPoints === 0 && state.br.scoring.placementPoints.join(',') === '15,12,10,9,8,7,6,5,4,3,2,1'),
    JSON.stringify([state.br && state.br.game, state.brMeta && state.brMeta.mode, state.br && state.br.scoringPreset]));
  send('clear_br_results', { scope: 'all' });
  [['Mario', 1], ['Luigi', 2], ['Peach', 3]].forEach(([team, placement]) => send('set_br_result', { match: 1, team, placement }));
  [['Luigi', 1], ['Mario', 2], ['Peach', 12]].forEach(([team, placement]) => send('set_br_result', { match: 2, team, placement }));
  const mkPts = () => Object.fromEntries((state.br.standings || []).map((t) => [t.name, t.pts]));
  check('race points add up over the races (1st 15, 2nd 12, 12th 1)', await until(() => mkPts().Mario === 27 && mkPts().Luigi === 27 && mkPts().Peach === 11), JSON.stringify(mkPts()));
  send('clear_br_results', { scope: 'all' });
  // team wars: a 2v2 team's result is both racers' places, scored as the sum (1st 15 + 4th 9)
  send('set_br_result', { match: 1, team: 'Mushroom Kingdom', placements: [1, 4] });
  send('set_br_result', { match: 1, team: 'Koopa Troop', placements: [2, 3] });
  check('team wars: a team scores the sum of its racers\' places', await until(() => mkPts()['Mushroom Kingdom'] === 24 && mkPts()['Koopa Troop'] === 22), JSON.stringify(mkPts()));
  check('and its best place counts as the team\'s place', (state.br.standings.find((t) => t.name === 'Mushroom Kingdom') || {}).wins === 1, JSON.stringify(state.br.standings[0]));
  send('clear_br_results', { scope: 'all' });
  send('set_br_mode', { mode: 'mkw-24' });
  check('Mario Kart World mode moves the board onto the 24-place in-game table (13th 5, 24th 1)',
    await until(() => state.br.scoringPreset === 'mkw24' && state.br.scoring.placementPoints.length === 24 && state.br.scoring.placementPoints[12] === 5 && state.br.scoring.placementPoints[23] === 1),
    JSON.stringify([state.br.scoringPreset, state.br.scoring.placementPoints]));
  send('set_br_mode', { mode: 'mk8dx-12' });
  await until(() => state.br.scoringPreset === 'mk8dx');
  send('set_active_game', { game: 'fortnite' });
  check('back on Fortnite the board takes a Fortnite table again', await until(() => state.br.game === 'fortnite' && state.br.scoringPreset === 'fncsFinals' && state.br.scoring.killPoints > 0), JSON.stringify([state.br.game, state.br.scoringPreset]));
  if (gameBeforeMk) send('set_active_game', { game: gameBeforeMk });
  await until(() => state.activeGame === gameBeforeMk);

  console.log('\nTekken 3v3 custom stock FT10 (stock battle)');
  {
    const sbs = () => state.stockBattle || {};
    const left = (k) => (sbs()[k].players || []).map((p) => p.left).join(',');
    send('set_stock_battle', { total: 10, size: 3 });
    send('set_stock_battle', { side: 'blue', players: [{ name: 'Point', alloc: 2 }, { name: 'Mid', alloc: 3 }, { name: 'Anchor', alloc: 5 }], active: 0 });
    send('set_stock_battle', { side: 'orange', players: [{ name: 'O1', alloc: 4 }, { name: 'O2', alloc: 3 }, { name: 'O3', alloc: 3 }], active: 0 });
    send('stock_battle_reset');
    check('each team splits 10 stocks over 3 players', await until(() => left('blue') === '2,3,5' && left('orange') === '4,3,3'), left('blue') + ' / ' + left('orange'));
    send('stock_battle_game', { loser: 'blue' });
    send('stock_battle_game', { loser: 'blue' });
    check('the player who loses their last stock rotates out; the next teammate goes in', await until(() => left('blue') === '0,3,5' && sbs().blue.active === 1), JSON.stringify(sbs().blue));
    send('set_stock_battle', { side: 'blue', active: 2 });
    check('the team can tag in a different teammate', await until(() => sbs().blue.active === 2));
    send('stock_battle_undo');
    check('Undo puts the last stock back', await until(() => left('blue') === '1,3,5'), left('blue'));
    for (let i = 0; i < 10; i++) send('stock_battle_game', { loser: 'orange' });
    check('first team to take all 10 of the other team stocks wins the set', await until(() => sbs().winner === 'blue' && left('orange') === '0,0,0'), JSON.stringify([sbs().winner, left('orange')]));
    send('stock_battle_reset', { clearNames: true });
  }

  console.log('\nmatch format (series / points / stocks)');
  {
    const before = { game: state.activeGame, bestOf: state.bestOf, label: state.seriesLabel, sb: JSON.stringify(state.stockBattle) };
    const mfm = () => (state.matchFormatMeta || {});
    send('set_active_game', { game: 'tekken8' });
    await until(() => state.activeGame === 'tekken8');
    check('Tekken offers all three kinds, without Mario Kart\'s own tables', await until(() => ['series', 'points', 'stocks'].every((k) => (mfm().presets || []).some((p) => p.kind === k)) && !(mfm().presets || []).some((p) => /^mk/.test(p.id))),
      JSON.stringify((mfm().presets || []).map((p) => p.id)));
    send('set_match_format', { preset: 'ft3' });
    check('First to 3 sets the series engine: best of 5, first-to wording', await until(() => state.bestOf === 5 && state.seriesLabel === 'ft' && mfm().current && mfm().current.preset === 'ft3'),
      JSON.stringify([state.bestOf, state.seriesLabel, mfm().current]));
    send('set_best_of', { value: 11 });
    check('any length typed in: first to 6 is best of 11, and the picker reads it as First to 6', await until(() => state.bestOf === 11 && mfm().current && mfm().current.name === 'First to 6' && mfm().current.custom),
      JSON.stringify([state.bestOf, mfm().current]));
    send('set_best_of', { value: 'junk' });
    await new Promise((r) => setTimeout(r, 200));
    check('junk is ignored, not turned into a Bo5', state.bestOf === 11, String(state.bestOf));
    send('set_match_format', { preset: 'koth-3' });
    check('King of the Hill sets the stock engine: 3 a team, one life each', await until(() => state.stockBattle.total === 3 && state.stockBattle.blue.players.map((p) => p.alloc).join(',') === '1,1,1' && mfm().current.kind === 'stocks'),
      JSON.stringify([state.stockBattle.total, state.stockBattle.blue.players, mfm().current]));
    send('stock_battle_reset');
    send('stock_battle_game', { loser: 'orange' });
    check('and the stock count is the series score every scoreboard reads (FT3, 1-0)', await until(() => state.bestOf === 5 && state.seriesLabel === 'ft' && state.series.blue === 1 && state.series.orange === 0),
      JSON.stringify([state.bestOf, state.seriesLabel, state.series]));
    send('adjust_series', { side: 'blue', delta: 1 });
    check('a score +1 (Dashboard, dock, Stream Deck) in a stock set is the other team losing a game', await until(() => state.series.blue === 2 && state.stockBattle.orange.players.filter((p) => p.left > 0).length === 1),
      JSON.stringify([state.series, state.stockBattle.orange.players.map((p) => p.left)]));
    send('adjust_series', { side: 'blue', delta: -1 });
    check('and a -1 takes that game back', await until(() => state.series.blue === 1 && state.stockBattle.orange.players.filter((p) => p.left > 0).length === 2),
      JSON.stringify([state.series, state.stockBattle.orange.players.map((p) => p.left)]));
    send('set_active_game', { game: 'rocket-league' });
    await until(() => state.activeGame === 'rocket-league');
    send('adjust_series', { side: 'blue', delta: 1 });
    check('on a series game the score button is a plain score again', await until(() => state.series.blue >= 1 && state.stockBattle.orange.players.filter((p) => p.left > 0).length === 2),
      JSON.stringify([state.series, state.stockBattle.orange.players.map((p) => p.left)]));
    send('reset_series');
    send('set_match_format', { preset: 'lobby-custom' });
    check('a points format on Rocket League opens the points board for it', await until(() => state.br.game === 'rocket-league' && (state.brMeta.lobbyGames || []).includes('rocket-league') && state.brMeta.mode && state.brMeta.mode.id === 'points'),
      JSON.stringify([state.br.game, state.brMeta.lobbyGames, state.brMeta.mode]));
    send('set_match_format', { preset: 'bo5' });
    check('and back on a series the board closes again', await until(() => !(state.brMeta.lobbyGames || []).includes('rocket-league') && state.bestOf === 5));
    send('set_active_game', { game: 'tekken8' });
    await until(() => state.activeGame === 'tekken8');
    send('set_match_format', { preset: 'koth-3' });
    await until(() => ((state.matchFormat || {}).byGame || {}).tekken8 === 'koth-3');
    send('set_match_format', { preset: 'mkw-gp' });
    await new Promise((r) => setTimeout(r, 300));
    check('a format the game does not offer is refused', state.matchFormat.byGame.tekken8 === 'koth-3', JSON.stringify(state.matchFormat));
    send('set_active_game', { game: 'mario-kart' });
    await until(() => state.activeGame === 'mario-kart');
    check('each game keeps its own format: Mario Kart is on races, not Tekken\'s stock battle', await until(() => mfm().current && mfm().current.kind === 'points'), JSON.stringify(mfm().current));
    send('set_match_format', { preset: 'mkw-gp' });
    check('MKW Grand Prix sets the race board: MKW mode, 24-place table, 4 races', await until(() => state.br.mode === 'mkw-24' && state.br.scoringPreset === 'mkw24' && state.br.format.matches === 4),
      JSON.stringify([state.br.mode, state.br.scoringPreset, state.br.format]));
    send('set_match_format', { preset: 'mk8dx-gp' });
    await until(() => state.br.mode === 'mk8dx-12');
    send('set_match_format', { preset: '' });
    send('set_active_game', { game: 'tekken8' });
    await until(() => state.activeGame === 'tekken8');
    check('and Tekken still has its stock battle when you come back', await until(() => (state.matchFormatMeta.current || {}).preset === 'koth-3'), JSON.stringify(state.matchFormatMeta.current));
    send('set_match_format', { preset: '' });
    send('set_active_game', { game: 'rocket-league' });
    await until(() => state.activeGame === 'rocket-league');
    send('set_match_format', { preset: '' });
    send('set_active_game', { game: before.game });
    await until(() => state.activeGame === before.game);
    send('set_best_of', { value: before.bestOf });
    if (before.label) send('set_series_label', { label: before.label });
    send('stock_battle_reset', { clearNames: true });
  }

  console.log('\ncrew, cameras and the live league');
  send('add_crew_member', { name: 'E2E Caster', handle: 'e2ecaster' });
  send('save_caster_to_library', { name: 'E2E Caster', handle: 'e2ecaster' });
  await until(() => (state.crew || []).some((c) => c.name === 'E2E Caster') && (state.casters.library || []).some((c) => c.name === 'E2E Caster'));
  send('delete_all_crew', {});
  check('Delete all crew also removes them from the Hosts library', await until(() => !(state.crew || []).length && !(state.casters.library || []).some((c) => c.name === 'E2E Caster')));
  send('save_facecam', { name: 'E2E Cam', link: 'https://vdo.ninja/?view=e2e' });
  await until(() => fs.existsSync(path.join(TMP, 'data', 'facecams.json')) && /E2E Cam/.test(fs.readFileSync(path.join(TMP, 'data', 'facecams.json'), 'utf8')));
  send('delete_facecam', { name: 'E2E Cam' });
  const dismissedF = path.join(TMP, 'data', 'facecams-dismissed.json');
  check('a deleted camera mapping is kept off the check-in auto-map', await until(() => fs.existsSync(dismissedF) && JSON.parse(fs.readFileSync(dismissedF, 'utf8')).includes('E2E Cam')));
  send('save_facecam', { name: 'E2E Cam', link: 'https://vdo.ninja/?view=e2e2' });
  check('and mapping it again by hand lifts that', await until(() => !JSON.parse(fs.readFileSync(dismissedF, 'utf8')).includes('E2E Cam')));
  send('set_leagues', { leagues: [...(state.leagues || []), { id: 'lg_e2e', name: 'E2E League', teams: [{ id: 't1', name: 'Alpha' }, { id: 't2', name: 'Beta' }], schedule: [] }] });
  await until(() => (state.leagues || []).some((l) => l.id === 'lg_e2e'));
  send('competition_set_live', { leagueId: 'lg_e2e' });
  await until(() => state.competition && state.competition.leagueId === 'lg_e2e');
  const followed = state.standings.source === 'league';
  send('competition_set_live', { leagueId: '' });
  check('Take off air releases the standings board too', await until(() => state.standings.source !== 'league' && !(state.standings.rows || []).length), JSON.stringify([followed, state.standings.source, (state.standings.rows || []).length]));
  send('set_leagues', { leagues: (state.leagues || []).filter((l) => l.id !== 'lg_e2e') });
  send('adjust_series', { side: 'blue', delta: 1 });
  await until(() => state.series.blue >= 1);
  send('set_winner', { side: 'blue', visible: true });
  await until(() => state.winner.visible);
  send('reset_series', {});
  check('a Winner graphic on air at a series change keeps the finished result', await until(() => state.winner.frozen && state.winner.name), JSON.stringify(state.winner));
  send('set_winner', { visible: false });
  await until(() => !state.winner.visible);
  send('set_winner', { visible: true });
  check('shown again later, it no longer names the last match team', await until(() => state.winner.visible && !state.winner.name && !state.winner.frozen), JSON.stringify(state.winner));
  send('set_winner', { visible: false });
  send('set_winner', { style: 'depth' });
  send('set_intro', { matchupLook: 'split', showRealName: true });
  send('set_break', { titleOnly: true });
  await until(() => state.winner.style === 'depth' && state.intro.matchupLook === 'split' && state.breakScreen.titleOnly);
  const fontBefore = state.fontFamily;
  send('reset_all', {});
  await until(() => state.teams.blue.name === 'BLUE TEAM');
  check('Reset All keeps the looks (winner style, matchup look, real names, Title only, font)',
    state.winner.style === 'depth' && state.intro.matchupLook === 'split' && state.intro.showRealName === true && state.breakScreen.titleOnly === true && state.fontFamily === fontBefore,
    JSON.stringify([state.winner.style, state.intro.matchupLook, state.intro.showRealName, state.breakScreen.titleOnly, state.fontFamily, fontBefore]));
  send('set_winner', { style: 'slam' }); send('set_intro', { matchupLook: 'vs' }); send('set_break', { titleOnly: false });

  console.log('\ncontrol API (/api/v1)');
  send('competition_api_key', {});
  check('panel gets an API key', await until(() => replies.some((m) => m.type === 'competition_result' && m.data && m.data.key), 4000));
  const key = ((replies.find((m) => m.type === 'competition_result' && m.data && m.data.key) || {}).data || {}).key;
  const auth = { Authorization: 'Bearer ' + key };
  const noKey = await request('POST', '/api/v1/control/score', { side: 'blue', delta: 1 });
  check('control without a key is refused', noKey.status === 401, String(noKey.status));
  const list = await request('GET', '/api/v1/control', null, auth);
  check('action list is self-describing', list.status === 200 && list.json && list.json.actions.some((a) => a.action === 'score' && a.body), list.text && list.text.slice(0, 160));
  await request('POST', '/api/v1/control/series-reset', {}, auth);
  await request('POST', '/api/v1/control/best-of', { value: 5 }, auth);
  const sc = await request('POST', '/api/v1/control/score', { side: 'orange', delta: 1 }, auth);
  check('score adds a game win', sc.status === 200 && sc.json.state.teams.orange.score === 1 && sc.json.state.gameNumber === 2, sc.text && sc.text.slice(0, 200));
  const tm = await request('POST', '/api/v1/control/team', { side: 'blue', name: 'Api Testers', color: '#112233' }, auth);
  check('team goes on a side', tm.status === 200 && tm.json.state.teams.blue.name.toUpperCase() === 'API TESTERS', tm.text && tm.text.slice(0, 200));
  const badTeam = await request('POST', '/api/v1/control/team', { side: 'left' }, auth);
  check('a bad body is a 400 that says what it wants', badTeam.status === 400 && /side/.test(badTeam.json.error), badTeam.text);
  const gx = await request('POST', '/api/v1/control/graphic', { key: 'standings' }, auth);
  check('graphic goes on air', gx.status === 200 && gx.json.state.graphic === 'standings', gx.text && gx.text.slice(0, 200));
  const br = await request('POST', '/api/v1/control/break', { visible: true, title: 'BACK SOON', seconds: 300 }, auth);
  check('break screen with a countdown', br.status === 200 && br.json.state.break.visible && br.json.state.break.endsAt > Date.now(), br.text && br.text.slice(0, 200));
  const bo21 = await request('POST', '/api/v1/control/best-of', { value: 21 }, auth);
  check('best-of takes any length', bo21.status === 200 && bo21.json.state.bestOf === 21, bo21.text && bo21.text.slice(0, 160));
  const fmt = await request('POST', '/api/v1/control/format', { preset: 'ft3' }, auth);
  check('format picks how the match is scored and state reads it back', fmt.status === 200 && fmt.json.state.format.preset === 'ft3' && fmt.json.state.bestOf === 5 && fmt.json.state.format.presets.some((p) => p.kind === 'stocks'),
    fmt.text && fmt.text.slice(0, 240));
  await request('POST', '/api/v1/control/format', { preset: '' }, auth);
  const st = await request('GET', '/api/v1/state', null, auth);
  check('state lists graphics and brand kits', st.status === 200 && Array.isArray(st.json.state.graphics) && st.json.state.graphics.includes('standings') && Array.isArray(st.json.state.brandKits));
  const unk = await request('POST', '/api/v1/control/nuke', {}, auth);
  check('unknown action is a 404', unk.status === 404);
  await request('POST', '/api/v1/control/break', { visible: false }, auth);
  await request('POST', '/api/v1/control/graphic', { key: null }, auth);

  console.log('\ndesk camera links');
  send('desk_cam_link', { slot: 4 });
  check('an empty seat says so', await until(() => replies.some((m) => m.type === 'desk-cam-link' && m.data && m.data.ok === false && /Nobody/.test(m.data.error))));
  send('save_caster_to_library', { name: 'E2E Caster', kind: 'caster', deskSlot: 1 });
  await until(() => ((state.casters && state.casters.lineup) || []).some((e) => Number(e.slot) === 1 && e.libraryId), 4000);
  send('desk_cam_link', { slot: 1 });
  const camOk = await until(() => replies.some((m) => m.type === 'desk-cam-link' && m.data && m.data.slot === 1), 4000);
  const cam = ((replies.filter((m) => m.type === 'desk-cam-link' && m.data && m.data.slot === 1).pop()) || {}).data || {};
  check('a filled seat gets a join link into the desk room', camOk && /push=/.test(cam.joinUrl || '') && /view=/.test(cam.viewUrl || ''), JSON.stringify(cam).slice(0, 200) + ' lineup=' + JSON.stringify((state.casters || {}).lineup).slice(0, 200));
  check('the join link never rides the state broadcast', !JSON.stringify(state.casters || {}).includes(cam.joinUrl || '@@none@@'));

  console.log('\ncustom overlays');
  send('custom_overlay_save', { reqId: 'r1', overlay: { name: 'E2E bug', elements: [{ type: 'text', x: 10, y: 10, w: 400, h: 80, text: { bind: 'team.blue.name' } }] } });
  const coOk = await until(() => replies.some((m) => m.type === 'custom-overlay-saved' && m.data && m.data.reqId === 'r1'), 4000);
  const coSaved = ((replies.find((m) => m.type === 'custom-overlay-saved' && m.data && m.data.reqId === 'r1') || {}).data || {});
  check('a layout saves over the WS', coOk && coSaved.ok && coSaved.overlay && coSaved.overlay.id, JSON.stringify(coSaved).slice(0, 160));
  const coId = coSaved.overlay && coSaved.overlay.id;
  check('the list rides the library tier', await until(() => (state.customOverlays || []).some((o) => o.id === coId && o.name === 'E2E bug')));
  check('its change counter rides the live tier', !!(state.customOverlayRevs && state.customOverlayRevs[coId]));
  const coGet = await request('GET', '/api/custom-overlays/' + coId);
  check('OBS can fetch the layout', coGet.status === 200 && coGet.json.overlay.elements.length === 1);
  const coPage = await request('GET', '/custom.html?id=' + coId);
  check('the OBS page is served', coPage.status === 200 && /custom-render\.js/.test(coPage.text));
  const coRender = await request('GET', '/custom-render.js');
  check('the shared renderer is served', coRender.status === 200 && /CustomOverlay/.test(coRender.text));
  send('custom_overlay_delete', { id: coId });
  check('delete removes it everywhere', await until(() => !(state.customOverlays || []).some((o) => o.id === coId) && /^deleted-/.test(String((state.customOverlayRevs || {})[coId] || ''))));   // a tombstone rev so open OBS sources clear themselves
  const coGone = await request('GET', '/api/custom-overlays/' + coId);
  check('a deleted overlay 404s', coGone.status === 404);

  // Work only the main process can do, asked for by the server (directly, or over the process link).
  console.log('\nmain-process services');
  const thumb = await request('GET', '/api/overlay-thumb?file=scorebar.html');
  check('an overlay thumbnail renders offscreen', thumb.status === 200 && String(thumb.text || '').slice(1, 4) === 'PNG', thumb.status);
  send('lol_ocr_displays');
  check('screen capture lists the displays', await until(() => replies.some((m) => m.type === 'lol_ocr_displays' && Array.isArray(m.displays) && m.displays.length > 0)));

  // A desk caster's own camera link: mapped so the overlay, Cam link and the monitor follow it.
  console.log('\ncaster camera link');
  {
    const seat = () => ((state.casters && state.casters.list) || []).find((x) => Number(x.slot) === 1) || {};
    send('save_caster_to_library', { name: 'E2E Caster', kind: 'caster', deskSlot: 1 });
    await until(() => seat().name === 'E2E Caster', 5000);
    send('set_caster_cam_link', { slot: 1, url: 'https://vdo.ninja/?room=e2eroom&push=e2ecam&password=pw1' });
    check('a VDO.Ninja link sets the seat stream id and room', await until(() => seat().streamId === 'e2ecam' && seat().room === 'e2eroom', 5000), JSON.stringify(seat()));
    check('the overlay gets the VIEW of that stream, not the push page', /view=e2ecam/.test(seat().camUrl || '') && !/push=/.test(seat().camUrl || '') && seat().camLink === 'vdo', seat().camUrl);
    replies.length = 0;
    send('desk_cam_link', { slot: 1 });
    await until(() => replies.some((m) => m.type === 'desk-cam-link'), 4000);
    const link = (replies.find((m) => m.type === 'desk-cam-link') || {}).data || {};
    check('Cam link hands the caster a join link into their own room', /push=e2ecam/.test(link.joinUrl || '') && /room=e2eroom/.test(link.joinUrl || ''), JSON.stringify(link));
    replies.length = 0;
    send('desk_cam_links', {});
    await until(() => replies.some((m) => m.type === 'desk-cam-links'), 4000);
    const all = ((replies.find((m) => m.type === 'desk-cam-links') || {}).data || {}).links || [];
    check('Copy all camera links returns every seat with its join link', all.some((x) => x.slot === 1 && x.label && /push=e2ecam/.test(x.joinUrl || '')), JSON.stringify(all));
    const links = await request('GET', '/api/vdo/links?peek=1');
    check('the live monitor watches their room', !!(links.json && (links.json.customRooms || []).some((r) => r.room === 'e2eroom' && /director=e2eroom/.test(r.directorUrl))), JSON.stringify(links.json && links.json.customRooms));
    send('set_caster_cam_link', { slot: 1, url: 'https://player.twitch.tv/?channel=somecaster&parent=localhost' });
    check('any other link shows as-is on the overlay', await until(() => seat().camLink === 'url' && /twitch/.test(seat().camUrl || ''), 5000), JSON.stringify(seat()));
    send('set_caster_cam_link', { slot: 1, url: '' });
    check('clearing it goes back to the desk room', await until(() => !seat().camLink && seat().room && seat().room !== 'e2eroom' && /view=/.test(seat().camUrl || ''), 5000), JSON.stringify(seat()));
  }

  // Event hub: a JSON feed loaded from the Event page is THE event (card, Refresh, Unload), and the
  // one Unload clears it and takes its league off air.
  console.log('\nevent hub: feed as the event, one Unload');
  {
    const doc = { format: 'ne-competition', version: 1, competition: { id: 'e2e-hub', name: 'E2E Hub League', game: 'rocket-league' },
      teams: [{ id: 'a', name: 'Alpha Hub' }, { id: 'b', name: 'Bravo Hub' }],
      matches: [{ id: 'm1', teamA: 'a', teamB: 'b', scheduledAt: new Date(Date.now() + 86400000).toISOString(), bestOf: 3 }] };
    const feed = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(doc)); });
    await new Promise((r) => feed.listen(0, '127.0.0.1', r));
    const url = 'http://127.0.0.1:' + feed.address().port + '/league.json';
    send('competition_link', { type: 'feed', url, goLive: true, asEvent: true });
    const loaded = await until(() => state.activeEvent && state.activeEvent.platform === 'feed', 8000);
    check('a feed loaded from the Event page becomes the active event', loaded, JSON.stringify(state.activeEvent));
    check('its name and teams are on the event card', state.activeEvent && state.activeEvent.name === 'E2E Hub League' && state.activeEvent.numEntrants === 2, JSON.stringify(state.activeEvent));
    check('and its league is on air', !!(state.competition && state.competition.leagueId));
    // the event remembers its brand kit: pick one while it is loaded, load it again later, it is back
    send('save_brand_kit', { name: 'E2E Event Kit' });
    await until(() => (state.brandKits || []).some((k) => k.name === 'E2E Event Kit'));
    const evKit = (state.brandKits || []).find((k) => k.name === 'E2E Event Kit');
    send('activate_brand_kit', { id: evKit.id });
    await until(() => state.activeBrandKitId === evKit.id);
    send('event_unload');
    await until(() => state.activeEvent && !state.activeEvent.platform, 5000);
    send('activate_brand_kit', { id: null });
    await until(() => !state.activeBrandKitId);
    send('competition_link', { type: 'feed', url, goLive: true, asEvent: true });
    await until(() => state.activeEvent && state.activeEvent.platform === 'feed', 8000);
    check('loading an event again brings back the brand kit it was last broadcast with', await until(() => state.activeBrandKitId === evKit.id, 4000), JSON.stringify([state.activeBrandKitId, state.eventKits]));
    // a show template carries the kit too
    send('save_preset', { name: 'E2E Tpl' });
    await until(() => (state.presets || []).some((p) => p.name === 'E2E Tpl'));
    const tpl = (state.presets || []).find((p) => p.name === 'E2E Tpl');
    send('activate_brand_kit', { id: null });
    await until(() => !state.activeBrandKitId);
    send('load_preset', { id: tpl.id });
    check('loading a show template brings its brand kit', await until(() => state.activeBrandKitId === evKit.id, 4000), JSON.stringify(state.activeBrandKitId));
    // and the rest of the look: a template saved with the split matchup and First to comes back with them
    send('set_intro', { matchupLook: 'split' }); send('set_series_label', { label: 'ft' });
    await until(() => state.intro.matchupLook === 'split' && state.seriesLabel === 'ft');
    send('save_preset', { name: 'E2E Look' });
    await until(() => (state.presets || []).some((p) => p.name === 'E2E Look'));
    send('set_intro', { matchupLook: 'vs' }); send('set_series_label', { label: 'bo' });
    await until(() => state.intro.matchupLook === 'vs' && state.seriesLabel === 'bo');
    send('load_preset', { id: (state.presets || []).find((p) => p.name === 'E2E Look').id });
    check('a show template brings the graphics look back too (matchup look, series wording)', await until(() => state.intro.matchupLook === 'split' && state.seriesLabel === 'ft', 4000), JSON.stringify([state.intro.matchupLook, state.seriesLabel]));
    send('set_intro', { matchupLook: 'vs' }); send('set_series_label', { label: 'bo' });
    send('activate_brand_kit', { id: null });
    send('event_unload');
    check('Unload clears the active event', await until(() => state.activeEvent && !state.activeEvent.platform, 5000), JSON.stringify(state.activeEvent));
    check('and takes the league it put on air off', !(state.competition && state.competition.leagueId));
    feed.close();
  }

  // A brand switch replaces the show text the package captured; Undo puts it back (UX-12).
  console.log('\nbrand switch undo');
  {
    const msgs = () => (state.ticker && state.ticker.messages) || [];
    send('set_ticker', { messages: ['Kit line'] });
    await until(() => msgs()[0] === 'Kit line');
    send('save_brand_kit', { name: 'E2E Undo Kit' });
    await until(() => (state.brandKits || []).some((k) => k.name === 'E2E Undo Kit'));
    const kit = (state.brandKits || []).find((k) => k.name === 'E2E Undo Kit') || {};
    const pkgId = kit.activePackageId || ((kit.packages || [])[0] || {}).id;
    send('capture_package_snapshot', { kitId: kit.id, packageId: pkgId });
    await until(() => ((state.brandKits || []).find((k) => k.id === kit.id) || { packages: [] }).packages.some((p) => p.showSnapshot));
    send('set_ticker', { messages: ['Show line'] });
    await until(() => msgs()[0] === 'Show line');
    const before = state.activeBrandKitId || null;
    send('activate_brand_kit', { id: kit.id });
    check('a switch to a package with a captured setup replaces the ticker', await until(() => msgs()[0] === 'Kit line'), JSON.stringify(msgs()));
    check('Undo is offered for a while', (state.brandUndoUntil || 0) > Date.now());
    send('undo_brand_switch');
    check('Undo puts the show text back', await until(() => msgs()[0] === 'Show line'), JSON.stringify(msgs()));
    check('and the kit that was active before', (state.activeBrandKitId || null) === before && !state.brandUndoUntil);
  }

  if (SERVER_PROCESS && host.inMainProcess) {
    console.log('\nserver process');
    check('the server runs in its own process (it could not start, so the host fell back to main)', false);
  } else if (SERVER_PROCESS) {
    console.log('\nserver process');
    check('the server runs in its own process', host.pid > 0 && host.pid !== process.pid, host.pid);
    // A new secret is written straight away (enc2:), then in the keychain format once main answers.
    send('set_ballchasing_settings', { apiKey: 'e2e-secret-123' });
    check('a new secret is accepted', await until(() => state.ballchasing && state.ballchasing.hasKey));
    await wait(2500);
    // Crash: the host restarts the server and the bridge comes back.
    const oldPid = host.pid;
    try { process.kill(oldPid); } catch (e) {}
    await wait(5000);
    check('a crashed server process is restarted', host.pid > 0 && host.pid !== oldPid, oldPid + ' -> ' + host.pid);
    state = {};
    let back = false;
    try { await connect(); back = await until(() => state.teams && state.ballchasing); } catch (e) {}
    check('the panel can reconnect after the restart', back);
    check('the secret was saved before the crash', !!(state.ballchasing && state.ballchasing.hasKey));
    try { sock.close(); } catch (e) {}
    await host.shutdown();
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(path.join(TMP, 'data', 'state.json'), 'utf8')); } catch (e) {}
    check('secrets end up in the keychain format', /^enc:/.test(saved.ballchasingApiKey || ''), String(saved.ballchasingApiKey || '').slice(0, 6));
    check('a clean stop ends the process', host.pid === 0);
    // A fresh start reads the keychain secret back (main decrypts it before the server loads).
    host = require(path.join(ROOT, 'backend', 'server-host')).startServerProcess(ROOT);
    await wait(4500);
    state = {};
    try { await connect(); } catch (e) {}
    check('the secret survives a restart', await until(() => state.ballchasing && state.ballchasing.hasKey));
    try { sock.close(); } catch (e) {}
    await host.shutdown();
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  try { sock.close(); } catch (e) {}
  setTimeout(() => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {} app.exit(fail ? 1 : 0); }, 300);
});
