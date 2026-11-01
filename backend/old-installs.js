'use strict';
// Leftover older copies of the app on this PC (Windows).
//
// 0.8.1 and earlier ("NE Broadcast Suite") used the assisted installer, which could install for all
// users into Program Files. Since 0.9 the one-click installer installs per user under a new name, so
// an update can leave that old copy behind with its shortcuts (on the shared Public desktop / Start
// menu, which a per-user install cannot touch). Opening the old shortcut then runs 0.8.1 again, and
// because both copies share one settings folder, the old copy drops every setting it does not know
// (the Streamlabs token among them). This finds such copies so the app can offer to remove them.
const { execFile, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOTS = [
  { root: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall', scope: 'machine' },
  { root: 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall', scope: 'machine' },
  { root: 'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall', scope: 'user' },
];
const NAMES = /^(NE Broadcast Suite|Broadcast Studio)$/i;

// `reg query <root> /s` output -> [{ key, values: { Name: data } }]
function parseReg(text) {
  const out = []; let cur = null;
  String(text || '').split(/\r?\n/).forEach((line) => {
    if (/^HKEY_/.test(line)) { cur = { key: line.trim(), values: {} }; out.push(cur); return; }
    const m = /^\s{4}(.+?)\s{4}(REG_[A-Z_]+)\s{0,4}(.*)$/.exec(line);
    if (m && cur) cur.values[m[1]] = m[3];
  });
  return out;
}

function regQuery(root) {
  return new Promise((resolve) => {
    execFile('reg', ['query', root, '/s'], { windowsHide: true, maxBuffer: 32 * 1024 * 1024 }, (err, stdout) => resolve(err ? '' : stdout));
  });
}

const sameDir = (a, b) => !!a && !!b && path.resolve(a).toLowerCase().replace(/[\\/]+$/, '') === path.resolve(b).toLowerCase().replace(/[\\/]+$/, '');

// Every installed copy of this app that is NOT the one running (ownDir = the running exe's folder)
// and whose folder still exists. [{ name, version, location, scope, uninstall }]
async function findOldInstalls(ownDir, { query = regQuery, exists = fs.existsSync } = {}) {
  if (process.platform !== 'win32' && query === regQuery) return [];
  const found = [];
  for (const { root, scope } of ROOTS) {
    for (const k of parseReg(await query(root))) {
      const v = k.values;
      if (!NAMES.test(String(v.DisplayName || '').trim())) continue;
      const location = String(v.InstallLocation || '').replace(/^"|"$/g, '');
      if (!location || sameDir(location, ownDir) || !exists(location)) continue;
      const uninstall = String(v.QuietUninstallString || '') || (v.UninstallString ? v.UninstallString + ' /S' : '');
      if (!uninstall) continue;
      if (found.some((f) => sameDir(f.location, location))) continue;
      found.push({ name: String(v.DisplayName).trim(), version: String(v.DisplayVersion || '').trim(), location, scope, uninstall });
    }
  }
  return found;
}

// "C:\path\Uninstall X.exe" /allusers /S  ->  { exe, args }
function splitCommand(cmd) {
  const s = String(cmd || '').trim();
  const m = /^"([^"]+)"\s*(.*)$/.exec(s) || /^(\S+\.exe)\s*(.*)$/i.exec(s);
  return m ? { exe: m[1], args: m[2] } : null;
}

// Run one copy's uninstaller. An all-users copy needs Windows' permission prompt (elevated through
// PowerShell's Start-Process -Verb RunAs); a per-user one runs directly. Resolves when it finishes.
function removeInstall(inst) {
  return new Promise((resolve) => {
    const c = splitCommand(inst && inst.uninstall);
    if (!c || !/\.exe$/i.test(c.exe)) return resolve({ ok: false, error: 'No uninstaller found.' });
    const q = (x) => "'" + String(x).replace(/'/g, "''") + "'";
    const args = c.args ? ' -ArgumentList ' + q(c.args) : '';
    const ps = inst.scope === 'machine'
      ? 'try { Start-Process -FilePath ' + q(c.exe) + args + ' -Verb RunAs -Wait; exit 0 } catch { exit 1 }'
      : 'try { Start-Process -FilePath ' + q(c.exe) + args + ' -Wait; exit 0 } catch { exit 1 }';
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });
    p.on('error', (e) => resolve({ ok: false, error: e.message }));
    p.on('exit', (code) => resolve(code === 0 ? { ok: true } : { ok: false, error: 'The uninstaller did not run (permission refused?).' }));
  });
}

module.exports = { findOldInstalls, removeInstall, parseReg, splitCommand };
