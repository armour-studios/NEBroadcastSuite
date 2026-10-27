// node test/rl-statsapi-setup.test.js
// One-click Rocket League Stats API setup (backend/rl-statsapi-setup.js, UX-23): finding the ini
// through Epic's manifests, reading on/off, and turning it on without touching other lines.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const rl = require('../backend/rl-statsapi-setup');

let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ne-rlapi-'));

// The file as Rocket League ships it: the API is off.
const SHIPPED = '[TAGame.MatchStatsExporter_TA]\r\nPort=49123\r\nPacketSendRate=0\r\n\r\n[Other.Section]\r\nPacketSendRate=0\r\n';

// setRate: the exporter section only, CRLF kept, a rate already above 0 kept.
{
  const on = rl.setRate(SHIPPED);
  ok(/\[TAGame\.MatchStatsExporter_TA\]\r\nPort=49123\r\nPacketSendRate=10\r\n/.test(on), 'the shipped file gets PacketSendRate=10');
  ok(/\[Other\.Section\]\r\nPacketSendRate=0/.test(on), 'other sections are left alone');
  ok(rl.setRate('[TAGame.MatchStatsExporter_TA]\nPort=49123\nPacketSendRate=30\n') === '[TAGame.MatchStatsExporter_TA]\nPort=49123\nPacketSendRate=30\n', 'a rate the producer set is kept');
  const added = rl.setRate('[TAGame.MatchStatsExporter_TA]\n; comment\n');
  ok(rl.readSection(added).packetsendrate === '10' && rl.readSection(added).port === '49123', 'missing keys are added to the section');
  const noSec = rl.setRate('[Something]\nA=1\n');
  ok(rl.readSection(noSec).packetsendrate === '10' && /^\[Something\]\nA=1\n/.test(noSec), 'a missing section is appended');
}

// readIni / enable on a real file, with a one-time backup.
{
  const file = path.join(tmp, 'DefaultStatsAPI.ini');
  fs.writeFileSync(file, SHIPPED);
  ok(rl.readIni(file).state === 'off', 'shipped file reads as off');
  const r = rl.enable(file);
  ok(r.state === 'on' && r.rate === 10 && r.port === 49123, 'enable turns it on');
  ok(fs.readFileSync(file + '.ne-backup', 'utf8') === SHIPPED, 'the original is backed up');
  rl.enable(file);
  ok(fs.readFileSync(file + '.ne-backup', 'utf8') === SHIPPED, 'a second enable keeps the first backup');
  ok(rl.readIni(path.join(tmp, 'nope.ini')).state === 'missing', 'no file reads as missing');
}

// Epic: the install manifest names the folder.
(async () => {
  const man = path.join(tmp, 'Manifests');
  const inst = path.join(tmp, 'Epic Games', 'rocketleague');
  fs.mkdirSync(man, { recursive: true });
  fs.mkdirSync(path.join(inst, 'TAGame', 'Config'), { recursive: true });
  fs.writeFileSync(path.join(inst, 'TAGame', 'Config', 'DefaultStatsAPI.ini'), SHIPPED);
  fs.writeFileSync(path.join(man, 'A1B2.item'), JSON.stringify({ AppName: 'Sugar', DisplayName: 'Rocket League®', InstallLocation: inst }));
  fs.writeFileSync(path.join(man, 'other.item'), JSON.stringify({ AppName: 'Fortnite', InstallLocation: path.join(tmp, 'fn') }));
  const f = await rl.find({ steamCandidates: [path.join(tmp, 'no-steam', 'x.ini')], epicManifestDir: man });
  ok(f.launcher === 'Epic' && f.path === path.join(inst, 'TAGame', 'Config', 'DefaultStatsAPI.ini'), 'found through the Epic manifest');
  const none = await rl.find({ steamCandidates: [], epicManifestDir: path.join(tmp, 'empty') });
  ok(none.path === '', 'nothing found reads as no path');
  console.log('rl-statsapi-setup: all ' + pass + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
