/* bridge-rider.js — the SceneBase bridge ride (scene-base.js viaBridge) for overlay pages that keep
   their own socket code (series.html, stream-credits.html). Inside a wrapper source that shares one
   bridge socket (gfx.html / triggers.html, see bridge-host.js) they used to open a socket each.

   NeBridgeRide({ onOpen(send), onMessage(raw), fallback() })
     Inside a wrapper: subscribes to window.parent.__neBridge (waits up to 3s for the wrapper's script),
     registers the page on every (re)connect, then calls onOpen(send). Frames arrive as raw strings,
     already image-restored by the wrapper's sticky-logos.js.
     Not inside a wrapper, or no bridge within 3s: calls fallback() (the page's own socket).
   window.__neBridgeRide is 'pending' while waiting and 'on' while riding, so a page's own reconnect
   watchdog can stand down: the wrapper reconnects for everyone. */
(function () {
  'use strict';
  if (window.NeBridgeRide) return;
  function wrapperParent() {
    try {
      if (window.parent === window) return null;
      var pd = window.parent.document;
      return pd && pd.documentElement && pd.documentElement.getAttribute('data-ne-bridge') === '1' ? window.parent : null;
    } catch (e) { return null; }   // cross-origin parent: not ours
  }
  window.NeBridgeRide = function (opts) {
    var parent = wrapperParent();
    if (!parent) { opts.fallback(); return; }
    window.__neBridgeRide = 'pending';
    var waited = 0;
    (function tryBridge() {
      var b = null;
      try { b = parent.__neBridge; } catch (e) {}
      if (b && typeof b.subscribe === 'function') {
        window.__neBridgeRide = 'on';
        var send = function (o) { return b.send(o); };
        // Errors are caught here: the wrapper drops a subscriber that throws (it reads as a dead page).
        var unsub = b.subscribe(function (kind, data) {
          if (kind === 'open') {
            send({ type: 'register', role: 'overlay', page: location.pathname });
            try { if (opts.onOpen) opts.onOpen(send); } catch (e) { if (window.console) console.error('[bridge] open error', e); }
          } else if (kind === 'message') {
            try { opts.onMessage(data); } catch (e) { if (window.console) console.error('[bridge] frame error', e); }
            // scene-bg.js only watches sockets the page opens itself, so feed it here (as SceneBase does).
            if (window.SceneBg && typeof data === 'string' && data.indexOf('sceneBg') >= 0) {
              try { var m = JSON.parse(data); if (m && m.type === 'full_state') window.SceneBg.fromState(m.data); } catch (e) {}
            }
          }
        });
        // Unsubscribe when this page goes away, or its handler keeps parsing frames into a dead page.
        if (typeof unsub === 'function') window.addEventListener('pagehide', unsub);
        return;
      }
      if ((waited += 100) > 3000) { window.__neBridgeRide = ''; opts.fallback(); return; }
      setTimeout(tryBridge, 100);
    })();
  };
})();
