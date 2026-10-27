// node test/cam-link.test.js
// A desk caster's own camera link (backend/vdo/cam-link.js): VDO.Ninja links are read for room,
// password and stream id so the overlay views the right feed and the join / monitor links match;
// anything else is shown as-is. (scripts/e2e-server.js "caster camera link" runs it through a seat.)
'use strict';
const assert = require('assert');
const { parseCamLink, camViewUrl, camJoinUrl, camDirectorUrl } = require('../backend/vdo/cam-link');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };

ok(parseCamLink('') === null && parseCamLink('   ') === null, 'empty = the desk room');

const push = parseCamLink('https://vdo.ninja/?room=myroom&push=alexcam&password=pw1');
ok(push.vdo && push.vdo.room === 'myroom' && push.vdo.streamId === 'alexcam' && push.vdo.password === 'pw1', 'push link: room, stream id, password');
const v = camViewUrl(push, '');
ok(/^https:\/\/vdo\.ninja\/\?room=myroom&view=alexcam&solo&password=pw1$/.test(v), 'a push link becomes a VIEW link for the overlay: ' + v);
ok(/push=alexcam&webcam/.test(camJoinUrl(push, { lang: 'en-US' })) && /room=myroom/.test(camJoinUrl(push, {})), 'join link pushes into their room');
ok(/director=myroom/.test(camDirectorUrl(push, 'KEY')) && /api=KEY/.test(camDirectorUrl(push, 'KEY')), 'monitor console for their room');

const view = parseCamLink('https://vdo.ninja/?view=abc123&room=r2&solo#p=secret');
ok(view.vdo.isView && view.vdo.password === 'secret' && camViewUrl(view, '') === view.url, 'a view link is used exactly as pasted (fragment password read)');

const obs = parseCamLink('https://obs.ninja/?view=x1,x2');
ok(obs.vdo && obs.vdo.streamId === 'x1' && obs.vdo.room === '', 'obs.ninja, first stream of a multi-view, no room');
ok(camDirectorUrl(obs, 'K') === '', 'no room: nothing to monitor');

const self = parseCamLink('https://cams.myleague.com/vdo/?room=desk&view=host');
ok(self.vdo && self.vdo.base === 'https://cams.myleague.com/vdo' && self.vdo.streamId === 'host', 'self-hosted VDO.Ninja keeps its own host');

const other = parseCamLink('https://player.twitch.tv/?channel=somecaster&parent=localhost');
ok(other.vdo === null && camViewUrl(other, '') === other.url && camJoinUrl(other) === '', 'any other link: shown as-is, no join link');
ok(parseCamLink('not a url').vdo === null, 'junk is kept as text, never mapped');
console.log('cam-link: all ' + pass + ' checks passed');
