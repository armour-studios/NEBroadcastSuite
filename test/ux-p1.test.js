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
  const stale = /Teams gear|OBS scene mapping(?!s)|Map a Commercial scene|Settings (▸|>|→) ?(Integrations|Social|Google Sheets|Background)/;   // 'scene mappings' (plural) is a list of what a kit sets, not a place
  const backendSrc = (function walk(d) { return fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(d + '/' + e.name) : (/\.js$/.test(e.name) ? [read(d + '/' + e.name)] : [])); })('backend').join('\n');
  const bad = [server, panelParts, backendSrc, read('control-panel/fix-bars.js'), read('control-panel/stats-analytics.js')].flatMap((src) => strings(src).filter((s) => stale.test(s)));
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

// UX-06: a token refresh after an auth failure brings chat, EventSub and the stream poll back.
{
  ok(/function resumeTwitchTransports\(\)/.test(server) && /if \(wasInvalid\) resumeTwitchTransports\(\);/.test(server), 'a refresh after markTwitchTokenInvalid restarts what it stopped');
  const svc = read('backend/twitch/services.js');
  ok(/Date\.now\(\) - _lastAuthRecoverAt > 60000/.test(svc) && /refreshTwitchToken\(\)\.then/.test(svc), 'an auth failure tries one refresh, at most once a minute');
}

// UX-14: the Rundown tag is not a permanent red Live; the disabled Start looks disabled.
{
  ok(/'ON STREAM': 'Program'/.test(read('control-panel/ui-style.js')), 'the tag reads Program in Modern');
  ok(/classList\.toggle\('is-live', !!\(obs\.streaming/.test(read('control-panel/app/09-cockpit.js')), 'red only while streaming');
  ok(/\.rd-driver-go:disabled \{/.test(read('control-panel/styles.css')), 'disabled Start has its own style');
}

// UX-18: Ctrl+K Match / Deck / OBS rows change the Modern view.
{
  const ns = read('control-panel/navsearch.js');
  ok(/scoreboard scorecard', to: \{ mx: \{ tab: 'principal', view: 'match' \} \}/.test(ns), 'Match row routes to the Match view');
  ok(!/nav\(\{ tab: 'principal' \}\)/.test(ns), 'no provider row routes to a bare principal tab');
  ok(/spec\.tab === 'principal' && modern/.test(ns), 'a bare principal spec opens the Dashboard in Modern');
}

// UX-26: no Twitch -> the Chat dock says so and offers Connect.
ok(/Twitch isn't connected\. <button/.test(read('control-panel/app/14-qrail-replays.js')), 'Chat dock explains a missing Twitch connection');

// UX-27: auto-prediction settings save on change and are not overwritten mid-edit.
{
  const tg = read('control-panel/app/17-twitch-games-chat.js');
  ok(/\['pred-auto-create', 'pred-auto-template', 'pred-auto-cooldown'\]\.forEach/.test(tg) && /savePredAutoSettings\(null\)/.test(tg), 'saved on change');
  ok(/el\('pred-auto-create'\) && !_predAutoDirty/.test(tg), 'state updates leave an unsaved tick alone');
}

// UX-28: closing the brand kit editor with edits asks first; the backdrop does not close it.
{
  const bg = read('control-panel/app/11-brand-games.js');
  ok(/el\('brand-editor-close'\)\?\.addEventListener\('click', closeBrandEditorAsk\)/.test(bg) && /Discard your changes to /.test(bg), 'X asks before discarding');
  ok(!/e\.target === el\('brand-editor-modal'\)/.test(bg), 'a backdrop click no longer closes the editor');
}

// UX-29: sponsor counts come from the kit's packages (behaviour).
{
  const src = read('control-panel/ui-style.js');
  const fn = src.slice(src.indexOf('function kitSponsorCount(k) {'));
  const body = fn.slice(0, fn.indexOf('\n  }\n') + 4);
  const kitSponsorCount = new Function(body + '; return kitSponsorCount;')();
  ok(kitSponsorCount({ packages: [{ id: 'a', sponsors: [1, 2, 3] }] }) === 3, 'sponsors only in packages[0] are counted');
  ok(kitSponsorCount({ activePackageId: 'b', packages: [{ id: 'a', sponsors: [1] }, { id: 'b', sponsors: [1, 2] }] }) === 2, 'the active package wins');
  ok(kitSponsorCount({ sponsors: [1] }) === 1 && kitSponsorCount(null) === 0, 'old saves and no kit');
  ok(!/\(\(k\.sponsors \|\| \[\]\)\.length \|\| 0\) \+ ' sponsors'/.test(src), 'the Setup guide tile uses the shared count');
}

// UX-15: in OBS Studio Mode a scene press stages Preview and Take airs it (behaviour of the helper).
{
  const shell = read('control-panel/app/01-shell.js');
  const start = shell.indexOf('function studioModeOn(s)');
  const src = shell.slice(start, shell.indexOf('window.cutOrPreviewScene', start));
  const sent = [];
  const make = (st) => new Function('currentState', 'send', src + '; return cutOrPreviewScene;')(st, (t, d) => sent.push([t, d]));
  make({ obs: { connected: true, studioMode: true }, switcher: { target: 'obs' } })('Game');
  make({ obs: { connected: true, studioMode: false }, switcher: { target: 'obs' } })('Game');
  ok(sent[0][0] === 'switcher_set_preview' && sent[0][1].name === 'Game', 'Studio Mode: the press sets Preview');
  ok(sent[1][0] === 'obs_switch_scene', 'no Studio Mode: the press cuts Program');
  const dock = read('control-panel/dock-controls.js');
  ok(/data-act="take"/.test(dock) && /act === 'take'\) tx\('switcher_take'/.test(dock) && /is-preview/.test(dock), 'the dock has Take and marks the Preview scene');
  ok(!/if \(!_switcherWatching \|\| state\.switcher\.target !== 'obs'\) return;/.test(server), 'Studio Mode is learned without the hidden Switcher page');
}

// UX-20: "the overlays are in OBS" comes from OBS's source list, not a click.
{
  const ui = read('control-panel/ui-style.js');
  ok(/if \(srcs\.length < 300\) return false;/.test(ui), 'a stale click flag no longer counts when the list is complete');
  ok(/window\.__mxObsAddResult = function/.test(ui) && /__mxObsAddResult\(msg\.data\)/.test(read('control-panel/app/16-websocket.js')), 'a failed add clears the flag and shows inline');
  ok(/ctx\.refreshObsInventory\(\)\.then\(broadcastFullState\)/.test(read('backend/ws/switcher.js')), 'the source list refreshes after an add');
}

// UX-22: a missing start.gg token says so where the producer is, and the pasted link is retried.
{
  const ev = read('control-panel/app/07-events.js');
  ok(/_sggPendingLoad = /.test(ev) && /function sggRetryPendingLoad\(\)/.test(ev) && /sggRetryPendingLoad\(\)/.test(read('control-panel/app/10-dashboard.js')), 'the pasted link loads once a token is saved');
  ok(/'Missing start\.gg API token\. Add it in the start\.gg card, then the queue starts\.'/.test(server) && /else if \(state\.startgg\.queueEnabled && !startggApiToken\)/.test(server), 'the queue reports a missing token instead of Polling forever');
  ok(/id: 'startgg', level: 'warn', pages: \['events', 'principal'\]/.test(read('control-panel/fix-bars.js')), 'the start.gg bar shows on the Modern Event page');
  const strings = (src) => (src.match(/(['"`])(?:(?!\1)[^\\n]|\.)*\1/g) || []);
  const files = [panelParts, read('control-panel/events.js'), read('control-panel/leagues.js'), read('control-panel/competitions.js')];
  const bad = files.flatMap((f) => strings(f).filter((x) => /Marketplace [→▸] Integrations/.test(x)));
  ok(!bad.length, 'no message hard-codes the Classic path: ' + bad.slice(0, 2).join(' | '));
}

// UX-25: one tag rule for the dock, the Match field and the overlays.
{
  const mt = read('control-panel/app/05-media-teams.js');
  const fn = mt.slice(mt.indexOf('function TEAM_ABBR_MAX_()'), mt.indexOf('window.neTeamAbbr'));
  const neTeamAbbr = new Function(fn + '; return neTeamAbbr;')();
  ok(neTeamAbbr({ name: 'Horizon' }) === 'HOR' && neTeamAbbr({ name: 'Nameless Esports Academy' }) === 'NEA' && neTeamAbbr({ name: 'X', abbr: 'abcdef' }) === 'ABCD', 'tag rule matches the overlays');
  ok((html.match(/team-abbr-input" placeholder="AUTO" maxlength="4"/g) || []).length === 2, 'the field takes what airs');
  ok(/window\.neTeamAbbr\(t\)/.test(read('control-panel/dock-controls.js')), 'the dock uses the shared rule');
}

// UX-05: one on-air list and one Hide everything for the badge, strip, dock and hotkey (behaviour).
{
  const prod = read('control-panel/app/08-production.js');
  const reg = prod.slice(prod.indexOf('const ONAIR_SCENES = ['), prod.indexOf('window.ONAIR_SCENES = ONAIR_SCENES;'));
  const fns = prod.slice(prod.indexOf('function onAirNow(s) {'), prod.indexOf('window.onAirNow = onAirNow;'));
  const gp = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  const sent = [];
  const win = { _gfxSceneName: (k) => ({ series: 'Series score', draft: 'Pick / Ban' })[k] || k };
  // The graphic names registry (app/01-shell.js) the On air list reads its labels from.
  const shellSrc = read('control-panel/app/01-shell.js');
  const GFX_NAMES = new Function(shellSrc.slice(shellSrc.indexOf('const GFX_NAMES = {'), shellSrc.indexOf('window.GFX_NAMES = GFX_NAMES;')) + '; return GFX_NAMES;')();
  const api = new Function('window', 'send', 'currentState', 'onairIsOn', 'GFX_NAMES',
    reg + '; window.ONAIR_SCENES = ONAIR_SCENES; ' + fns + '; return { onAirNow, hideEverything, hideOnAir };')(
    win, (t, d) => sent.push([t, d]), null, (x, st) => (x.check ? x.check(st) : !!gp(st, x.path)), GFX_NAMES);
  const labels = (st) => api.onAirNow(st).map((x) => x.label);
  ok(labels({ gfxActive: 'draft', draft: { visible: true } }).join() === 'Pick / Ban', 'Pick / Ban on air is listed once');
  ok(labels({ gfxActive: 'series' }).join() === 'Series score', 'a gfx layer with no entry of its own is listed');
  ok(labels({ gfxActive: 'winner', winner: { visible: true }, banner: { visible: true }, casters: { visible: true } }).length === 3, 'banner, casters and winner all count');
  api.hideEverything();
  const hidden = new Set(sent.map((x) => x[0]));
  ['set_winner', 'set_banner_visibility', 'set_casters_visibility', 'set_ticker', 'draft_visible', 'set_series_stats', 'set_gfx_active'].forEach((m) =>
    ok(hidden.has(m), 'Hide everything sends ' + m));
  ok(/btn\.addEventListener\('click', \(\) => hideEverything\(\)\)/.test(prod), 'the Control room / hotkey Hide all uses it');
  ok(/hideEverything\(\);\n    gfxFootStatus\('Everything is off air\.'/.test(read('control-panel/app/02-graphics.js')), 'the Graphics Hide all uses it');
  ok(/onAirList\(s\)\.length \? '<button type="button" class="dkc-link" data-act="gfx-clear"/.test(read('control-panel/dock-controls.js')), 'the dock Hide all shows whenever anything is on air');
  ok(/window\.onAirNow\(s \|\| \{\}\)\.length/.test(read('control-panel/ui-style.js')), 'the sidebar badge counts from state');
}

// UX-12: a brand / package switch while live asks first, and can be undone for 30 s.
{
  const bg = read('control-panel/app/11-brand-games.js');
  const fn = bg.slice(bg.indexOf('function brandSwitchChanges(kitId, packageId) {'), bg.indexOf('function brandShowIsLive()'));
  const changes = new Function('currentState', fn + '; return brandSwitchChanges;')({
    brandKits: [{ id: 'k', activePackageId: 'p', packages: [{ id: 'p', showSnapshot: { ticker: { messages: ['a'] }, eventName: 'Cup', lineup: [{ id: 1 }] } }, { id: 'q' }] }],
  });
  ok(changes('k').join() === 'ticker lines,event name,desk lineup', 'the confirm names what will change');
  ok(changes('k', 'q').length === 0, 'a package with no captured setup changes nothing, so no confirm');
  ok(!/send\('activate_brand_(kit|package)'/.test(bg.replace(/send\(type === 'kit' \? 'activate_brand_kit' : 'activate_brand_package', data\)/, '')), 'every switch in the brand page goes through switchBrand');
  ok(/function undoBrandSwitch\(\)/.test(server) && /if \(opts && opts\.undo\) captureBrandUndo\(opts\.undo\);/.test(server), 'the server keeps what a switch replaced');
  ok(/undo_brand_switch\(msg, ws\)/.test(read('backend/ws/brand.js')) && /send\('undo_brand_switch'\)/.test(bg), 'Undo is wired');
  ok(/brandUndoUntil: S\('live', false\)/.test(read('backend/state-schema.js')), 'the undo window is live-only state');
}

// UX-13: unsaved ticker lines survive state updates; Break is badged Live edit.
{
  const db = read('control-panel/app/10-dashboard.js');
  ok(/document\.activeElement !== msgEl && !_tickerMsgDirty\) msgEl\.value/.test(db) && /var _tickerMsgDirty = false;/.test(db), 'typed ticker lines are not overwritten');
  ok(/setTickerDirty\(false\);/.test(db), 'Apply clears the unsaved marker');
  const g = read('control-panel/app/02-graphics.js');
  ok(/hasApply: true, liveEdit: true \}/.test(g) && /\(meta\.liveEdit \|\| !meta\.hasApply\)/.test(g), 'Break shows the Live edit badge');
}

// UX-07: a non-RL game feed that dies mid-show is flagged; VDO is never green from a saved room name.
{
  const fb = read('control-panel/fix-bars.js');
  ok(/id: 'game-feed-lost'/.test(fb) && /if \(on\) \{ _feedSeen\[id\] = true; return ''; \}/.test(fb) && /if \(!_feedSeen\[id\]\) return '';/.test(fb), 'a feed that was live and stopped raises a warning');
  ['csgo', 'valorant', 'league', 'dota2', 'apex', 'rainbow6'].forEach((g) => ok(new RegExp('\\b' + g + ": '").test(fb), 'the feed check covers ' + g));
  ok(/status,   \/\/ live-data status per game/.test(read('control-panel/games-hub.js')), 'games-hub exposes its status');
  const prod = read('control-panel/app/08-production.js');
  ok(/\{ label: 'VDO',      ok: null,/.test(prod), 'VDO is neutral');
  ok(/window\.GamesHub\.status\(_gid, data\)/.test(prod), 'the top bar lists the active game feed');
}

// UX-24: an unknown name in a desk seat offers to add them as crew and seat them.
{
  const sh = read('control-panel/app/01-shell.js');
  ok(/const tdAddNewCrew = /.test(sh) && /send\('save_caster_to_library', \{ name: typed\.slice\(0, 40\), kind: 'caster', deskSlot: n \}\)/.test(sh), 'a caster seat adds and seats the new person');
  ok(!/use \+ Add Crew above to create them first/.test(sh), 'no more wiping the field with a toast');
}

// UX-23: Rocket League's Stats API turns on with one click; the status and the bar know the ini state.
{
  const rlws = read('backend/ws/rocket-league.js');
  ok(/rl_statsapi_enable\(msg, ws\)/.test(rlws) && /rlStatsApiSetup\.enable\(cur\.path\)/.test(rlws), 'the button edits the ini (test/rl-statsapi-setup.test.js covers the edit)');
  ok(/NE_GAME_FILES_READONLY/.test(rlws) && (server.match(/NE_GAME_FILES_READONLY/g) || []).length >= 2 && /NE_GAME_FILES_READONLY/.test(read('backend/dota-gsi.js')), 'harnesses can never write a real game install');
  ok(html.includes('id="btn-rl-statsapi-enable"'), 'Turn on Stats API is on the RL connection tab');
  const hub = read('control-panel/games-hub.js');
  ok(/'Stats API is off'/.test(hub) && /'Set up: start a match'/.test(hub), 'the status tells off from not started');
  const fb = read('control-panel/fix-bars.js');
  ok(/if \(api === 'on'\) return '';/.test(fb) && /sticky: true/.test(fb) && /sessionStorage\.setItem\(STICKY_KEY/.test(fb), 'the RL bar only shows when the API is off, and a hide lasts the session');
  ok(/rlStatsApi: S\('live', false\)/.test(read('backend/state-schema.js')), 'ini state is live-only');
}

// UX-21: built-in overlays go into OBS from the Overlays page; the guide offers Build show scenes.
{
  const ovp = read('control-panel/overlays-page.js');
  ok(/data-ov="obs-pack"/.test(ovp) && /data-ov="obs-build"/.test(ovp) && /data-ov="obs-one"/.test(ovp), 'Put it in OBS card and a per-overlay Add to OBS');
  ok(/send\('obs_add_overlay', \{ sourceName: nm, url: url\(p\), width: 1920, height: 1080 \}\)/.test(ovp), 'Add to OBS places the overlay the same way the setup guide does');
  ok(/return n \? 'custom' : 'default';/.test(ovp), 'the page opens on Default until a custom overlay exists');
  const ui = read('control-panel/ui-style.js');
  ok(/o\.connected && scenes\.length < 3 \? .*data-cr="obs-build"/.test(ui) && /k === 'obs-build'\) \{ if \(typeof buildObsShowScenes === 'function'\) buildObsShowScenes\(\); \}/.test(ui), 'the guide offers Build show scenes when OBS has fewer than 3 scenes');
}

// UX-19: setup ticks are about tonight: last show's data is "carried over", the default game is not a pick.
{
  const ui = read('control-panel/ui-style.js');
  ok(/function wizFlags\(\) \{ try \{ return JSON\.parse\(ssGet\(WIZ_FLAG_KEY/.test(ui), 'step flags last one app session');
  ok(/done: function \(s, f\) \{ return !!s\.activeGame && !!\(s\.activeBrandKitId \|\| f\.kit \|\| f\.template\); \}/.test(ui), 'the default game alone does not tick Game and look: it needs a brand kit choice');
  ok(/return \(b\[key\] != null && b\[key\] === wizSigs\(s\)\[key\]\) \? 'carried' : 'done';/.test(ui), 'unchanged event / teams / desk read as carried over');
  ok(/ticks\[n\.id\] === 2 \? ' is-carried' : ''/.test(ui) && /From your last show/.test(ui), 'carried ticks look different and say why');
  ok(/window\.__mxWizFlag\('look'\)/.test(read('control-panel/app/11-brand-games.js')), 'picking a brand kit anywhere counts');
}

// UX-30..33: the Connections cards and the top bar say what is really happening.
{
  const mk = read('control-panel/app/12-marketplace-replays.js');
  const pr = read('control-panel/app/08-production.js');
  ok(/sggFail \? 'Sync failing'/.test(mk) && /sgFail \? 'start\.gg: failing'/.test(pr), 'UX-30 a failing start.gg sync is not Connected / syncing');
  ok(/window\._swEverUp = true/.test(pr) && /': lost, reconnecting'/.test(pr) && /const obsOk = !!_swA\.ready;/.test(pr), 'UX-31 a dropped switcher is red, never-connected amber, vMix counts');
  ok(/window\._sdSeen \? 'Disconnected' : 'Not connected'/.test(mk) && /id: 'streamdeck-lost'/.test(read('control-panel/fix-bars.js')) && !/'Not installed'/.test(mk), 'UX-32 Stream Deck: Not connected, and a drop raises a fix bar');
  ok(/cm\.hasKey \? \(cm\.connected \? 'on' : 'warn'\)/.test(mk), 'UX-33 Challengermode needs a connection, not just a key');
  ok(/'Key saved, not tested'/.test(mk) && /'Development key expired'/.test(mk), 'UX-33 Riot: untested and expired development keys are not connected');
  const tn = read('backend/ws/tournaments.js');
  ok(/state\.riot\.keySavedAt = new Date\(\)\.toISOString\(\);\s*state\.riot\.lastOkAt = null;/.test(tn) && /if \(res\.ok\) state\.riot\.lastOkAt = state\.riot\.lastCheckAt;/.test(tn), 'UX-33 a new Riot key is untested until riot_test passes');
}

// UX-39..42: one name per graphic, search that acts and speaks Modern, settings filed once.
{
  const shell = read('control-panel/app/01-shell.js');
  ok(/const GFX_NAMES = \{/.test(shell) && /spotlight: 'Teams to Watch'/.test(shell), 'UX-41 one display-name registry for graphics');
  const gfx = read('control-panel/app/02-graphics.js');
  ok(/intro:\s*\{ name: GFX_NAMES\.intro/.test(gfx) && /spotlight: \{ name: GFX_NAMES\.spotlight/.test(gfx), 'UX-41 editor titles read the registry');
  ok(/label: GFX_NAMES\.intro, trig: 'intro'/.test(read('control-panel/app/09-cockpit.js')) && /key: 'intro',\s+label: GFX_NAMES\.intro/.test(read('control-panel/app/08-production.js')), 'UX-41 the dock and the On air list read the registry');
  ok(/data-gfxscene="spotlight" id="gfx-tab-spotlight">Teams to Watch</.test(html), 'UX-40 the Teams to Watch nav button says so');
  const ns = read('control-panel/navsearch.js');
  ok(/n: 'Player Spotlight', w: 'Match'.*flash: 'msp-spotlight'/.test(ns), 'UX-40 Player Spotlight has its own search row');
  ok(/function actions\(\)/.test(ns) && /order\.unshift\('Actions'\)/.test(ns) && /window\.cutOrPreviewScene\(s\)/.test(ns), 'UX-39 search actions lead and a scene result cuts');
  ['Interface style', 'Performance', 'Match titles', 'OBS password', 'Stream Deck', 'Overwolf relay'].forEach((n) => ok(new RegExp("n: '" + n).test(ns), 'UX-39 search finds ' + n));
  ok(/const N_MODERN = \{/.test(ns) && /shownWhere\(r\)/.test(ns) && /railHidden/.test(ns), 'UX-39 Modern names in results; hidden dock tabs dropped');
  ok(/<span class="td-title">Desk lineup<\/span>/.test(html) && /placeholder="Search…"/.test(html), 'UX-41 Desk lineup title; no "Search flows" placeholder');
  ok(/id="banner-default-inuse"/.test(html) && /'In use now'/.test(read('control-panel/app/04-apply-state.js')), 'UX-42 the default banner says whether it is in use');
  ok(/data-setcat="games" id="section-custom-overlays"/.test(html), 'UX-42 custom overlay URLs live under Games');
  ok((html.match(/id="settings-clock-24h"/g) || []).length === 1 && /Date &amp; time on overlays<\/label>\s*<div[^>]*>\s*<select id="select-date-format"[\s\S]{0,400}id="settings-clock-24h"/.test(html), 'UX-42 one Date & time field');
  ok(/data-stab="features">Twitch &amp; chat games</.test(html), 'UX-42 Features is named for what it holds');
}

// Brand kit editor as a page (Modern): the same #brand-editor-modal node and handlers, laid out as a page.
{
  const bg = read('control-panel/app/11-brand-games.js');
  ok(/window\._bkPageOpen\(m\)/.test(bg) && /window\._bkPageClose\(m\)/.test(bg), 'the kit editor hands itself to the page layout on open and close');
  const ui = read('control-panel/ui-style.js');
  ok(/window\._bkPageOpen = function \(m\) \{\s*if \(!isModern\(\)\) return;/.test(ui), 'only Modern gets the page layout; Classic keeps the dialog');
  ok(/closeBrandEditorAsk/.test(ui), 'leaving from the sidebar asks before discarding edits');
}

// UX-35..38, 45: logo fallback, confirms before destructive clicks, honest program bar chips.
{
  const shell = read('control-panel/app/01-shell.js');
  ok(/\(function logoFallback\(\) \{/.test(shell) && /document\.addEventListener\('error', \(e\) => \{/.test(shell) && /img\.dataset\.logoBroken = '1';/.test(shell) && /img\.style\.content = /.test(shell), 'UX-35 a remote logo that fails shows a letter tile');
  ok(/async function deleteFacecamRow/.test(read('control-panel/app/06-settings.js')) && /customConfirm\('Delete Facecam'/.test(read('control-panel/app/06-settings.js')), 'UX-36 deleting a facecam asks first');
  ok(/customConfirm\('Replace preset'/.test(read('control-panel/app/10-dashboard.js')) && /currentState\.presets\)/.test(read('control-panel/app/10-dashboard.js')), 'UX-37 saving over an existing preset asks first');
  ok(/genCfgroup, force: false \}/.test(shell) && /const force = msg\.data\?\.force !== false;/.test(read('backend/ws/talent.js')), 'UX-38 a member Generate link never resets a live room');
  const ck = read('control-panel/app/09-cockpit.js');
  ok(/: 'off';/.test(ck) && /classList\.toggle\('tw-off', !twitchOn\)/.test(ck), 'UX-45 Clip dot grey when unavailable; viewer and ad chips hide without Twitch');
}

console.log('ux-p1: all ' + pass + ' checks passed');
