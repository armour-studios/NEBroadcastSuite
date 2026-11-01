'use strict';
// Leftover older copies of the app (backend/old-installs.js): the all-users 0.8.1 copy an update
// left behind kept opening from its old shortcut and wiping newer settings.
const test = require('node:test');
const assert = require('node:assert');
const { findOldInstalls, parseReg, splitCommand } = require('../backend/old-installs');

const OLD = [
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\5f1a-old',
  '    DisplayName    REG_SZ    NE Broadcast Suite',
  '    DisplayVersion    REG_SZ    0.8.1',
  '    InstallLocation    REG_SZ    C:\\Program Files\\NE Broadcast Suite',
  '    QuietUninstallString    REG_SZ    "C:\\Program Files\\NE Broadcast Suite\\Uninstall NE Broadcast Suite.exe" /allusers /S',
  '',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Other',
  '    DisplayName    REG_SZ    Some Other App',
  '    InstallLocation    REG_SZ    C:\\Program Files\\Other',
  '',
].join('\r\n');
const MINE = [
  'HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\5f1a-new',
  '    DisplayName    REG_SZ    Broadcast Studio',
  '    DisplayVersion    REG_SZ    0.9.6',
  '    InstallLocation    REG_SZ    C:\\Users\\curt\\AppData\\Local\\Programs\\broadcast-studio',
  '    UninstallString    REG_SZ    "C:\\Users\\curt\\AppData\\Local\\Programs\\broadcast-studio\\Uninstall Broadcast Studio.exe" /currentuser',
  '',
].join('\r\n');
const query = async (root) => (root.startsWith('HKLM\\SOFTWARE\\Microsoft') ? OLD : root.startsWith('HKCU') ? MINE : '');
const OWN = 'C:\\Users\\curt\\AppData\\Local\\Programs\\broadcast-studio';

test('reads reg query output', () => {
  const keys = parseReg(OLD);
  assert.strictEqual(keys.length, 2);
  assert.strictEqual(keys[0].values.DisplayVersion, '0.8.1');
  assert.strictEqual(keys[0].values.InstallLocation, 'C:\\Program Files\\NE Broadcast Suite');
});

test('finds the old all-users copy and never the running one', async () => {
  const found = await findOldInstalls(OWN, { query, exists: () => true });
  assert.strictEqual(found.length, 1);
  assert.deepStrictEqual({ name: found[0].name, version: found[0].version, scope: found[0].scope }, { name: 'NE Broadcast Suite', version: '0.8.1', scope: 'machine' });
});

test('a copy whose folder is already gone is not reported', async () => {
  const found = await findOldInstalls(OWN, { query, exists: (p) => !/NE Broadcast Suite/.test(p) });
  assert.strictEqual(found.length, 0);
});

test('a second per-user copy in another folder is reported, with a silent uninstall', async () => {
  const found = await findOldInstalls('C:\\Somewhere\\Else', { query, exists: () => true });
  const user = found.find((f) => f.scope === 'user');
  assert.ok(user);
  assert.match(user.uninstall, /\/currentuser \/S$/);
});

test('splits an uninstall command', () => {
  assert.deepStrictEqual(splitCommand('"C:\\Program Files\\NE Broadcast Suite\\Uninstall NE Broadcast Suite.exe" /allusers /S'),
    { exe: 'C:\\Program Files\\NE Broadcast Suite\\Uninstall NE Broadcast Suite.exe', args: '/allusers /S' });
  assert.strictEqual(splitCommand(''), null);
});
