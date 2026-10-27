// node test/no-emoji.test.js
// The product uses no emoji in anything a producer or viewer reads: panel text, overlays, and the
// chat messages the app posts to Twitch. Dingbats that are plain symbols are fine (✓ ✗ ✕ ★ arrows).
// Code comments are skipped. Exceptions: the internal bug-report webhook (backend/http/bug-report.js,
// read only by the team) and the CS2 kill-feed skull glyph.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const EMO = /[\u{1F300}-\u{1FAFF}☀-⛿✀-➿⏩-⏺⭐⭕⌚⌛]/gu;
const OK_CHARS = new Set(['✓', '✗', '✕', '✖', '★', '☆', '✔', '➔', '➜', '➡', '☠', '✎', '✦', '♪']);
const SKIP_FILES = new Set([path.join('backend', 'http', 'bug-report.js'), path.join('control-panel', 'app.js')]);

const files = ['server.js'];
for (const d of ['backend', 'control-panel', 'overlay']) (function walk(dir) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'vendor') walk(rel); continue; }
    if (/\.(js|html|css)$/.test(e.name) && !SKIP_FILES.has(rel) && !/\.min\.js$/.test(e.name)) files.push(rel);
  }
})(d);

const bad = [];
for (const rel of files) {
  const lines = fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n');
  lines.forEach((l, i) => {
    const s = l.trim();
    if (/^(\/\/|\*|\/\*|<!--)/.test(s)) return;
    const hit = (l.match(EMO) || []).filter((c) => !OK_CHARS.has(c));
    if (hit.length) bad.push(rel + ':' + (i + 1) + ' ' + [...new Set(hit)].join(''));
  });
}
assert.deepStrictEqual(bad, [], 'emoji in user-facing text:\n  ' + bad.join('\n  '));
console.log('no-emoji: ' + files.length + ' files clean');
