'use strict';
// Player cam name matching: one rule everywhere. The HUDs (React HUD, Worlds HUD, CS2), the lobby
// cams scene and the panel's Player cams page each match a saved cam to an in-game player by name
// when there is no account id. They drifted once ("alpha 3" never found "Alpha3" because one copy
// kept the space), so this checks every copy is the same rule and that the rule does what it says.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const RULE = "normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/\\([^)]*\\)/g, '').replace(/[\\s_.\\-]+/g, '')";
const squash = (s) => s.replace(/\s+/g, '');

test('every cam matcher uses the same name rule', () => {
  for (const f of ['overlay/scene-base.js', 'overlay/rl-hud.html', 'overlay/rl-worlds.html', 'control-panel/app/01-shell.js']) {
    assert.ok(squash(read(f)).includes(squash(RULE)), f + ' carries the shared cam name rule');
  }
  for (const f of ['overlay/csgo.html', 'overlay/lobby-cams.html']) {
    assert.ok(/SceneBase\.camKey\(s\)/.test(read(f)), f + ' uses SceneBase.camKey');
  }
});

test('the rule ignores case, spacing, punctuation, accents and a (note)', () => {
  const key = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[\s_.\-]+/g, '');
  const same = [['alpha 3', 'Alpha3'], ['Soku(?)', 'soku'], ['Pokeman035', 'Pokeman 035'], ['Bakura.', 'bakura'], ['Vaiofoxx xX', 'vaiofoxxxx'], ['José', 'jose'], ['dark_knight', 'Dark-Knight']];
  same.forEach(([a, b]) => assert.strictEqual(key(a), key(b), a + ' = ' + b));
  assert.notStrictEqual(key('Alpha1'), key('Alpha2'));
  assert.strictEqual(key('(?)'), '', 'a name that is only a note matches nothing');
});
