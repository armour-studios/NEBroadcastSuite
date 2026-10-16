// node test/ux-p1.test.js
// P1 fixes from the 2026-10-15 UX audit (docs/audits/ux-audit-2026-10-15.md). Source checks on
// the panel wiring, plus guards against messages that send producers to screens that no longer exist.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };
const html = read('control-panel/index.html');
const server = require('./lib/server-source').serverSource().replace(/\r\n/g, '\n');
const panelParts = fs.readdirSync(path.join(ROOT, 'control-panel', 'app')).map((f) => read('control-panel/app/' + f)).join('\n');

// UX-10 / UX-11: no producer-facing string points at a screen that is gone. Comments are fine.
{
  const strings = (src) => (src.match(/(['"`])(?:(?!\1)[^\\\n]|\\.)*\1/g) || []);
  const stale = /Teams gear|OBS scene mapping(?!s)|Map a Commercial scene/;   // 'scene mappings' (plural) is a list of what a kit sets, not a place
  const bad = [server, panelParts, read('control-panel/fix-bars.js')].flatMap((src) => strings(src).filter((s) => stale.test(s)));
  ok(!bad.length, 'no message names a screen that no longer exists: ' + bad.slice(0, 3).join(' | '));
  // The scene roles those messages name are on screen (not inside a hidden block).
  const card = html.slice(html.indexOf('id="sw-scene-roles"'), html.indexOf('id="sw-scene-roles"') + 4000);
  ['commercial', 'break', 'casters', 'bracket', 'inGame', 'replay', 'postGame'].forEach((k) =>
    ok(card.includes('id="select-obs-scene-' + k + '"'), 'scene role ' + k + ' is in the visible Scene for each moment card'));
  const hiddenBlock = html.match(/<div hidden>\s*<input type="checkbox" id="check-obs-autoswitch">[\s\S]*?<\/div>/);
  ok(hiddenBlock && !/select-obs-scene-/.test(hiddenBlock[0]), 'no scene role select left in the hidden block');
  ok(/#sw-scene-roles select\[data-scene-key\]'\)\.forEach\(\(sel\) => sel\.addEventListener\('change'/.test(read('control-panel/app/11-brand-games.js')), 'a role pick saves on change');
}

// UX-04: Rocket League post-game board can be cleared from the Modern UI (dock Match card).
{
  const dock = read('control-panel/dock-controls.js');
  ok(/s\.activeGame === 'rocket-league' \? `<div class="dkc-row dkc-rl">/.test(dock) && /data-act="rl-clear"/.test(dock) && /act === 'rl-clear'\) tx\('clear_scoreboard'/.test(dock), 'dock Match card has Clear scoreboard for RL');
  ok(/s\.view, !!s\.rlPaused/.test(dock), 'the dock repaints when the board goes up or the match pauses');
  ok(/The series score and team names are kept\./.test(read('control-panel/app/05-media-teams.js')), 'the Clear confirm says what it really does');
}

// UX-16: a LOCKED prediction keeps Declare Winner and Cancel; Lock now exists.
{
  const tw = read('control-panel/app/15-twitch.js');
  ok(/const isActive = st === 'ACTIVE' \|\| st === 'LOCKED';/.test(tw), 'locked predictions stay in progress');
  ok(html.includes('id="btn-qpred-lock"') && /el\('btn-qpred-lock'\)\?\.addEventListener/.test(tw), 'Lock now button exists and is wired');
  ok(/appConfirm\('Cancel this prediction\? Every viewer gets their points back\.'/.test(tw), 'cancel asks first');
}

// UX-17: the ad chip only counts down an ad Twitch accepted.
{
  const ad = read('control-panel/app/17-twitch-games-chat.js');
  const play = ad.slice(ad.indexOf("el('tb-ad-play')"), ad.indexOf("el('tb-ad-snooze')"));
  ok(play.indexOf('await _adPost(') > -1 && play.indexOf('await _adPost(') < play.indexOf('_adState.adBreak = true'), 'the chip starts only after the ad request succeeded');
  ok(/'Back from ad scene' : 'Cut to ad scene'/.test(read('control-panel/dock-controls.js')), 'the dock ad-scene button says what it does');
}

// UX-08: the switcher-down bar follows the active switcher and says why.
{
  const fb = read('control-panel/fix-bars.js');
  ok(/const vm = s\.switcher && s\.switcher\.target === 'vmix';/.test(fb) && /send\('vmix_test_connection', \{ toast: true \}\)/.test(fb), 'vMix drops raise the bar and Reconnect tests vMix');
  ok(/password was refused/.test(fb) && /WebSocket server/.test(fb), 'the bar names the likely cause');
  const sw = read('backend/ws/switcher.js');
  ok((sw.match(/toast: !!\(msg\.data && msg\.data\.toast\)/g) || []).length >= 4, 'manual tests answer with a toast');
}

// UX-09: Valorant / League statuses are live, not fixed text.
{
  const hub = read('control-panel/games-hub.js');
  ok(/valorant: 'Overwolf relay'/.test(hub) && /'Relay not connected'/.test(hub), 'Valorant feed is the Overwolf relay');
  const store = read('control-panel/app/12-marketplace-replays.js');
  ok(/set\('valorant'/.test(store) && /set\('lol'/.test(store), 'Apps cards for Valorant and League follow live state');
  ok(!/data-card="(valorant|lol)"[\s\S]{0,400}?data-st="ready"/.test(html), 'no fixed ready chip on those cards');
  ok(!/on the Dashboard and join the match|Set the active game to <strong>/.test(html), 'setup steps point at the game menu');
}

console.log('ux-p1: all ' + pass + ' checks passed');
