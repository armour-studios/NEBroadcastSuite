// backend/rl-statsapi-setup.js — one-click Rocket League Stats API setup.
//
// find(): where Rocket League keeps DefaultStatsAPI.ini, read from the launchers (no typing paths):
//   Steam: every library in steamapps/libraryfolders.vdf, steamapps/common/rocketleague.
//   Epic:  the launcher's install manifests (ProgramData/Epic/EpicGamesLauncher/Data/Manifests/*.item).
// readIni(): is the API on (PacketSendRate above 0), off, or is the file missing.
// enable(): backs the file up once (DefaultStatsAPI.ini.ne-backup), then sets PacketSendRate=10 and
//   Port=49123 under [TAGame.MatchStatsExporter_TA]. Every other line is left as it was. The game
//   reads the file at launch, so a running Rocket League needs a restart.
//
// Only ever runs when the producer presses the button. Nothing here touches Steam or Epic settings.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const SECTION = 'TAGame.MatchStatsExporter_TA';
const INI_SUB = path.join('TAGame', 'Config', 'DefaultStatsAPI.ini');
const RATE = 10;
const PORT = 49123;

function parseLibraryFolders(text) {
  const out = [];
  const re = /"path"\s+"([^"]+)"/gi;
  let m;
  while ((m = re.exec(String(text || '')))) out.push(m[1].replace(/\\\\/g, '\\'));
  return out;
}

function regSteamPath() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve('');
    const child = execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true, timeout: 4000 }, (err, stdout) => {
      if (err) return resolve('');
      const m = /SteamPath\s+REG_SZ\s+(.+)/i.exec(String(stdout || ''));
      resolve(m ? m[1].trim().replace(/\//g, '\\') : '');
    });
    // This runs at launch, unasked: a child 'error' with no listener must never become an uncaught
    // exception in the main process (the callback already resolves '').
    if (child && typeof child.on === 'function') child.on('error', () => resolve(''));
  });
}

const exists = (p) => { try { return fs.existsSync(p); } catch (_) { return false; } };

async function steamCandidates() {
  const roots = [];
  const reg = await regSteamPath();
  if (reg) roots.push(reg);
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  roots.push(path.join(pf86, 'Steam'), path.join(pf, 'Steam'));
  const libs = [];
  for (const r of [...new Set(roots)].filter(exists)) {
    libs.push(r);
    try { parseLibraryFolders(fs.readFileSync(path.join(r, 'steamapps', 'libraryfolders.vdf'), 'utf8')).forEach((l) => libs.push(l)); } catch (_) {}
  }
  return [...new Set(libs.map((l) => path.normalize(l)))].map((l) => path.join(l, 'steamapps', 'common', 'rocketleague', INI_SUB));
}

// Epic writes one JSON .item per installed game; Rocket League's AppName is "Sugar".
function epicCandidates(manifestDir) {
  const dir = manifestDir || path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  const out = [];
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /\.item$/i.test(f)); } catch (_) { return out; }
  for (const f of files) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (j && j.InstallLocation && (/^sugar$/i.test(j.AppName || '') || /rocket league/i.test(j.DisplayName || ''))) out.push(path.join(j.InstallLocation, INI_SUB));
    } catch (_) {}
  }
  return out;
}

// Resolves { path, launcher } for the first install found, or { path: '' }.
async function find(opts) {
  const o = opts || {};
  const steam = o.steamCandidates || await steamCandidates();
  for (const p of steam) if (exists(p)) return { path: p, launcher: 'Steam' };
  for (const p of epicCandidates(o.epicManifestDir)) if (exists(p)) return { path: p, launcher: 'Epic' };
  return { path: '' };
}

// The [TAGame.MatchStatsExporter_TA] block's keys (case-insensitive), from ini text.
function readSection(text) {
  const out = {};
  let inSec = false;
  String(text || '').split(/\r?\n/).forEach((line) => {
    const h = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (h) { inSec = h[1].trim().toLowerCase() === SECTION.toLowerCase(); return; }
    if (!inSec) return;
    const kv = /^\s*([^=;#\s]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (kv) out[kv[1].toLowerCase()] = kv[2];
  });
  return out;
}

// 'on' | 'off' | 'missing', with the port the game will use.
function readIni(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return { state: 'missing', path: file || '' }; }
  const sec = readSection(text);
  const rate = Number(sec.packetsendrate);
  return { state: rate > 0 ? 'on' : 'off', rate: Number.isFinite(rate) ? rate : 0, port: Number(sec.port) || PORT, path: file };
}

// Returns the ini text with PacketSendRate (and Port when absent) set in the exporter section.
// A rate the producer already set above 0 is kept.
function setRate(text) {
  const nl = /\r\n/.test(text) ? '\r\n' : '\n';
  const lines = String(text || '').split(/\r?\n/);
  let start = -1, end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const h = /^\s*\[([^\]]+)\]\s*$/.exec(lines[i]);
    if (!h) continue;
    if (start >= 0) { end = i; break; }
    if (h[1].trim().toLowerCase() === SECTION.toLowerCase()) start = i;
  }
  if (start < 0) {
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    return lines.concat(['', '[' + SECTION + ']', 'Port=' + PORT, 'PacketSendRate=' + RATE, '']).join(nl);
  }
  let sawRate = false, sawPort = false;
  for (let i = start + 1; i < end; i++) {
    const kv = /^(\s*)([^=;#\s]+)(\s*=\s*)(.*?)\s*$/.exec(lines[i]);
    if (!kv) continue;
    const key = kv[2].toLowerCase();
    if (key === 'packetsendrate') { sawRate = true; if (!(Number(kv[4]) > 0)) lines[i] = kv[1] + kv[2] + kv[3] + RATE; }
    if (key === 'port') sawPort = true;
  }
  const add = [];
  if (!sawPort) add.push('Port=' + PORT);
  if (!sawRate) add.push('PacketSendRate=' + RATE);
  if (add.length) {
    let at = end;
    while (at > start + 1 && lines[at - 1].trim() === '') at--;
    lines.splice(at, 0, ...add);
  }
  return lines.join(nl);
}

// Back the file up once, then turn the API on. Resolves the new readIni() result.
function enable(file) {
  const text = fs.readFileSync(file, 'utf8');
  const backup = file + '.ne-backup';
  if (!exists(backup)) fs.writeFileSync(backup, text, 'utf8');
  const next = setRate(text);
  if (next !== text) fs.writeFileSync(file, next, 'utf8');
  return Object.assign(readIni(file), { backup });
}

module.exports = { find, readIni, enable, setRate, readSection, epicCandidates, parseLibraryFolders, PORT, RATE };
