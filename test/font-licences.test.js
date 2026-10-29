// node test/font-licences.test.js
// Every font file that ships (overlay/**, assets/**, control-panel/**) must be on this list of fonts
// we may redistribute. Commercial fonts (Shapiro, Akko Pro, Skip Std) and game-studio fonts came in
// with ported overlays and had to be removed; this stops the next port from bringing them back.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
// file name -> licence
const ALLOWED = {
  'NotoSans-Bold.ttf': 'OFL', 'NotoSans-Condensed.otf': 'OFL',
  'inter-500.woff2': 'OFL', 'inter-600.woff2': 'OFL', 'inter-700.woff2': 'OFL', 'inter-800.woff2': 'OFL',
  'montserrat-500.woff2': 'OFL', 'montserrat-700.woff2': 'OFL', 'montserrat-800.woff2': 'OFL',
  'black-ops-one-400.woff2': 'OFL',   // Black Ops One, James Grieshaber (Google Fonts)
  'rajdhani-400.woff2': 'OFL', 'rajdhani-500.woff2': 'OFL', 'rajdhani-600.woff2': 'OFL', 'rajdhani-700.woff2': 'OFL',
  // SNK overlays (Google Fonts): Barlow Condensed, Chakra Petch, Cinzel, Teko
  'barlow-condensed-600.woff2': 'OFL', 'barlow-condensed-700.woff2': 'OFL', 'barlow-condensed-700i.woff2': 'OFL',
  'chakra-petch-600i.woff2': 'OFL', 'chakra-petch-700i.woff2': 'OFL',
  'cinzel-700.woff2': 'OFL', 'cinzel-900.woff2': 'OFL',
  'teko-500.woff2': 'OFL', 'teko-600.woff2': 'OFL', 'teko-700.woff2': 'OFL',
};
const FA = /^fa-(brands-400|regular-400|solid-900|v4compatibility)\.(woff2|ttf)$/;   // Font Awesome Free: OFL fonts

const found = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue; }
    if (/\.(otf|ttf|woff2?|eot)$/i.test(e.name)) found.push(path.relative(ROOT, p));
  }
})(ROOT + path.sep + 'overlay');
for (const d of ['assets', 'control-panel']) (function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue; }
    if (/\.(otf|ttf|woff2?|eot)$/i.test(e.name)) found.push(path.relative(ROOT, p));
  }
})(path.join(ROOT, d));

const bad = found.filter((f) => !ALLOWED[path.basename(f)] && !FA.test(path.basename(f)));
assert.deepStrictEqual(bad, [], 'font files with no redistribution licence on the list: ' + bad.join(', '));

// No stylesheet still names a removed font.
const css = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue; }
    if (/\.(css|html)$/i.test(e.name)) css.push(p);
  }
})(path.join(ROOT, 'overlay'));
const stale = css.filter((p) => /'(Akko Pro|Skip Std B|Shapiro [^']*|GGfont_STRIVE)'/.test(fs.readFileSync(p, 'utf8')));
assert.deepStrictEqual(stale.map((p) => path.relative(ROOT, p)), [], 'stylesheets still naming a removed commercial font');

console.log('font-licences: ' + found.length + ' font files, all licensed for redistribution');
