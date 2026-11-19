'use strict';
// Closing the studio quits it (backend/quit-guard.js, issue #10): an embedded page's beforeunload
// silently cancelled the window close, so the X did nothing and the app had to be ended in Task Manager.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { allowUnload, closeOrDestroy, forceQuitAfter, QUIT_TIMEOUT_MS } = require('../backend/quit-guard');

const quiet = { warn() {} };
function fakeTimers() {
  const pending = [];
  return { pending, setTimer: (fn, ms) => { const t = { fn, ms }; pending.push(t); return t; } };
}

test('a page asking to stay cannot cancel the close, in any window', () => {
  const app = new EventEmitter();
  allowUnload(app);
  [new EventEmitter(), new EventEmitter()].forEach((wc) => {
    app.emit('web-contents-created', {}, wc);
    let allowed = false;
    wc.emit('will-prevent-unload', { preventDefault() { allowed = true; } });
    assert.ok(allowed, 'will-prevent-unload is overridden, so the unload goes ahead');
  });
});

test('a window whose close never finishes is destroyed', () => {
  const t = fakeTimers();
  const win = new EventEmitter();
  let destroyed = false;
  win.isDestroyed = () => destroyed;
  win.destroy = () => { destroyed = true; };
  closeOrDestroy(win, { ms: 4000, setTimer: t.setTimer, log: quiet });
  win.emit('close');
  win.emit('close');                       // a second click on X does not stack timers
  assert.strictEqual(t.pending.length, 1);
  assert.strictEqual(t.pending[0].ms, 4000);
  t.pending[0].fn();
  assert.ok(destroyed, 'hung close is ended by destroying the window');
});

test('a window that closed normally is left alone', () => {
  const t = fakeTimers();
  const win = new EventEmitter();
  let destroyCalls = 0;
  win.isDestroyed = () => true;
  win.destroy = () => { destroyCalls++; };
  closeOrDestroy(win, { setTimer: t.setTimer, log: quiet });
  win.emit('close');
  t.pending[0].fn();
  assert.strictEqual(destroyCalls, 0);
});

test('a quit that hangs is forced, once, after the server has had time to save', () => {
  const t = fakeTimers();
  const app = new EventEmitter();
  let exitCode = null;
  app.exit = (c) => { exitCode = c; };
  forceQuitAfter(app, { setTimer: t.setTimer, log: quiet });
  app.emit('before-quit');
  app.emit('before-quit');                 // will-quit re-runs app.quit() after the server stops
  assert.strictEqual(t.pending.length, 1);
  assert.ok(t.pending[0].ms > 5000, 'longer than the server host\'s 5s save-and-exit');
  assert.strictEqual(exitCode, null, 'nothing forced before the timer');
  t.pending[0].fn();
  assert.strictEqual(exitCode, 0);
  assert.ok(QUIT_TIMEOUT_MS > 5000);
});

test('main.js installs all three guards', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(/require\('\.\/backend\/quit-guard'\)/.test(main));
  assert.ok(/quitGuard\.allowUnload\(app\)/.test(main));
  assert.ok(/quitGuard\.forceQuitAfter\(app\)/.test(main));
  assert.ok(/quitGuard\.closeOrDestroy\(controlPanel\)/.test(main));
});
