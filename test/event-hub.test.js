// node test/event-hub.test.js
// The Event page hub (control-panel/site-events.js): pasted links route to the right provider's
// loader, every provider's load answer reaches the hub, one Unload clears everything, and a sheet /
// feed loaded from the hub is the active event. (scripts/e2e-server.js "event hub" runs the server side.)
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };

// Run the hub with just enough of a browser to define it.
const win = {};
const ctx = { window: win, document: { addEventListener() {}, querySelector() { return null; }, getElementById() { return null; }, body: { contains() { return false; } } },
  localStorage: { getItem() { return null; }, setItem() {} }, setTimeout, clearTimeout, console, URL, JSON, Date, Math, Promise };
vm.runInNewContext(read('control-panel/site-events.js'), ctx);
const hub = win.__siteEvents;
ok(hub && typeof hub.render === 'function' && typeof hub.onProvResult === 'function' && typeof hub.openOther === 'function', 'the hub keeps its public hooks and adds onProvResult');

const c = hub._classify;
ok(c('https://www.start.gg/tournament/genesis-x/event/melee-singles').src === 'startgg', 'start.gg link');
const ch = c('https://challonge.com/nameless-weekly-12');
ok(ch.src === 'challonge' && ch.slug === 'nameless-weekly-12', 'Challonge link gives its slug');
ok(c('https://nameless.challonge.com/weekly12').slug === 'nameless-weekly12', 'Challonge community link gives subdomain-slug');
ok(c('https://www.faceit.com/en/championship/abc').src === 'faceit', 'FACEIT link');
ok(c('https://nxgen.pro/events/showdown').slug === 'showdown', 'NXGEN link gives its slug');
const cm = c('https://www.challengermode.com/tournaments/0f8b6c2e-1234-4abc-9def-0123456789ab');
ok(cm.src === 'challengermode' && cm.id === '0f8b6c2e-1234-4abc-9def-0123456789ab', 'Challengermode link gives its id');
ok(c('0f8b6c2e-1234-4abc-9def-0123456789ab').src === 'challengermode', 'a bare Challengermode id');
ok(c('https://docs.google.com/spreadsheets/d/abc123/edit#gid=0').src === 'sheet', 'Google Sheet');
ok(c('https://yourleague.com/api/league.json').src === 'feed', 'any other https link is a feed');
ok(c('rocket rush') === null && c('genesis') === null, 'plain search words are not links');
// Pastes as they really arrive.
const sub = c('leaguetrolli.challonge.com/LTPGAFDS2');
ok(sub && sub.src === 'challonge' && sub.slug === 'leaguetrolli-LTPGAFDS2' && /^https:\/\//.test(sub.url), 'a community Challonge link without https:// is a link');
ok(c('https://challonge.com/fr/abc123/standings').slug === 'abc123', 'Challonge locale and sub-page dropped');
ok(c('Bracket here: https://challonge.com/abc123).').slug === 'abc123', 'a link inside pasted text, trailing punctuation trimmed');
ok(c('<https://www.start.gg/tournament/genesis-x/event/melee-singles>').src === 'startgg', 'a link in angle brackets');
ok(c('\u200bhttps://start.gg/tournament/x/overview\u200b').src === 'startgg', 'invisible characters from chat apps are ignored');
ok(c('start.gg/tournament/genesis-x').src === 'startgg' && !c('start.gg/tournament/genesis-x').bad, 'start.gg without https://');
ok(c('https://www.start.gg/user/abc123').bad, 'a start.gg profile link says what to paste instead');
ok(c('https://smash.gg/tournament/old').url.indexOf('start.gg') >= 0, 'old smash.gg links load from start.gg');
ok(!c('https://www.faceit.com/en/championship/0f8b6c2e-1234-4abc-9def-0123456789ab/Cup').bad && c('https://www.faceit.com/en/players/someone').bad, 'FACEIT needs a championship / hub id');
ok(c('https://nxgen.pro/events/showdown/bracket').slug === 'showdown', 'NXGEN sub-page dropped');
ok(c('https://battlefy.com/org/tourney/abc/info').src === 'unsupported' && /Battlefy/.test(c('https://battlefy.com/org/x').bad), 'Battlefy and other unsupported sites say so instead of failing as a feed');
ok(c('team.liquid') === null && c('example.com') === null, 'a word with a dot or a bare site name stays a search');
ok(/data-sev="loadlink"/.test(read('control-panel/site-events.js')) && /addEventListener\('paste'/.test(read('control-panel/site-events.js')), 'pasting a platform link loads it');
ok(/tx\('load_challonge_tournament', \{ slug: link\.url \}\)/.test(read('control-panel/site-events.js')), 'the whole Challonge link goes to the server, which reads it');

// Wiring: the panel hands every provider's answer to the hub; the server has one Unload.
const ws = read('control-panel/app/16-websocket.js');
ok(/\^\(event-result\|challonge-result\|challengermode-result\|nxgen-result\|faceit-result\|competition_result\)\$/.test(ws) && /__siteEvents\.onProvResult\(msg\.type/.test(ws), 'every provider load answer reaches the hub');
const server = read('server.js');
ok(/  event_unload\(msg, ws\) \{/.test(server) && /WS_HANDLERS\.site_event_unload\(msg, ws\)/.test(server) && /WS_HANDLERS\.clear_active_event\(msg, ws\)/.test(server) && /if \(offAir\) competitionGoLive\(''\);/.test(server),
  'event_unload clears the active event, the website event and the league it put on air');
ok(/if \(d\.goLive !== false && d\.asEvent\) \{\s*setActivePlatform\(type\);/.test(server), 'a sheet / feed loaded from the Event page is the active event');
const hubSrc = read('control-panel/site-events.js');
ok(/tx\('event_unload'\)/.test(hubSrc) && /appConfirm\('Unload /.test(hubSrc), 'Unload asks first, then sends event_unload');
['ev-queue-block', 'ev-challonge-queue-block', 'ev-cm-queue-block', 'ev-nxgen-queue-block', 'ev-faceit-queue-block'].forEach((id) =>
  ok(hubSrc.indexOf("'" + id + "'") >= 0 && read('control-panel/index.html').indexOf('id="' + id + '"') >= 0, 'the ' + id + ' block moves under the loaded event'));
ok(/\$\('dash-sgg-event-picker'\)/.test(hubSrc), 'start.gg event picker sits with the finesse controls');
console.log('event-hub: all ' + pass + ' checks passed');
