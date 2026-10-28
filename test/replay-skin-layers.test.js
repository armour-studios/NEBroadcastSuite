// node test/replay-skin-layers.test.js
// Replay transition "background" (state.replay.skin) layering, in every RL overlay that plays the
// transition. markReplaySkin() reads the image: a FRAME (transparent centre) stays on top so its
// edges frame the transition; a full BACKGROUND (.is-bg) goes behind the logo and REPLAY text.
// In the Cinema style the cover is a solid scrim, so a background must sit ABOVE that scrim (and
// below the letterbox and type), or it never shows on the intro or the outro.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

for (const f of ['overlay/rl-hud.html', 'overlay/rl-player.html', 'overlay/replay-fx.js']) {
  const s = read(f);
  ok(/function markReplaySkin\(img\)/.test(s), f + ': classifies the background');
  ok(/\.replay-skin\.is-bg\{z-index:0;\}/.test(s), f + ': a background goes behind the logo and text');
  ok(/markReplaySkin\(sk\)/.test(s), f + ': every transition (intro and outro) runs it');
}
for (const f of ['overlay/rl-hud.html', 'overlay/replay-fx.js']) {
  const s = read(f);
  ok(/\.replay-wipe\.style-cinema \.replay-scrim\{z-index:0;\}/.test(s) && /\.replay-wipe\.style-cinema \.replay-skin\.is-bg\{z-index:1;\}/.test(s),
    f + ': Cinema puts the background above its solid cover');
  ok(/\.replay-wipe\.style-cinema\.logo-only \.replay-skin\.is-bg\{filter:brightness\(\.55\);\}/.test(s), f + ': Cinema outro darkens it like the slam outro');
}
// The test-trigger / dev panels only appear on request: anywhere that is not OBS (vMix, the app's
// previews) used to show them on air.
{
  const hud = read('overlay/rl-hud.html');
  ok(hud.includes("if(/[?&]dev\\b/.test(location.search)) bar.classList.add('show');") && !hud.includes('(!inOBS && !framed)'), 'RL HUD dev bar needs ?dev');
}
for (const f of ['overlay/lol-hud.html', 'overlay/valorant.html']) ok(/if \(!devMode\) return;/.test(read(f)), f + ': dev panel needs ?dev=1');

console.log('replay-skin-layers: all ' + pass + ' checks passed');
