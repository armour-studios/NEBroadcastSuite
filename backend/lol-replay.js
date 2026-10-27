'use strict';
// League Replay API (https://127.0.0.1:2999/replay/render): hides League's own interface pieces so the
// broadcast HUD replaces them instead of sitting on top of them. Off by default in League: the
// producer adds EnableReplayApi=1 under [General] in League's Config\game.cfg (Riot's docs).
// The property names (interfaceScoreboard, interfaceTimeline, ...) are the ones Riot's own League
// Director sends. Riot documents the API for replays; whether a live spectator client accepts it is
// not documented, so every call reports what League answered and the panel shows it.
const https = require('https');
const _agent = new https.Agent({ rejectUnauthorized: false });

// Producer-facing switch -> League render property. true in `hide` = hidden.
const PIECES = {
  scoreboard:    'interfaceScoreboard',   // the bottom scoreboard
  score:         'interfaceScore',        // the top team score bar
  timeline:      'interfaceTimeline',     // the replay/spectator timeline
  frames:        'interfaceFrames',       // champion frames down the sides
  killCallouts:  'interfaceKillCallouts', // kill notifications
  neutralTimers: 'interfaceNeutralTimers',
  minimap:       'interfaceMinimap',
  chat:          'interfaceChat',
  announce:      'interfaceAnnounce'
};
const DEFAULT_HIDE = { scoreboard: true, score: true, timeline: true, frames: false, killCallouts: true, neutralTimers: false, minimap: false, chat: true, announce: false };

function normalizeHide(h) {
  const out = { ...DEFAULT_HIDE };
  if (h && typeof h === 'object') for (const k of Object.keys(PIECES)) if (typeof h[k] === 'boolean') out[k] = h[k];
  return out;
}
// The render body: each piece shown (true) or hidden (false). Turning the feature off shows everything.
function renderBody(enabled, hide) {
  const h = normalizeHide(hide), body = {};
  for (const [k, prop] of Object.entries(PIECES)) body[prop] = enabled ? !h[k] : true;
  return body;
}

function postRender(body, opts = {}) {
  return new Promise((resolve) => {
    const data = JSON.stringify(body);
    const req = https.request({
      host: opts.host || '127.0.0.1', port: opts.port || 2999, path: '/replay/render', method: 'POST', agent: _agent, timeout: 2000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
    }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve({ ok: true });
        // 404 = League is up but the Replay API is not enabled (or not offered in this mode).
        resolve({ ok: false, status: res.statusCode, reason: res.statusCode === 404 ? 'not-enabled' : 'refused', detail: b.slice(0, 200) });
      });
    });
    req.on('error', (e) => resolve({ ok: false, reason: 'no-game', detail: e.code || e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, reason: 'no-game', detail: 'timeout' }); });
    req.end(data);
  });
}

const STATUS_TEXT = {
  ok: 'League interface hidden as set.',
  'not-enabled': 'League did not accept it. Add EnableReplayApi=1 under [General] in League\'s Config\\game.cfg, then restart League.',
  refused: 'League refused the request.',
  'no-game': 'No League game running on this PC.'
};

module.exports = { PIECES, DEFAULT_HIDE, normalizeHide, renderBody, postRender, STATUS_TEXT };
