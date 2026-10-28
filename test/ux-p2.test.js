// node test/ux-p2.test.js
// UX audit 2026-10-15, P2 items (docs/audits/ux-audit-2026-10-15.md): source-level checks that the
// fixes stay in.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// UX-52: a failed Discord sign-in shows a styled page with next steps, never "check the terminal".
const auth = read('backend/http/auth.js');
ok(!/check the terminal/.test(auth), 'UX-52: no "check the terminal" message');
ok(/function discordFailPage\(title, msg, detail\)/.test(auth), 'UX-52: styled failure page');
ok((auth.match(/discordFailPage\('/g) || []).length >= 4, 'UX-52: every plain-text failure on the callback uses it');
ok(/replace\(\/\[&<>"'\]\/g/.test(auth), 'UX-52: the reason is escaped');

// UX-46: Show now starts disabled until a clip is loaded; the toasts name "Plays in".
const html = read('control-panel/index.html');
ok(/id="rp-to-program"[^>]*disabled/.test(html), 'UX-46: Show now starts disabled');
const rp = read('control-panel/app/14-qrail-replays.js');
ok(/showNow\.disabled = !url/.test(rp), 'UX-46: loading a clip enables it');
ok(!/next to "To Air"/.test(rp) && /"Plays in"/.test(rp), 'UX-46: toasts point at "Plays in"');

// UX-47: the AI director no longer says "armed" for every game, and its buttons need a suggestion.
const dir = read('control-panel/app/12-marketplace-replays.js');
ok(/b\.disabled = !d\.primary/.test(dir), 'UX-47: Accept / Decline / Lock need a suggestion');
ok(/currentState\.activeGame !== 'csgo' \? 'Auto-switch is on, but only CS2/.test(dir), 'UX-47: armed only for CS2');

// UX-50: the Modern sidebar tightens on short windows so Library is not hidden under the footer.
const css = read('control-panel/ui-modern.css');
ok(/@media \(max-height: 1000px\) and \(min-width: 901px\)[\s\S]{0,200}\.mx-item \{ height: 35px; \}/.test(css), 'UX-50: tighter rows under 1000px tall');

// UX-43: the Match details hint no longer points at team boxes "below" in a drawer that has none.
ok(!/in the team boxes below/.test(html) && /in its team card on the Match page/.test(html), 'UX-43: record hint names the Match page');

// UX-44: a chat mode Twitch refuses says why, and the dock switch goes back.
const panels = read('control-panel/app/03-panels.js'), tw = read('control-panel/app/15-twitch.js');
ok(/function twitchChatModeError\(body, what\)/.test(tw), 'UX-44: one place words the failure');
ok((panels.match(/box\.checked = !on; twitchChatModeError/g) || []).length >= 4, 'UX-44: dock switches revert and say why (modes + shield)');
ok(/else twitchChatModeError\(/.test(tw), 'UX-44: chat panel mode buttons say why');

// UX-51: the preview says sample teams until real data arrives; the badge is readable when embedded.
const sb = read('overlay/scene-base.js'), uis = read('control-panel/ui-style.js');
ok(/postMessage\(\{ type: 'ne-preview', live: true \}/.test(sb) && /_pwBadge\.textContent = 'PREVIEW';/.test(sb), 'UX-51: live data drops "sample data" and tells the panel');
ok(/_pwEmbedded \? '44px/.test(sb), 'UX-51: badge drawn big when embedded in the panel');
ok(/Showing sample teams until it connects to the app\./.test(uis) && /e\.data\.type === 'ne-preview'/.test(uis), 'UX-51: panel caption follows the preview');

// Dashboard brand bar: the game's overlay style changes in place (no trip to the Overlays page).
const ovp = read('control-panel/overlays-page.js');
ok(/class="mx-lo-pick" data-game=/.test(ovp) && /closest\('#dbk-look-ov \.mx-lo-pick'\)/.test(ovp) && /send\('set_theme', \{ game: sel\.getAttribute\('data-game'\), theme: sel\.value \}\)/.test(ovp),
  'Dashboard overlay card switches the style in place');

console.log('ux-p2: all ' + pass + ' checks passed');
