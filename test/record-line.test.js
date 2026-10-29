// node test/record-line.test.js
// Team record + start.gg seed on the overlays. The server sends teamRecords.blueLine / orangeLine /
// lineOn ("SEED 3 · 5-1"); overlays read it through a local recLine() helper. An overlay that calls
// recLine() without defining it throws on every render (Overwatch, Smash and Line-up did once).
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };
const dir = path.join(__dirname, '..', 'overlay');

const files = fs.readdirSync(dir).filter((f) => f.endsWith('.html')).map((f) => path.join(dir, f));
let users = 0;
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  if (!/\brecLine\(/.test(s)) continue;
  users++;
  ok(/const recLine = \(tr\) =>/.test(s), path.basename(f) + ' defines recLine before using it');
}
ok(users >= 7, 'the record overlays use the combined line (' + users + ')');

const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
ok(/const line = \(seed, rec\) => \[showSeed && seed \? 'SEED ' \+ seed : '', tr\.enabled && rec \? rec : ''\]/.test(server), 'server builds the seed + record line');
ok(/lineOn: !!\(blueLine \|\| orangeLine\)/.test(server), 'server says when the line is on');
ok(/set_team_seed\(msg\)/.test(fs.readFileSync(path.join(__dirname, '..', 'backend', 'ws', 'match.js'), 'utf8')), 'a seed can be typed per team');
for (const f of ['scorebar.html', 'valorant-frame.html']) ok(/tr\.lineOn \? \(tr\.blueLine/.test(fs.readFileSync(path.join(dir, f), 'utf8')), f + ' shows the line');
console.log('record-line: all ' + pass + ' checks passed');
