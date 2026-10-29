#!/usr/bin/env node
// Writes THIRD_PARTY_NOTICES.txt: the licence of every production dependency that ships in the
// installer (from package-lock.json, dev dependencies excluded), plus the code, fonts and icons that
// were copied into the repo by hand. Run by the build scripts; also fine to run on its own.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
const LICENSE_FILES = /^(licen[sc]e|copying|notice)(\.(md|txt|markdown))?$/i;

const VENDORED = [
  ['Font Awesome Free 6.5', 'Icons CC BY 4.0, fonts SIL OFL 1.1, code MIT', 'https://fontawesome.com/license/free', 'overlay/fgc/static/fa'],
  ['Inter', 'SIL Open Font License 1.1', 'https://github.com/rsms/inter', 'assets/fonts/inter-*'],
  ['Montserrat', 'SIL Open Font License 1.1', 'https://github.com/JulietaUla/Montserrat', 'assets/fonts/montserrat-*'],
  ['Rajdhani', 'SIL Open Font License 1.1', 'https://fonts.google.com/specimen/Rajdhani', 'assets/fonts/rajdhani-*'],
  ['Black Ops One', 'SIL Open Font License 1.1', 'https://fonts.google.com/specimen/Black+Ops+One', 'assets/fonts/black-ops-one-*'],
  ['Noto Sans', 'SIL Open Font License 1.1', 'https://fonts.google.com/noto', 'overlay/fgc/sf6/fonts'],
  ['Barlow Condensed', 'SIL Open Font License 1.1', 'https://fonts.google.com/specimen/Barlow+Condensed', 'overlay/snk/fonts/barlow-condensed-*'],
  ['Chakra Petch', 'SIL Open Font License 1.1', 'https://fonts.google.com/specimen/Chakra+Petch', 'overlay/snk/fonts/chakra-petch-*'],
  ['Cinzel', 'SIL Open Font License 1.1', 'https://fonts.google.com/specimen/Cinzel', 'overlay/snk/fonts/cinzel-*'],
  ['Teko', 'SIL Open Font License 1.1', 'https://fonts.google.com/specimen/Teko', 'overlay/snk/fonts/teko-*'],
  ['three.js', 'MIT', 'https://github.com/mrdoob/three.js', 'assets/vendor/three.module.min.js'],
  ['animate.css 4.1.1', 'MIT', 'https://github.com/animate-css/animate.css', 'overlay (animations)'],
  ['Sortable 1.15.0', 'MIT', 'https://github.com/SortableJS/Sortable', 'control panel lists'],
  ['Tesseract English trained data', 'Apache-2.0', 'https://github.com/tesseract-ocr/tessdata', 'assets/ocr'],
  ['FGCasterOverlay', 'MIT (code only)', 'https://github.com/LolJohn11/FGCasterOverlay', 'overlay/fgc'],
  ['cs-hud (radar images)', 'ISC', 'https://github.com/drweissbrot/cs-hud', 'assets/csgo/maps (see LICENSE-cs-hud.txt)'],
  ['Electron / Chromium', 'MIT / BSD and others', 'https://github.com/electron/electron', 'LICENSE.electron.txt and LICENSES.chromium.html in the install folder'],
];

const out = [];
out.push('Broadcast Studio: third-party notices');
out.push('Broadcast Studio includes the open-source software and assets listed below. Each is the');
out.push('property of its authors and is used under the licence shown. Full licence texts follow.');
out.push('');
out.push('== Code, fonts and assets included directly ==');
for (const [name, lic, url, where] of VENDORED) out.push(`- ${name}: ${lic} (${url}) [${where}]`);
out.push('');
out.push('== npm packages shipped with the app ==');
const texts = [];
const rows = [];
for (const [key, meta] of Object.entries(lock.packages || {})) {
  if (!key.startsWith('node_modules/') || meta.dev || meta.devOptional) continue;
  const dir = path.join(ROOT, key);
  if (!fs.existsSync(path.join(dir, 'package.json'))) continue;
  let pkg = {};
  try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch (e) { continue; }
  const name = pkg.name || key.replace(/^.*node_modules\//, '');
  const lic = typeof pkg.license === 'string' ? pkg.license : (pkg.license && pkg.license.type) || (Array.isArray(pkg.licenses) ? pkg.licenses.map((l) => l.type || l).join(' OR ') : 'see package');
  rows.push(`- ${name}@${pkg.version}: ${lic}`);
  const f = (fs.readdirSync(dir).find((x) => LICENSE_FILES.test(x)));
  if (f) {
    try { texts.push(`---------- ${name}@${pkg.version} (${lic}) ----------\n` + fs.readFileSync(path.join(dir, f), 'utf8').trim() + '\n'); } catch (e) {}
  } else {
    texts.push(`---------- ${name}@${pkg.version} (${lic}) ----------\nNo licence file is included in the package; licensed under ${lic}${pkg.repository ? ' (' + (pkg.repository.url || pkg.repository) + ')' : ''}.\n`);
  }
}
rows.sort((a, b) => a.localeCompare(b));
out.push(...rows);
out.push('');
out.push('== Licence texts ==');
out.push('');
out.push(...texts);
fs.writeFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.txt'), out.join('\n'), 'utf8');
console.log('THIRD_PARTY_NOTICES.txt: ' + rows.length + ' packages, ' + VENDORED.length + ' vendored items');
