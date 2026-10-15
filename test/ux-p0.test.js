// node test/ux-p0.test.js
// The three P0s from the 2026-10-15 UX audit (docs/audits/ux-audit-2026-10-15.md):
//   UX-01  the Ticker / Team Spotlight switches did nothing on air, and pushing the ticker took the
//          live graphic off
//   UX-02  typing a team name put a different team on air mid-typing
//   UX-03  "Update on air" restarted a running break countdown; the dock's Show wiped the headline
// Behaviour where it can run in plain node (loadState migration), source checks for panel wiring.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };
// The body of the listener registered right after `marker` (up to the matching close).
function block(src, marker) {
  const i = src.indexOf(marker); assert.ok(i >= 0, 'missing: ' + marker);
  let depth = 0, j = src.indexOf('{', i + marker.length - 1);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') depth++; else if (src[k] === '}' && --depth === 0) return src.slice(j, k + 1); }
  return '';
}

// ── UX-02: typing previews, a pick / Enter / Apply applies ──
{
  const teams = read('control-panel/app/05-media-teams.js');
  const typing = block(teams, "el(`input-name-${side}`).addEventListener('input', function () {");
  ok(!/applyTeam\(/.test(typing), 'typing in the team name never calls applyTeam');
  ok(/if \(!_logoDirty\[side\]\)/.test(typing) && /const logo = t \? t\.logo : null;/.test(typing), 'the crest preview follows the typed name (a stale match does not stick)');
  const pick = block(teams, "dd.addEventListener('mousedown', (e) => {");
  ok(/applyTeam\(side\);/.test(pick), 'a dropdown pick applies the team');
  ok(/if \(e\.key === 'Enter'\) applyTeam\(side\);/.test(teams), 'Enter applies');
}

// ── UX-03: break ──
{
  const prod = read('control-panel/app/08-production.js');
  const show = block(prod, "gfxAction('show', 'break', () => {");
  ok(/if \(!\(br\.endsAt \|\| br\.frozenSeconds != null\)\) \{[\s\S]*payload\.seconds =/.test(show), 'Show/Update on air only sets the clock when none is running');
  const cock = read('control-panel/app/09-cockpit.js');
  ok(!/title:/.test(block(cock, "el('ptp-show')?.addEventListener('click', () => {")), 'top-bar Show countdown does not resend the title');
  ok(!/title/.test(block(cock, 'function breakPayloadFromTimer(extra) {').replace(/\/\/[^\n]*/g, '')), 'timer nudges do not resend the title');
  const dash = read('control-panel/app/10-dashboard.js');
  ok(/\['ptp-break-title', 'ck-break-title'\]\.forEach/.test(dash), 'dock and top-bar title selects show the live headline');
}

// ── UX-01: overlays obey the switch; the ticker runs alongside graphics ──
{
  ok(/if \(t\.visible === false && !SceneBase\.preview && !EMBED\) \{ bar\.classList\.add\('hidden'\); return; \}/.test(read('overlay/ticker.html')), 'ticker.html hides when switched off (previews always draw)');
  ok(/if \(ts\.visible === false && !SceneBase\.preview && !EMBED\) \{ stage\.classList\.remove\('show'\); return; \}/.test(read('overlay/team-spotlight.html')), 'team-spotlight.html hides when switched off');
  const gfx = read('overlay/gfx.html');
  ok(/layer\.id === 'layer-ticker' \? \(tickerOn \|\| scene === 'ticker'\)/.test(gfx) && /tickerOn = data\.ticker\.visible !== false/.test(gfx), 'gfx.html shows the ticker on its own switch, alongside the live graphic');
  const g = read('control-panel/app/02-graphics.js');
  ok(/if \(key === 'ticker'\) \{[\s\S]{0,300}?return;\s*\}/.test(block(g, 'function doPush(key) {')), 'pushing the ticker does not claim the exclusive layer');
}

// UX-01 migration: behaviour through the real loadState.
{
  const stub = new Proxy(function () {}, { get: (t, k) => (k === '__esModule' ? false : stub), apply: () => stub, construct: () => stub });
  const orig = Module._load;
  Module._load = function (req, ...rest) {
    if (req === 'electron') return { app: { getPath: () => os.tmpdir(), isPackaged: false, on() {}, getVersion: () => '0.0.0' }, dialog: stub, BrowserWindow: stub, ipcMain: stub, shell: stub, screen: stub, nativeImage: stub, Notification: stub, powerMonitor: stub, safeStorage: { isEncryptionAvailable: () => false } };
    return orig.call(this, req, ...rest);
  };
  const q = [console.log, console.warn, console.error];
  console.log = () => {}; console.warn = () => {}; console.error = () => {};
  const server = require(path.join(ROOT, 'server.js'));
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ne-uxp0-')), 'state.json');
  const load = (ticker) => { fs.writeFileSync(file, JSON.stringify({ ticker })); return server._testLoadState(file).state.ticker; };
  const oldOff = load({ visible: false, messages: ['hi'] });
  const newOff = load({ visible: false, obeysVisible: true, messages: ['hi'] });
  const newOn = load({ visible: true, obeysVisible: true, messages: [] });
  [console.log, console.warn, console.error] = q;
  ok(oldOff.visible === true && oldOff.obeysVisible === true, 'a save from before (no marker) keeps the ticker on air');
  ok(newOff.visible === false, 'a ticker switched off after the change stays off across a restart');
  ok(newOn.visible === true, 'and one switched on stays on');
}

console.log('ux-p0: all ' + pass + ' checks passed');
process.exit(0);
