// node scripts/pack-overwolf.js
// Packs the Overwolf relay (companion-overwolf/) into an .opk for the Overwolf dev console / store:
// a zip with manifest.json at its root. Output: companion-overwolf/dist/NE-Broadcast-Suite-Relay-<version>.opk
// (dist/ is git-ignored). Icons first: node_modules/electron/dist/electron scripts/make-overwolf-icons.js
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const DIR = path.join(__dirname, '..', 'companion-overwolf');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const version = manifest.meta.version;

// Everything the manifest points at must be in the package, or Overwolf rejects it on load.
const need = ['background.html', 'settings.html', 'relay-core.js',
  manifest.meta.icon, manifest.meta.icon_gray, manifest.meta.launcher_icon, manifest.meta.window_icon].filter(Boolean);
const missing = need.filter((f) => !fs.existsSync(path.join(DIR, f)));
if (missing.length) { console.error('[overwolf] missing: ' + missing.join(', ')); process.exit(1); }

const SKIP = new Set(['dist', 'SUBMISSION.md']);
const zip = new AdmZip();
(function add(rel) {
  for (const name of fs.readdirSync(path.join(DIR, rel))) {
    if (!rel && SKIP.has(name)) continue;
    const r = rel ? rel + '/' + name : name;
    if (fs.statSync(path.join(DIR, r)).isDirectory()) add(r);
    else zip.addFile(r, fs.readFileSync(path.join(DIR, r)));
  }
})('');
fs.mkdirSync(path.join(DIR, 'dist'), { recursive: true });
const out = path.join(DIR, 'dist', 'NE-Broadcast-Suite-Relay-' + version + '.opk');
zip.writeZip(out);
console.log('[overwolf] packed ' + zip.getEntries().length + ' files -> ' + path.relative(process.cwd(), out));
