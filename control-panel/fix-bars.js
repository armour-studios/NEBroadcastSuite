// Fix bars: "this is off or broken, here is what it breaks, [fix it]". One shared bar, shown at the
// top of the pages a problem affects, plus a top-bar chip that lists every open problem in one place.
// Each check reads live state only; a fix presses the app's own control or sends the same message the
// app's own button sends, so nothing here has its own wiring to keep in sync.
//
// Hard rule: never change OBS settings. Problems that live in OBS Settings get text, not a button.
(function () {
  'use strict';
  const st = () => (typeof currentState === 'object' && currentState) || {};
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const switcherName = (s) => (s.obs && s.obs.app === 'streamlabs') ? 'Streamlabs' : 'OBS';

  // Open one app's settings in Integrations (same path as clicking its card).
  function openApp(key) {
    document.getElementById('tab-integrations')?.click();
    setTimeout(() => document.querySelector('.int-card[data-card="' + key + '"]')?.click(), 30);
  }
  function openRlSettings() {
    if (typeof openSettings === 'function') openSettings('games');
    setTimeout(() => document.querySelector('#integration-games .game-tab-btn[data-game="rl"]')?.click(), 50);
  }

  // id, level ('bad' | 'warn'), pages (tab keys the bar shows on; 'principal' is Home + Control
  // room, 'produccion' Rundown + Cameras; [] = top-bar list only, e.g. the Control room's program bar
  // or an existing panel banner already says it), grace (ms the problem must hold
  // before it shows: connections flap while the app starts), test(state) -> message or '',
  // fixes [{ label, run }].
  // Feeds the game-feed-lost check watches, by the source a producer would restart.
  const FEED_SOURCE = {
    csgo: 'CS2 (game state integration)', valorant: 'The Overwolf relay (Valorant)', league: 'The League client',
    dota2: 'Dota 2 (game state integration)', apex: 'Apex Legends LiveAPI', rainbow6: 'The Overwolf relay (Rainbow Six)',
  };
  const _feedSeen = {};   // games whose feed was live at some point this session
  let _sdWasUp = false;   // the Stream Deck plugin connected at some point this session
  const CHECKS = [
    {
      // An older copy of the app is still installed (the all-users 0.8.1 an update left behind): its
      // old shortcut opens it instead of this version, and it drops settings it does not know.
      id: 'old-copy-installed', level: 'bad', pages: ['principal'], grace: 0,
      test: () => {
        const list = Array.isArray(window._neOldInstalls) ? window._neOldInstalls : [];
        return list.length && typeof window._neOldCopiesText === 'function' ? window._neOldCopiesText(list) : '';
      },
      fixes: [{ label: 'Remove old copy', run: () => { if (typeof window._neRemoveOldCopies === 'function') window._neRemoveOldCopies(); } }],
    },
    {
      // The Stream Deck plugin was connected and dropped (Elgato app closed or crashed): the keys
      // look fine on the desk but do nothing.
      id: 'streamdeck-lost', level: 'warn', pages: ['principal'], grace: 10000,
      test: (s) => {
        const up = !!(s.streamdeck && s.streamdeck.connected);
        if (up) { _sdWasUp = true; return ''; }
        return _sdWasUp ? 'The Stream Deck plugin disconnected, so its keys do nothing. Open the Elgato Stream Deck app; it reconnects by itself.' : '';
      },
      fixes: [{ label: 'Stream Deck settings', ghost: true, run: () => openApp('streamdeck') }],
    },
    {
      // The ACTIVE switcher (OBS / Streamlabs, or vMix when it is the target) is down. It used to
      // look at OBS only, so a vMix drop raised nothing, and it never said why.
      id: 'switcher-down', level: 'bad', pages: [], grace: 8000,
      test: (s) => {
        const vm = s.switcher && s.switcher.target === 'vmix';
        const sw = vm ? (s.vmix || {}) : (s.obs || {});
        if (!sw.enabled || sw.connected) return '';
        const name = vm ? 'vMix' : switcherName(s);
        const err = String(sw.lastError || '');
        // OBS errors arrive already explained (backend/integrations/obs-errors.js): show them as they are.
        const why = /^(Nothing is answering|No reply from|Could not find|OBS refused)/.test(err) ? ' ' + err
          : /auth|password|identif/i.test(err) ? ' The password was refused: check it in Settings.'
          : /ECONNREFUSED|not reachable|refused/i.test(err) ? (vm ? ' Start vMix and turn on its Web API (Settings > Web Controller).' : ' Start ' + name + ' and turn on its WebSocket server (Tools > WebSocket Server Settings).')
          : (err ? ' (' + err + ')' : '');
        return name + ' is not connected, so scene cuts, replays and Add to ' + name + ' do nothing.' + why;
      },
      fixes: [
        { label: 'Reconnect', run: () => {
          if (typeof send !== 'function') return;
          const s = st();
          if (s.switcher && s.switcher.target === 'vmix') send('vmix_test_connection', { toast: true });
          else send('obs_test_connection', { toast: true });
        } },
        { label: 'Settings', ghost: true, run: () => openApp('obs') },   // OBS, Streamlabs and vMix share one Streaming software screen
      ],
    },
    {
      id: 'replay-buffer-disabled', level: 'bad', pages: ['replays'], grace: 0,
      test: (s) => (s.obs && s.obs.connected && s.obs.replayBufferAvailable === false)
        ? 'Replay Buffer is switched off in ' + switcherName(s) + ' (Settings > Output > Replay Buffer), so no clips can be saved. Turn it on there; this app never changes ' + switcherName(s) + ' settings.' : '',
      fixes: [{ label: 'Check again', run: () => { if (typeof send === 'function') send('obs_test_connection'); } }],
    },
    {
      // Only when the Stats API is off (or the game was not found): with it on, no data before a
      // match is normal and the bar was noise producers learned to ignore. Hidden stays hidden for
      // the session (sticky).
      id: 'rl-stats', level: 'warn', pages: ['principal'], grace: 15000, sticky: true,
      test: (s) => {
        if (s.activeGame !== 'rocket-league' || s.rlConnected) return '';
        const api = (s.rlStatsApi && s.rlStatsApi.state) || 'unknown';
        if (api === 'on') return '';
        if (api === 'off') return 'Rocket League\'s Stats API is off, so the HUD, scores and player cams stay empty. Turn it on with one click, then restart the game.';
        if (api === 'missing') return 'Rocket League was not found in Steam or Epic, so its Stats API could not be checked. Set it up by hand in the Rocket League connection settings.';
        return 'Rocket League is not sending match data, so the HUD, scores and player cams stay empty. Start the game, and check its Stats API is on.';
      },
      fixes: [
        { label: 'Turn on Stats API', run: () => { if (typeof send === 'function') send('rl_statsapi_enable'); } },
        { label: 'Settings', ghost: true, run: openRlSettings },
      ],
    },
    {
      // Connected but silent DURING a match (the socket is up, nothing arrives): the HUD is showing
      // frozen values as if live. Menus and the between-games lobby are quiet by design, so only a
      // match in play counts.
      id: 'rl-stale', level: 'bad', pages: [], grace: 5000,
      test: (s) => (s.activeGame === 'rocket-league' && s.rlConnected && s.rlStale && s.view === 'hud' && !s.awaitingKickoff && !s.rlPaused)
        ? 'Rocket League stopped sending match data mid-game, so scores and the clock on air are frozen. Check the game is still running; the feed reconnects by itself.' : '',
      fixes: [],
    },
    {
      // The active game's live feed (CS2 / Dota GSI, the League client, the Overwolf relay for
      // Valorant and Rainbow Six, Apex LiveAPI) was live this session and has gone quiet, so the
      // scorebug on air is frozen. Rocket League has its own rl-stale check above. League and
      // Valorant also go quiet when a game ends, so this is a warning that names the source.
      id: 'game-feed-lost', level: 'warn', pages: [], grace: 5000,
      test: (s) => {
        const id = s.activeGame;
        const hub = window.GamesHub && window.GamesHub.status;
        if (!hub || !FEED_SOURCE[id]) return '';
        const on = hub(id, s).st === 'on';
        if (on) { _feedSeen[id] = true; return ''; }
        if (!_feedSeen[id]) return '';
        return FEED_SOURCE[id] + ' stopped sending live data, so the scores on air are frozen until it comes back. Between games this is normal; if a match is on, check it is still running.';
      },
      fixes: [{ label: 'Game setup', ghost: true, run: () => { if (typeof window._ghOpen === 'function') window._ghOpen(st().activeGame); } }],
    },
    {
      // An integration that keeps failing (start.gg, Challonge, FACEIT, Sheets...). It backs off and
      // retries by itself; this says which one, why, and when it last worked, so stale bracket or
      // schedule data on air is never a surprise.
      id: 'poll-failing', level: 'warn', pages: [], grace: 0,
      test: (s) => {
        const bad = (s.pollFailures || []).filter((p) => p.fails >= 3);
        if (!bad.length) return '';
        const NAMES = { 'startgg-queue': 'start.gg', challonge: 'Challonge', challengermode: 'Challengermode', nxgen: 'NXGEN', faceit: 'FACEIT', sheets: 'Google Sheets', 'my-events': 'My events', 'team-spotlight': 'Team spotlight', 'twitch-prediction': 'Twitch prediction' };
        const p = bad[0];
        const ago = p.lastOkAt ? Math.max(1, Math.round((Date.now() - p.lastOkAt) / 60000)) : 0;
        return (NAMES[p.name] || p.name) + ' is not updating (' + (p.lastError || 'request failed') + ').'
          + (ago ? ' Last update ' + ago + ' min ago.' : ' No update yet this session.')
          + ' It keeps retrying by itself' + (bad.length > 1 ? '; ' + (bad.length - 1) + ' more integration' + (bad.length > 2 ? 's' : '') + ' failing too.' : '.');
      },
      fixes: [],
    },
    {
      id: 'player-cams-off', level: 'warn', pages: [], grace: 0,
      test: (s) => (s.facecamsEnabled === false && Array.isArray(s.facecams) && s.facecams.length && s.activeGame === 'rocket-league')
        ? 'Player cams are switched off, so the HUD shows no cameras (' + s.facecams.length + ' saved).' : '',
      fixes: [{ label: 'Turn on', run: () => document.getElementById('cf-facecams-enabled')?.click() }],
    },
    {
      id: 'twitch-title', level: 'bad', pages: ['principal'], grace: 0,
      test: (s) => {
        const mt = s.matchTitles || {};
        return (mt.twitch && mt.twitch.auto && mt.status && mt.status.twitchError) ? mt.status.twitchError : '';
      },
      fixes: [{ label: 'Reconnect Twitch', run: () => openApp('twitch') }],
    },
    {
      id: 'startgg', level: 'warn', pages: ['events', 'principal'], grace: 0,   // principal = the Modern Event page
      test: (s) => (s.startgg && s.startgg.enabled && s.startgg.lastError) ? 'start.gg: ' + String(s.startgg.lastError).replace(/\s*\(Settings[^)]*\)/, '') : '',
      fixes: [{ label: 'Open start.gg', run: () => openApp('startgg') }],
    },
  ];

  const since = {};          // id -> when the problem was first seen (cleared when it passes)
  // ids hidden with "Not now": until the problem clears, or for the whole session on a sticky check.
  const STICKY_KEY = 'ne_fixbar_hidden';
  const hidden = new Set((() => { try { return JSON.parse(sessionStorage.getItem(STICKY_KEY) || '[]'); } catch (e) { return []; } })());
  const saveSticky = () => { try { sessionStorage.setItem(STICKY_KEY, JSON.stringify(CHECKS.filter((c) => c.sticky && hidden.has(c.id)).map((c) => c.id))); } catch (e) {} };

  function evaluate() {
    const s = st(), now = Date.now(), open = [];
    CHECKS.forEach((c) => {
      let msg = '';
      try { msg = c.test(s) || ''; } catch (_) { msg = ''; }
      if (!msg) { delete since[c.id]; if (!c.sticky) hidden.delete(c.id); return; }
      if (!since[c.id]) since[c.id] = now;
      if (now - since[c.id] < (c.grace || 0)) return;
      open.push({ c, msg });
    });
    return open;
  }

  const barHtml = (o, compact) => `<div class="fixbar fixbar-${o.c.level}" data-fix="${o.c.id}" role="status">
      <span class="fixbar-dot" aria-hidden="true"></span>
      <span class="fixbar-msg">${esc(o.msg)}</span>
      <span class="fixbar-acts">${o.c.fixes.map((f, i) => `<button type="button" class="btn btn-sm ${f.ghost ? 'btn-ghost' : 'fixbar-go'}" data-fix-run="${o.c.id}:${i}">${esc(f.label)}</button>`).join('')}${compact ? '' : `<button type="button" class="fixbar-x" data-fix-hide="${o.c.id}" title="Hide until this changes" aria-label="Hide">&times;</button>`}</span>
    </div>`;

  // One bar stack per page, placed under the page heading.
  function mountFor(page) {
    const root = document.getElementById('tab-' + page + '-content');
    if (!root) return null;
    let m = root.querySelector(':scope > .fixbar-stack') || root.querySelector('.fixbar-stack[data-page="' + page + '"]');
    if (m) return m;
    m = document.createElement('div');
    m.className = 'fixbar-stack'; m.dataset.page = page;
    const head = root.querySelector(':scope > .page-head');
    if (head) head.after(m); else root.prepend(m);
    return m;
  }

  // Top-bar chip: "2 need attention", opens a list of every open problem with its fixes.
  function chip() {
    let c = document.getElementById('topbar-fix-chip');
    if (c) return c;
    const anchor = document.getElementById('btn-tour-help');
    if (!anchor) return null;
    c = document.createElement('button');
    c.type = 'button'; c.id = 'topbar-fix-chip'; c.className = 'topbar-fix-chip'; c.style.display = 'none';
    c.title = 'Things that are off or not connected';
    anchor.before(c);
    const pop = document.createElement('div');
    pop.id = 'fixbar-pop'; pop.className = 'fixbar-pop'; pop.hidden = true;
    document.body.appendChild(pop);
    c.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!pop.hidden) { pop.hidden = true; return; }
      const r = c.getBoundingClientRect();
      pop.style.top = (r.bottom + 6) + 'px';
      pop.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
      pop.hidden = false; renderPop();
    });
    document.addEventListener('click', (e) => { if (!pop.hidden && !pop.contains(e.target) && e.target !== c) pop.hidden = true; });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') pop.hidden = true; });
    return c;
  }
  function renderPop() {
    const pop = document.getElementById('fixbar-pop');
    if (!pop || pop.hidden) return;
    const open = evaluate();
    pop.innerHTML = '<div class="fixbar-pop-head">Needs attention</div>'
      + (open.length ? open.map((o) => barHtml(o, true)).join('') : '<div class="fixbar-pop-ok">Everything is connected.</div>');
  }

  let lastSig = '';
  function render() {
    const open = evaluate();
    const sig = open.map((o) => o.c.id + '|' + o.msg + '|' + (hidden.has(o.c.id) ? 1 : 0)).join('~');
    if (sig === lastSig) return;
    lastSig = sig;
    const pages = new Set(); CHECKS.forEach((c) => c.pages.forEach((p) => pages.add(p)));
    pages.forEach((p) => {
      const here = open.filter((o) => o.c.pages.includes(p) && !hidden.has(o.c.id));
      const m = here.length ? mountFor(p) : document.querySelector('.fixbar-stack[data-page="' + p + '"]');
      if (m) m.innerHTML = here.map((o) => barHtml(o, false)).join('');
    });
    const c = chip();
    if (c) {
      const bad = open.some((o) => o.c.level === 'bad');
      c.style.display = open.length ? '' : 'none';
      c.classList.toggle('is-bad', bad);
      c.innerHTML = '<span class="tfc-dot"></span>' + open.length + (open.length === 1 ? ' needs attention' : ' need attention');
    }
    renderPop();
  }

  document.addEventListener('click', (e) => {
    const run = e.target.closest && e.target.closest('[data-fix-run]');
    if (run) {
      const [id, i] = run.getAttribute('data-fix-run').split(':');
      const c = CHECKS.find((x) => x.id === id);
      const f = c && c.fixes[Number(i)];
      if (f) { try { f.run(); } catch (err) { console.warn('[fix-bars]', err); } }
      const pop = document.getElementById('fixbar-pop'); if (pop && pop.contains(run)) pop.hidden = true;
      return;
    }
    const hide = e.target.closest && e.target.closest('[data-fix-hide]');
    if (hide) { hidden.add(hide.getAttribute('data-fix-hide')); saveSticky(); lastSig = ''; render(); }
  });

  setInterval(render, 1000);
  setTimeout(render, 300);
  window._fixBars = { CHECKS, evaluate, render };
})();
