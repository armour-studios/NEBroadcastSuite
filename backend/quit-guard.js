'use strict';
// Closing the studio must always quit it (issue #10: "The X does not close the application; I had to
// close it with Task Manager").
//
// The panel embeds pages it does not own: VDO.Ninja director consoles, camera previews. A page or
// iframe whose beforeunload handler asks to stay makes Electron cancel the window close silently.
// Electron shows no "Leave site?" prompt, so the X just did nothing. The app never asks to confirm
// a close, so any such request is allowed.
//
// Two backstops cover a close or quit that still hangs (a wedged renderer never answers its unload,
// a window that will not close keeps app.quit() from ever reaching will-quit): the panel is destroyed
// if its close has not finished in a few seconds, and a quit that has not finished is forced. The
// force timer is longer than the server's own 5s save-and-exit (backend/server-host.js shutdown), so
// a normal quit always saves first.
const CLOSE_TIMEOUT_MS = 4000;
const QUIT_TIMEOUT_MS = 12000;

// Every webContents the app creates (panel, pop-outs, Live dock, auth and overlay windows).
function allowUnload(app) {
  app.on('web-contents-created', (_e, wc) => {
    wc.on('will-prevent-unload', (e) => e.preventDefault());
  });
}

// A close that has not completed in `ms` (renderer hung in its unload) destroys the window, which
// skips the unload and still fires 'closed'.
function closeOrDestroy(win, { ms = CLOSE_TIMEOUT_MS, setTimer = setTimeout, log = console } = {}) {
  let timer = null;
  win.on('close', () => {
    if (timer) return;
    timer = setTimer(() => {
      if (win.isDestroyed()) return;
      log.warn('[quit-guard] window did not close in ' + ms + 'ms, destroying it');
      try { win.destroy(); } catch (_) { }
    }, ms);
  });
}

// Once a quit starts, the process ends within `ms` whatever is still open.
function forceQuitAfter(app, { ms = QUIT_TIMEOUT_MS, setTimer = setTimeout, log = console } = {}) {
  let timer = null;
  app.on('before-quit', () => {
    if (timer) return;
    timer = setTimer(() => {
      log.warn('[quit-guard] quit did not finish in ' + ms + 'ms, exiting');
      app.exit(0);
    }, ms);
  });
}

module.exports = { allowUnload, closeOrDestroy, forceQuitAfter, CLOSE_TIMEOUT_MS, QUIT_TIMEOUT_MS };
