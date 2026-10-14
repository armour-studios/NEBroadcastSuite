'use strict';
// Game relay — the small Overwolf companion (companion-overwolf/) on the PC that is in the match
// reads Overwolf's Game Events Provider and posts it here.
//
// Same PC: the relay posts straight to the app's own /api/<game>-gep routes on 127.0.0.1:3000.
// Another PC (an observer seat): the app's API never leaves this machine, so an OPT-IN listener on
// its own port accepts relay posts only, each carrying the pairing code, and hands them to those
// same routes. Nothing else is reachable through it.
//
//   GET  /relay/hello?code=…   pairing check from the relay's settings window
//   POST /relay/hello          heartbeat {code, relayId, version, game, name}
//   POST /relay/<game>         one GEP update; header X-NE-Relay-Code (game = ow | mr | val | r6)
//
// state.gameRelay = { enabled, port, code, error, relays: { <relayId>: { game, version, name, via,
//                     lastSeen, posts } } } — enabled/port/code are saved, the rest is runtime.
const http = require('http');
const os = require('os');
const crypto = require('crypto');

const GAME_ROUTES = { ow: '/api/ow-gep', mr: '/api/mr-gep', val: '/api/val-gep', r6: '/api/r6-gep' };
const GAME_NAMES = { ow: 'Overwatch', mr: 'Marvel Rivals', val: 'Valorant', r6: 'Rainbow Six Siege' };
const MAX_BODY = 64 * 1024;
const STALE_MS = 30 * 1000;   // a relay that has not reported for this long reads as offline

// A short code a producer can read across the room: 8 characters, no 0/O/1/I.
function newCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += abc[b[i] % abc.length];
  return s.slice(0, 4) + '-' + s.slice(4);
}
function sameCode(given, want) {
  const a = Buffer.from(String(given || '').trim().toUpperCase());
  const b = Buffer.from(String(want || ''));
  return b.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}
function defaults() { return { enabled: false, port: 3006, code: '', error: '', addresses: [], relays: {} }; }
// This PC's LAN addresses, for the panel to show the producer what to type into the relay window.
function lanAddresses() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const n of nets[name] || []) {
      if (n && n.family === 'IPv4' && !n.internal && !/^169\.254\./.test(n.address)) out.push(n.address);
    }
  }
  return out.slice(0, 6);
}
function normalize(saved) {
  const d = defaults();
  if (!saved || typeof saved !== 'object') return d;
  const port = Number(saved.port);
  return { ...d, enabled: !!saved.enabled, port: port >= 1024 && port <= 65535 ? Math.round(port) : d.port,
    code: typeof saved.code === 'string' && /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(saved.code) ? saved.code : '' };
}
function forSave(gr) { const g = gr || defaults(); return { enabled: !!g.enabled, port: g.port, code: g.code || '' }; }

// Record a heartbeat or a post from a relay. Returns true when this changed what the panel shows.
function noteRelay(gr, info) {
  const id = String(info.relayId || info.via || 'relay').slice(0, 64);
  const cur = gr.relays[id];
  const next = {
    game: GAME_NAMES[info.game] ? info.game : (cur && cur.game) || '',
    version: String(info.version || (cur && cur.version) || '').slice(0, 20),
    name: String(info.name || (cur && cur.name) || '').slice(0, 64),
    via: info.via === 'lan' ? 'lan' : 'local',
    lastSeen: Date.now(),
    posts: ((cur && cur.posts) || 0) + (info.post ? 1 : 0)
  };
  const shown = (r) => r && [r.game, r.version, r.name, r.via].join('|');
  gr.relays[id] = next;
  // Forget relays that went quiet long ago, so a renamed PC does not linger.
  for (const k of Object.keys(gr.relays)) if (Date.now() - gr.relays[k].lastSeen > 6 * 3600 * 1000) delete gr.relays[k];
  return !cur || shown(cur) !== shown(next) || Date.now() - cur.lastSeen > STALE_MS;
}

module.exports = function createGameRelay(ctx) {
  const { state, saveAppState, broadcastFullState } = ctx;
  let server = null, serverPort = 0;

  function gr() { if (!state.gameRelay) state.gameRelay = defaults(); return state.gameRelay; }

  // Hand one relay post to the app's own route on loopback (same handlers, same validation).
  function forward(route, body) {
    return new Promise((resolve) => {
      const req = http.request({ host: '127.0.0.1', port: ctx.httpPort(), path: route, method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, timeout: 4000 },
      (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', () => resolve(502));
      req.on('timeout', () => { req.destroy(); resolve(504); });
      req.end(body);
    });
  }

  function handle(req, res) {
    const reply = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const url = new URL(req.url, 'http://relay');
    const g = gr();
    if (req.method === 'GET' && url.pathname === '/relay/hello') {
      if (!sameCode(url.searchParams.get('code'), g.code)) return reply(403, { ok: false, error: 'Wrong pairing code' });
      return reply(200, { ok: true, app: 'NE Broadcast Suite', version: ctx.appVersion() });
    }
    const m = url.pathname.match(/^\/relay\/(hello|ow|mr|val|r6)$/);
    if (req.method !== 'POST' || !m) return reply(404, { ok: false });
    let body = '', over = false;
    req.on('data', (c) => { if (over) return; body += c; if (body.length > MAX_BODY) { over = true; reply(413, { ok: false }); req.destroy(); } });
    req.on('end', async () => {
      if (over) return;
      let d; try { d = JSON.parse(body || '{}'); } catch (e) { return reply(400, { ok: false }); }
      const code = m[1] === 'hello' ? d.code : req.headers['x-ne-relay-code'];
      if (!sameCode(code, g.code)) return reply(403, { ok: false, error: 'Wrong pairing code' });
      if (m[1] === 'hello') {
        if (noteRelay(g, { ...d, via: 'lan' })) broadcastFullState();
        return reply(200, { ok: true, app: 'NE Broadcast Suite', version: ctx.appVersion() });
      }
      const status = await forward(GAME_ROUTES[m[1]], body);
      const relayId = String(req.headers['x-ne-relay-id'] || '');
      if (relayId && noteRelay(g, { relayId, game: m[1], via: 'lan', post: true })) broadcastFullState();
      reply(status === 200 ? 200 : 502, { ok: status === 200 });
    });
  }

  // Start / stop / move the listener to match the settings.
  function apply() {
    const g = gr();
    g.addresses = lanAddresses();
    if (g.enabled && !g.code) { g.code = newCode(); saveAppState(); }
    if (server && (!g.enabled || serverPort !== g.port)) { try { server.close(); } catch (e) {} server = null; serverPort = 0; g.error = ''; }
    if (!g.enabled || server) return;
    const srv = http.createServer(handle);
    srv.on('error', (e) => {
      g.error = e.code === 'EADDRINUSE' ? ('Port ' + g.port + ' is already in use on this PC. Pick another.') : (e.message || 'Could not start');
      server = null; serverPort = 0;
      broadcastFullState();
    });
    // NE_GAME_RELAY_HOST: tests keep the listener on loopback (no firewall prompt on the dev PC).
    srv.listen(g.port, process.env.NE_GAME_RELAY_HOST || '0.0.0.0', () => { g.error = ''; broadcastFullState(); });
    server = srv; serverPort = g.port;
  }

  function stop() { if (server) { try { server.close(); } catch (e) {} server = null; serverPort = 0; } }

  // The relay on THIS PC reports through the app's own API (POST /api/relay/hello).
  function localHello(d) { if (noteRelay(gr(), { ...(d || {}), via: 'local' })) broadcastFullState(); }

  return { apply, stop, localHello, newCode, normalize, forSave, GAME_ROUTES };
};
module.exports.newCode = newCode;
module.exports.normalize = normalize;
module.exports.forSave = forSave;
module.exports.noteRelay = noteRelay;
module.exports.sameCode = sameCode;
module.exports.defaults = defaults;
module.exports.lanAddresses = lanAddresses;
