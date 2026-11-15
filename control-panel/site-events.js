/* ─── site-events.js — the Event page: find, load and fine-tune an event from any provider ──────
   One place for every source of event data:
     • Find an event (left): ONE search over your events on every connected provider: Nameless
       website events (state.cloudCompetitions), and your start.gg tournaments, Challonge
       tournaments, FACEIT competitions, NXGEN events and Challengermode tournaments (fetched from
       the app's own /api routes while that provider is connected). Provider chips narrow it; the
       Live / 7 days / Upcoming filters and date groups work across all of them. Typing 3+ letters
       also searches all of start.gg and FACEIT. Pasting any link (start.gg, Challonge, FACEIT,
       NXGEN, Challengermode, a Google Sheet, a JSON feed) offers one Load row. Providers that are
       not connected yet show as Connect buttons.
     • This event (right): one card for whatever is loaded, with Refresh, Open and one Unload that
       really clears everything (event_unload). Under it the name on air, the finesse controls for
       that provider (start.gg: switch to another event of the tournament, stream / station;
       Nameless: auto-follow, scores to the website, this desk's stream) and its matches: the
       provider's own queue block (moved here, never rebuilt) or the website event's matches.
   The page's original pieces (#input-event, the platform tabs and loaders, the queue blocks) are
   MOVED, so every handler keeps working; the old per-platform loaders stay reachable from
   "Platform loaders (advanced)" at the foot of the list. Works in both interface styles.
   Server: loadSiteEvent / putSiteMatchOnAir / siteEventFollow / siteReportCapture, the provider
   loaders (load_startgg_url, load_challonge_tournament, load_faceit_event, load_nxgen_event,
   load_challengermode_tournament, competition_link {asEvent}) and event_unload. */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function tx(type, data) { if (typeof send === 'function') send(type, data || {}); }
  function openUrl(u) {
    if (!u) return;
    if (window.electronAPI && typeof window.electronAPI.openExternal === 'function') window.electronAPI.openExternal(u);
    else window.open(u, '_blank', 'noopener');
  }
  function cur() { return (typeof currentState !== 'undefined' && currentState) || {}; }

  // ── providers ──────────────────────────────────────────────────────────────────────────────
  // has(): connected (a key / token saved, or signed in). card: its card under Apps.
  var PROV = {
    nameless:       { label: 'Nameless', has: function (s) { return !!(s.cloudEventsMeta && s.cloudEventsMeta.signedIn); } },
    startgg:        { label: 'start.gg', card: 'startgg', has: function (s) { return !!(s.startgg && s.startgg.hasToken); } },
    challonge:      { label: 'Challonge', card: 'challonge', has: function (s) { return !!(s.challonge && s.challonge.hasKey); } },
    faceit:         { label: 'FACEIT', card: 'faceit', has: function (s) { return !!(s.faceit && s.faceit.hasKey); } },
    nxgen:          { label: 'NXGEN', card: 'nxgen', has: function (s) { return !!(s.nxgen && s.nxgen.hasKey); } },
    challengermode: { label: 'Challengermode', card: 'challengermode', has: function (s) { return !!(s.challengermode && s.challengermode.hasKey); } },
  };
  var PROV_ORDER = ['nameless', 'startgg', 'challonge', 'faceit', 'nxgen', 'challengermode'];
  var PLAT_LABEL = { nameless: 'Nameless website', startgg: 'start.gg', challonge: 'Challonge', challengermode: 'Challengermode', nxgen: 'NXGEN', faceit: 'FACEIT', sheet: 'Google Sheet', feed: 'JSON feed', league: 'Sheet / feed' };
  function connectProv(key) {
    if (key === 'nameless') { var si = $('btn-discord-login'); if (si) si.click(); else if (typeof window.openSettings === 'function') window.openSettings('profile'); return; }
    var card = PROV[key] && PROV[key].card;
    if (card && typeof openAppCard === 'function') openAppCard(card);
  }

  var host = null, pending = '', pendingAt = 0, note = { text: '', bad: false }, lastSig = '';
  var OTHER_KEY = 'ne_sev_other_open';
  function otherOpen() { try { return localStorage.getItem(OTHER_KEY) === '1'; } catch (e) { return false; } }
  function setOtherOpen(v) { try { localStorage.setItem(OTHER_KEY, v ? '1' : '0'); } catch (e) {} }
  // The provider's own match / queue blocks, shown in "This event" for the provider that is loaded.
  var QUEUE_BLOCKS = { startgg: 'ev-queue-block', challonge: 'ev-challonge-queue-block', challengermode: 'ev-cm-queue-block', nxgen: 'ev-nxgen-queue-block', faceit: 'ev-faceit-queue-block' };

  function ensureHost() {
    if (host && document.body.contains(host)) return host;
    var sec = document.querySelector('[data-dash-id="event"]');
    var hdr = sec && sec.querySelector('.ev-hdr');
    if (!sec || !hdr) return null;
    host = document.createElement('div');
    host.className = 'sev sev-shell';
    host.id = 'sev-hub';
    // Fixed skeleton: only the boxes re-render, so the search box keeps focus while you type.
    host.innerHTML = '<aside class="sev-side">'
      + '<div class="sev-headbox"></div>'
      + '<div class="sev-browser">'
      +   '<div class="sev-tools">'
      +     '<div class="sev-search"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="8.5" cy="8.5" r="5.5"/><line x1="13" y1="13" x2="17" y2="17"/></svg>'
      +       '<input type="search" class="sev-q" placeholder="Search your events, or paste any event link" aria-label="Search events or paste a link"></div>'
      +     '<div class="sev-seg" role="tablist" aria-label="When"></div>'
      +     '<select class="sev-sel sev-src" aria-label="Provider"></select>'
      +     '<select class="sev-sel sev-game" aria-label="Game"></select>'
      +     '<select class="sev-sel sev-kind" aria-label="Type"><option value="">All types</option><option value="league">Leagues</option><option value="tournament">Tournaments</option></select>'
      +   '</div>'
      +   '<div class="sev-listbox"></div>'
      +   '<div class="sev-connect"></div>'
      + '</div>'
      + '<button type="button" class="sev-otherbtn" data-sev="other"></button>'
      + '</aside>'
      + '<div class="sev-main">'
      +   '<div class="sev-loadedbox"></div>'
      +   '<div class="sev-mainhead"></div>'
      +   '<div class="sev-finesse"><div class="sev-fin-x"></div></div>'
      +   '<div class="sev-matchbox"><div class="sev-nlmatches"></div></div>'
      +   '<div class="sev-legacy"></div>'
      + '</div>';
    hdr.parentNode.insertBefore(host, hdr.nextSibling);
    var main = host.querySelector('.sev-main'), legacy = host.querySelector('.sev-legacy');
    // The name on air sits under the event card.
    var nameRow = sec.querySelector('#input-event'); nameRow = nameRow && nameRow.closest('.field-row');
    if (nameRow) { nameRow.classList.add('sev-namerow'); host.querySelector('.sev-mainhead').appendChild(nameRow); }
    // start.gg's "which event of this tournament" picker belongs with the finesse controls.
    var picker = $('dash-sgg-event-picker');
    if (picker) host.querySelector('.sev-finesse').appendChild(picker);
    // Each provider's queue / matches block: shown under the loaded event (render() picks which).
    var mb = host.querySelector('.sev-matchbox');
    Object.keys(QUEUE_BLOCKS).forEach(function (k) { var b = $(QUEUE_BLOCKS[k]); if (b) mb.appendChild(b); });
    var adopt = function () {
      Array.prototype.slice.call(sec.children).forEach(function (el) {
        if (el === hdr || el === host) return;
        // The Classic dashboard's layout handle (drag, width, hide) belongs on the section itself.
        if (el.classList && (el.classList.contains('dash-handle') || el.hasAttribute('data-sev-keep'))) return;
        if (el.classList && el.classList.contains('mx-evhero')) legacy.insertBefore(el, legacy.firstChild);
        else legacy.appendChild(el);
      });
    };
    adopt();
    // Other scripts add to the section later (ui-style.js: the event card and step headings).
    if (typeof MutationObserver === 'function') new MutationObserver(adopt).observe(sec, { childList: true });
    var fit = function () { host.classList.toggle('is-narrow', host.clientWidth > 0 && host.clientWidth < 760); };
    if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(host);
    window.addEventListener('resize', fit);
    setTimeout(fit, 0);
    host.addEventListener('click', onClick);
    host.addEventListener('change', onChange);
    var q = host.querySelector('.sev-q');
    q.value = view.q;
    q.addEventListener('input', function () { view.q = q.value; scheduleRemoteSearch(); renderList(cur()); });
    // Pasting a platform link loads it at once (the row shows Loading). Pasted text around a link,
    // or a link for a provider not connected yet, stays in the box with its row to act on.
    q.addEventListener('paste', function (e) {
      var txt = (e.clipboardData && e.clipboardData.getData('text')) || '';
      var link = classify(txt);
      if (!link) return;
      e.preventDefault();
      q.value = link.url || txt.trim();
      view.q = q.value;
      renderList(cur());
      if (!link.bad && link.src !== 'feed' && !needsConnect(link.src)) loadLink(link);
    });
    q.addEventListener('keydown', function (e) {
      // Enter: a pasted link loads; one match loads; Esc clears.
      if (e.key === 'Escape') { q.value = ''; view.q = ''; renderList(cur()); }
      if (e.key === 'Enter') {
        var link = classify(view.q);
        if (link) { loadLink(link); return; }
        if (lastShown.length === 1 && !isLoaded(cur(), lastShown[0])) loadRow(lastShown[0]);
      }
    });
    return host;
  }

  // ── list view state (filters persist per producer) ────────────────────────────────────────
  var VIEW_KEY = 'ne_sev_view_v1';
  var view = (function () {
    var d = { q: '', f: 'all', game: '', kind: '', src: '', showDone: false };
    try { var v = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null'); if (v) { d.f = v.f || 'all'; d.game = v.game || ''; d.kind = v.kind || ''; d.src = v.src || ''; } } catch (e) {}
    return d;
  })();
  function saveView() { try { localStorage.setItem(VIEW_KEY, JSON.stringify({ f: view.f, game: view.game, kind: view.kind, src: view.src })); } catch (e) {} }
  var lastShown = [];

  // ── formatting ───────────────────────────────────────────────────────────────────────────
  function gameName(s, g) { var x = (s.games || {})[g]; return (x && x.name) || ''; }
  function gameLogo(s, g) { var x = (s.games || {})[g]; return x && x.logo ? '../assets/' + x.logo : ''; }
  function when(ms) {
    if (!ms) return '';
    var d = new Date(ms), now = Date.now(), diff = ms - now;
    var day = 86400000;
    var t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (diff > -day && d.toDateString() === new Date().toDateString()) return 'today ' + t;
    if (diff > 0 && diff < 2 * day && d.toDateString() === new Date(now + day).toDateString()) return 'tomorrow ' + t;
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + t;
  }
  function matchWhen(m) {
    if (!m.date) return '';
    var iso = m.date + 'T' + (m.time || '00:00');
    var ms = Date.parse(iso);
    return isNaN(ms) ? m.date : (m.time ? when(ms) : new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' }));
  }
  var STATUS = { draft: 'Draft', registration: 'Registration open', active: 'In progress', completed: 'Finished' };

  // ── data: the website event ──────────────────────────────────────────────────────────────
  function loadedLeague(s) {
    var se = s.siteEvent || {};
    if (!se.leagueId) return null;
    return (s.leagues || []).find(function (l) { return l && l.id === se.leagueId; }) || null;
  }
  function teamOf(lg, id) { return (lg.teams || []).find(function (t) { return t.id === id; }) || null; }
  function tName(t) { return (t && (t.teamName || t.name)) || 'TBD'; }
  function mStatus(m) {
    if (m.status === 'live' || m.status === 'cancelled' || m.status === 'postponed') return m.status;
    return m.result && m.result.scoreA != null && m.result.scoreB != null ? 'completed' : 'scheduled';
  }

  // ── data: the other providers' lists ─────────────────────────────────────────────────────
  // Each connected provider's own list (your tournaments / competitions / events), fetched from the
  // app's /api routes at most every 10 minutes (Refresh forces it). Rows are one shape for all.
  var BASE = window.SCENE_BASE_URL || 'http://127.0.0.1:3000';
  var lists = {};   // key -> { at, rows, loading, error, hint }
  function post(path, body) {
    return fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok && d.ok !== false, d: d || {} }; }); });
  }
  function isDoneState(st) { return /complet|ended|finish|closed|archiv|cancel/i.test(String(st || '')); }
  function isLiveState(st) { return /underway|in.?progress|ongoing|live|started|running/i.test(String(st || '')); }
  var MAP = {
    startgg: function (t) {
      var now = Date.now(), start = t.startAt ? t.startAt * 1000 : null, end = t.endAt ? t.endAt * 1000 : null;
      return { id: 'startgg:' + t.slug, source: 'startgg', key: t.slug, kind: 'tournament', name: t.name || t.tournamentName || '',
        season: (t.eventCount || 0) + ' event' + (t.eventCount === 1 ? '' : 's'), gameText: (t.games || []).join(', '),
        host: [t.city, t.countryCode].filter(Boolean).join(', '), live: !!(start && start <= now && (!end || end >= now)),
        status: end && end < now ? 'completed' : 'active', nextMatchAt: start && start > now ? start : null, startsAt: start, updatedAt: start || 0,
        teams: t.numAttendees || 0, teamsWord: 'entrants', logo: t.image || '', url: 'https://www.start.gg/' + String(t.slug || '').replace(/^\/+/, '') };
    },
    challonge: function (t) {
      var start = t.startedAt ? Date.parse(t.startedAt) : null;
      return { id: 'challonge:' + t.slug, source: 'challonge', key: t.slug, kind: 'tournament', name: t.name || t.slug,
        season: String(t.type || '').replace(/\b\w/g, function (c) { return c.toUpperCase(); }), gameText: t.gameName || '', host: t.subdomain || '',
        live: t.state === 'underway', status: isDoneState(t.state) ? 'completed' : 'active', startsAt: start, updatedAt: start || 0,
        teams: t.participantsCount || 0, teamsWord: 'entrants', logo: t.logo || '', url: t.url || '' };
    },
    faceit: function (c) {
      return { id: 'faceit:' + c.id, source: 'faceit', key: c.id, ftype: c.type || 'championship', kind: c.type === 'hub' ? 'league' : 'tournament',
        name: c.name || 'FACEIT competition', season: c.type === 'hub' ? 'Hub' : 'Championship', gameText: c.game || '', host: [c.organizer, c.region].filter(Boolean).join(' · '),
        live: isLiveState(c.status), status: isDoneState(c.status) ? 'completed' : 'active', teams: c.slots || 0, teamsWord: 'slots', logo: c.avatar || '', url: c.url || '' };
    },
    nxgen: function (e) {
      var start = e.eventDate ? Date.parse(e.eventDate) : null, now = Date.now();
      return { id: 'nxgen:' + e.slug, source: 'nxgen', key: e.slug, kind: 'tournament', name: e.name || e.slug, season: e.activity || '',
        live: isLiveState(e.status), status: isDoneState(e.status) ? 'completed' : 'active', nextMatchAt: start && start > now ? start : null,
        startsAt: start, updatedAt: start || 0, teams: e.participantCount || 0, teamsWord: 'teams', logo: e.coverImage || '', url: '' };
    },
    challengermode: function (t) {
      return { id: 'challengermode:' + t.id, source: 'challengermode', key: t.id, kind: 'tournament', name: t.name || 'Challengermode tournament',
        game: t.gameId || '', gameText: t.gameName || '', live: isLiveState(t.state), status: isDoneState(t.state) ? 'completed' : 'active',
        teams: t.entrants || 0, teamsWord: 'teams', url: t.url || '' };
    },
  };
  function fetchList(key, force) {
    var s = cur(), L = lists[key] || (lists[key] = { at: 0, rows: [], loading: false, error: '', hint: '' });
    if (!PROV[key].has(s) || L.loading) return;
    if (!force && L.at && Date.now() - L.at < 10 * 60 * 1000) return;
    var req = null;
    if (key === 'startgg') req = post('/api/startgg/my-tournaments', {}).then(function (x) { return { ok: x.ok, rows: x.d.tournaments || [], error: x.d.error }; });
    else if (key === 'challonge') req = post('/api/challonge/my-tournaments', {}).then(function (x) { return { ok: x.ok, rows: x.d.tournaments || [], error: x.d.error }; });
    else if (key === 'faceit') req = post('/api/faceit/my-competitions', {}).then(function (x) {
      return { ok: x.ok, rows: x.d.competitions || [], error: x.d.error, hint: x.d.needsOrganizer ? 'Add your FACEIT organiser name in the FACEIT card to list your competitions here. Searching still works.' : '' };
    });
    else if (key === 'nxgen') req = post('/api/nxgen/events', { limit: 30, includePast: true }).then(function (x) { return { ok: x.ok, rows: x.d.events || [], error: x.d.error }; });
    else if (key === 'challengermode') {
      var space = (s.challengermode && s.challengermode.spaceId) || '';
      if (!space) { L.hint = 'Add your Challengermode Space id in its card to list your tournaments here, or paste a tournament link.'; L.at = Date.now(); return; }
      req = post('/api/challengermode/tournaments', { spaceId: space }).then(function (x) { return { ok: x.ok, rows: x.d.tournaments || [], error: x.d.error }; });
    }
    if (!req) return;
    L.loading = true;
    req.then(function (r) {
      L.rows = r.ok ? r.rows.map(MAP[key]).filter(function (c) { return c && c.key; }) : [];
      L.error = r.ok ? '' : (r.error || PROV[key].label + ' did not answer');
      L.hint = r.hint || '';
    }).catch(function (e) { L.error = (e && e.message) || PROV[key].label + ' did not answer'; })
      .then(function () { L.loading = false; L.at = Date.now(); if (host) host._listSig = ''; lastSig = ''; render(cur()); });
  }
  // Typing 3+ letters also searches ALL of start.gg and FACEIT (debounced), beside your own lists.
  var remote = { q: '', startgg: [], faceit: [], loading: false, timer: 0 };
  function scheduleRemoteSearch() {
    clearTimeout(remote.timer);
    var q = String(view.q || '').trim(), s = cur();
    if (q.length < 3 || classify(q)) { remote.q = ''; remote.startgg = []; remote.faceit = []; return; }
    remote.timer = setTimeout(function () {
      remote.q = q; remote.loading = true;
      var jobs = [];
      if (PROV.startgg.has(s)) jobs.push(post('/api/startgg/search-tournaments', { query: q, filter: 'all' }).then(function (x) { remote.startgg = x.ok ? (x.d.tournaments || []).map(MAP.startgg) : []; }).catch(function () {}));
      if (PROV.faceit.has(s)) jobs.push(post('/api/faceit/search', { name: q, limit: 15 }).then(function (x) { remote.faceit = x.ok ? (x.d.competitions || []).map(MAP.faceit) : []; }).catch(function () {}));
      Promise.all(jobs).then(function () { remote.loading = false; if (view.q.trim() === q && host) { host._listSig = ''; renderList(cur()); } });
      if (!jobs.length) remote.loading = false;
      renderList(cur());
    }, 450);
  }
  // Website events and every connected provider's list, as one list.
  function allEvents(s) {
    var site = (Array.isArray(s.cloudCompetitions) ? s.cloudCompetitions : []).map(function (c) { return Object.assign({ source: 'nameless', key: c.id }, c); });
    var out = site;
    PROV_ORDER.forEach(function (k) { if (k !== 'nameless' && PROV[k].has(s) && lists[k]) out = out.concat(lists[k].rows); });
    return out;
  }

  // ── pasted links ──────────────────────────────────────────────────────────────────────────
  // Which provider a pasted link (or a bare Challengermode id) belongs to, and what its loader takes.
  var CM_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  // Pages a link can end on that are not the event itself (challonge.com/x/standings, .../bracket).
  var SUBPAGES = /^(standings|bracket|brackets|module|participants|matches|schedule|overview|details|stations|log|settings|edit|register|registration|teams|results|stats|rules|info|leaderboard|live)$/i;
  // Platforms people paste that this app cannot load: say so instead of trying them as a JSON feed.
  var UNSUPPORTED = [[/(^|\.)battlefy\.com$/, 'Battlefy'], [/(^|\.)toornament\.com$/, 'Toornament'], [/(^|\.)liquipedia\.net$/, 'Liquipedia'],
    [/(^|\.)twitch\.tv$/, 'Twitch'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)discord\.(gg|com)$/, 'Discord'], [/(^|\.)matcherino\.com$/, 'Matcherino'], [/(^|\.)gamebattles\.majorleaguegaming\.com$/, 'GameBattles']];
  // The first link-looking thing in what was pasted: a URL with or without https://, also when it
  // arrives wrapped in text ("Bracket: https://..."), quotes, <angle brackets>, or with a trailing
  // full stop / bracket. Invisible characters some chat apps add are dropped.
  function findUrl(t) {
    t = String(t || '').replace(/[​-‍﻿ ]/g, ' ').trim();
    var m = t.match(/https?:\/\/[^\s<>"'`]+/i) || t.match(/(?:^|[\s(<"'])((?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"'`]*)/i);
    if (!m) return '';
    var u = (m[1] || m[0]).replace(/^[\s(<"']+/, '').replace(/[)>\].,;:!?'"]+$/, '');
    return /^https?:\/\//i.test(u) ? u : 'https://' + u;
  }
  function classify(raw) {
    var t = String(raw || '').trim();
    if (!t) return null;
    // A bare id is a FACEIT championship or a Challengermode tournament (both are UUIDs). The
    // provider picked in the dropdown decides; with none picked, the one that is connected does,
    // and Challengermode stays the default. A FACEIT id with FACEIT picked used to go to Challengermode.
    if (/^[0-9a-f-]{36}$/i.test(t) && CM_ID.test(t)) {
      var s0 = cur();
      var fc = view.src === 'faceit' || (view.src !== 'challengermode' && PROV.faceit.has(s0) && !PROV.challengermode.has(s0));
      return fc ? { src: 'faceit', url: t.toLowerCase() } : { src: 'challengermode', id: t.toLowerCase(), url: t };
    }
    var found = findUrl(t);
    if (!found) return null;
    // Typed words that merely contain a dot ("team.liquid") are a search, not a link: a link needs a path.
    var u; try { u = new URL(found); } catch (e) { return null; }
    var h = u.hostname.toLowerCase().replace(/^www\./, '');
    var parts = u.pathname.split('/').filter(Boolean).map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } });
    if (parts.length > 1 && /^[a-z]{2}(-[a-z]{2}|_[a-z]{2})?$/i.test(parts[0])) parts.shift();   // /en/, /fr/, /pt_BR/
    var url = u.toString();
    var bad = function (src, why) { return { src: src, url: url, bad: why }; };
    if (h === 'docs.google.com') return /\/spreadsheets\/d\//.test(u.pathname) ? { src: 'sheet', url: url } : bad('sheet', 'That Google link is not a spreadsheet. Paste the sheet\'s own link (docs.google.com/spreadsheets/d/...).');
    if (h === 'start.gg' || h === 'smash.gg' || h.endsWith('.start.gg')) {
      // a league link loads nothing here (the loader reads tournaments): say so instead of a
      // "Tournament not found (tried: tournament/league)"
      if (/^league$/i.test(parts[0] || '')) return bad('startgg', 'That is a start.gg league link. Open the event for this show on start.gg and paste that link (start.gg/tournament/...).');
      return /^tournament$/i.test(parts[0] || '') && parts[1] ? { src: 'startgg', url: url.replace(/smash\.gg/i, 'start.gg') }
        : bad('startgg', 'That start.gg link is not a tournament or league. Open the event on start.gg and copy the link from the address bar (start.gg/tournament/...).');
    }
    if (h === 'challonge.com' || h.endsWith('.challonge.com')) {
      var sub = h.endsWith('.challonge.com') ? h.slice(0, -'.challonge.com'.length) : '';
      var cslug = (parts.filter(function (x) { return !SUBPAGES.test(x); })[0] || '').replace(/\.(json|svg)$/i, '');
      if (!cslug || /^(tournaments|users|communities|search|organizations)$/i.test(cslug)) return bad('challonge', 'That Challonge link is not a tournament. Open the bracket on Challonge and copy its link.');
      // The server reads the same link (backend/platforms/challonge-id.js); this is for display.
      return { src: 'challonge', slug: sub && sub !== 'api' ? sub + '-' + cslug : cslug, url: url };
    }
    if (h === 'faceit.com' || h.endsWith('.faceit.com')) {
      return CM_ID.test(u.pathname) ? { src: 'faceit', url: url }
        : bad('faceit', 'That FACEIT link has no championship, hub or organizer id. Open the championship (or hub, or organizer) page on FACEIT and copy its link.');
    }
    if (h === 'nxgen.pro' || h.endsWith('.nxgen.pro')) {
      var ni = parts.findIndex(function (x) { return /^(events?|tournaments?)$/i.test(x); });
      var nslug = ni >= 0 ? parts[ni + 1] : parts.filter(function (x) { return !SUBPAGES.test(x); }).slice(-1)[0];
      return nslug ? { src: 'nxgen', slug: nslug, url: url } : bad('nxgen', 'That NXGEN link is not an event. Open the event on NXGEN and copy its link.');
    }
    if (h === 'challengermode.com' || h.endsWith('.challengermode.com')) {
      var cm = CM_ID.exec(u.pathname);
      return cm ? { src: 'challengermode', id: cm[0].toLowerCase(), url: url } : bad('challengermode', 'That Challengermode link has no tournament id. Open the tournament page and copy its link.');
    }
    for (var i = 0; i < UNSUPPORTED.length; i++) {
      if (UNSUPPORTED[i][0].test(h)) return { src: 'unsupported', url: url, bad: UNSUPPORTED[i][1] + ' links cannot be loaded here. Supported: start.gg, Challonge, FACEIT, NXGEN, Challengermode, a Google Sheet or a JSON feed.' };
    }
    if (!parts.length && !u.search) return null;   // a bare site name: keep it as a search
    return { src: 'feed', url: url };
  }
  function needsConnect(src) { return !!(PROV[src] && !PROV[src].has(cur())); }

  // ── loading ───────────────────────────────────────────────────────────────────────────────
  function startLoad(id, label) {
    pending = id; pendingAt = Date.now();
    note = { text: 'Loading from ' + label + ': teams first, then matches and the bracket...', bad: false };
    lastSig = ''; if (host) host._listSig = '';
    render(cur());
    // A provider that never answers must not leave the row on "Loading..." forever.
    setTimeout(function () {
      if (pending === id && Date.now() - pendingAt >= 44000) { pending = ''; note = { text: label + ' is taking a long time. It may still finish; if nothing appears, try Load again.', bad: true }; lastSig = ''; if (host) host._listSig = ''; render(cur()); }
    }, 45000);
  }
  function loadRow(c) {
    if (!c) return;
    if (c.source === 'nameless') return loadSite(c.key || c.id);
    if (needsConnect(c.source)) { connectProv(c.source); note = { text: 'Connect ' + PROV[c.source].label + ' first, then press Load again.', bad: true }; lastSig = ''; render(cur()); return; }
    if (pending === c.id && Date.now() - pendingAt < 45000) return;   // already loading (see loadLink)
    startLoad(c.id, PROV[c.source].label);
    if (c.source === 'startgg') tx('load_startgg_url', { url: 'https://www.start.gg/' + String(c.key || '').replace(/^\/+/, '') });
    else if (c.source === 'challonge') tx('load_challonge_tournament', { slug: c.key });
    else if (c.source === 'faceit') tx('load_faceit_event', { id: c.key, competitionType: c.ftype || 'championship' });
    else if (c.source === 'nxgen') tx('load_nxgen_event', { slug: c.key });
    else if (c.source === 'challengermode') tx('load_challengermode_tournament', { id: c.key });
  }
  function loadLink(link) {
    if (!link) return;
    if (link.bad) { note = { text: link.bad, bad: true }; lastSig = ''; render(cur()); return; }
    if (needsConnect(link.src)) { connectProv(link.src); note = { text: 'Connect ' + PROV[link.src].label + ' first; the link stays in the box.', bad: true }; lastSig = ''; render(cur()); return; }
    var id = 'link:' + (link.url || link.id);
    // Pasting loads at once; Enter or Load right after used to send the same link again (two full
    // imports side by side, GitHub #1). The one already running answers for both.
    if (pending === id && Date.now() - pendingAt < 45000) return;
    startLoad(id, PLAT_LABEL[link.src] || link.src);
    if (link.src === 'startgg') tx('load_startgg_url', { url: link.url });
    else if (link.src === 'challonge') tx('load_challonge_tournament', { slug: link.url });
    else if (link.src === 'faceit') tx('load_faceit_event', { id: link.url });
    else if (link.src === 'nxgen') tx('load_nxgen_event', { slug: link.slug });
    else if (link.src === 'challengermode') tx('load_challengermode_tournament', { id: link.id });
    else tx('competition_link', { type: link.src === 'sheet' ? 'sheet' : 'feed', url: link.url, goLive: true, asEvent: true });
  }
  function loadSite(id) {
    pending = 'nameless:' + (id || ''); pendingAt = Date.now();
    note = { text: '', bad: false };
    tx('site_event_load', { id: id || '' });
    if (host) host._listSig = '';
    lastSig = '';
    render(cur());
  }
  function isLoaded(s, c) {
    var ae = s.activeEvent || {};
    if (c.source === 'nameless') return c.key === (s.siteEvent || {}).id || c.id === (s.siteEvent || {}).id;
    if (ae.platform !== c.source || !c.key) return false;
    var slug = String(ae.slug || ''), key = String(c.key).replace(/^tournament\//, '');
    return slug === String(c.key) || slug.indexOf(key) >= 0;
  }

  // ── render ───────────────────────────────────────────────────────────────────────────────
  function render(s) {
    s = s || {};
    var h = ensureHost();
    if (!h) return;
    var meta = s.cloudEventsMeta || {};
    var se = s.siteEvent || {};
    var lg = loadedLeague(s);
    var ae = s.activeEvent || {};
    var plat = ae.platform || '';
    var cap = s.leagueCapture || {};
    PROV_ORDER.forEach(function (k) { if (k !== 'nameless') fetchList(k, false); });
    var connected = PROV_ORDER.map(function (k) { return PROV[k].has(s) ? k : ''; }).join(',');
    var sig = JSON.stringify([meta, se, ae, pending, note, lg && lg.schedule, lg && (lg.teams || []).length, cap.active && cap.matchId, cap.games, otherOpen(), (s.compSync || {})[se.leagueId],
      connected, s.startgg && [s.startgg.selectedEvent, s.startgg.tournamentSlug], PROV_ORDER.map(function (k) { var L = lists[k]; return L ? [L.error, L.hint, L.loading] : 0; })]);
    var merged = allEvents(s);
    var listSig = JSON.stringify([merged, se.id, pending, ae.platform, ae.slug, view.q, connected, remote.q, remote.startgg.length, remote.faceit.length]);

    var sec = h.parentNode;
    var other = otherOpen();
    sec.classList.toggle('sev-on', true);
    sec.classList.toggle('sev-other-open', !!other);
    sec.classList.toggle('sev-site-loaded', plat === 'nameless' && !!se.id);
    sec.classList.toggle('sev-has-event', !!plat);

    if (h._listSig !== listSig) { h._listSig = listSig; renderList(s); }
    // Which provider's own queue / matches block is under the loaded event.
    var mb = h.querySelector('.sev-matchbox');
    Object.keys(QUEUE_BLOCKS).forEach(function (k) { var b = $(QUEUE_BLOCKS[k]); if (b && b.parentNode === mb) b.hidden = plat !== k; });
    if (sig === lastSig) return;
    lastSig = sig;

    // Left: head + connect row.
    var nConn = PROV_ORDER.filter(function (k) { return PROV[k].has(s); }).length;
    var conn = PROV_ORDER.filter(function (k) { return PROV[k].has(s); }).map(function (k) { return PROV[k].label; });
    var head = '<div class="sev-head"><div class="sev-head-t"><b>Find an event</b><span>' + (nConn
      ? (conn.length > 2 ? 'From ' + conn.length + ' providers' : 'From ' + conn.join(' and ')) + ', or paste any event link.'
      : 'Paste an event link from any provider, or connect one below.') + '</span></div>'
      + '<div class="sev-head-a">'
      + '<button type="button" class="btn btn-ghost btn-sm" data-sev="refresh" title="Check every connected provider now">Refresh</button>'
      + (meta.signedIn ? '<button type="button" class="btn btn-secondary btn-sm" data-sev="create" title="Leagues and tournaments are created and edited on the Nameless website; the app fills in teams, matches, scores and standings by itself.">Create</button>' : '')
      + '</div></div>';
    if (note.text) head += '<div class="sev-note' + (note.bad ? ' bad' : '') + '" role="status">' + esc(note.text) + '</div>';
    if (meta.error && meta.signedIn) head += '<div class="sev-note bad">Could not get your events from the Nameless website: ' + esc(meta.error) + '</div>';
    PROV_ORDER.forEach(function (k) {
      var L = lists[k];
      if (L && L.error && PROV[k].has(s)) head += '<div class="sev-note bad">' + esc(PROV[k].label) + ': ' + esc(L.error) + '</div>';
    });
    h.querySelector('.sev-headbox').innerHTML = head;
    var missing = PROV_ORDER.filter(function (k) { return !PROV[k].has(s); });
    var hints = PROV_ORDER.map(function (k) { var L = lists[k]; return L && L.hint && PROV[k].has(s) ? '<div class="sev-hint">' + esc(L.hint) + ' <button type="button" class="sev-link" data-sev="connect" data-prov="' + k + '">Open ' + esc(PROV[k].label) + '</button></div>' : ''; }).join('');
    h.querySelector('.sev-connect').innerHTML = hints + (missing.length
      ? '<div class="sev-conn"><span>Connect to list your events from</span><div>' + missing.map(function (k) {
        return '<button type="button" class="sev-chip sev-chip--add" data-sev="connect" data-prov="' + k + '">' + (k === 'nameless' ? 'Sign in: Nameless' : esc(PROV[k].label)) + '</button>';
      }).join('') + '</div></div>' : '');
    var ob = h.querySelector('.sev-otherbtn');
    ob.classList.toggle('is-on', !!other);
    ob.innerHTML = other ? 'Close the platform loaders' : 'Platform loaders (advanced)<span>team queue, sheets, the old tabs</span>';

    // Right: the loaded event, the name on air, finesse, matches.
    h.querySelector('.sev-loadedbox').innerHTML = eventCard(s, plat, lg, se, cap);
    h.querySelector('.sev-fin-x').innerHTML = finesse(s, plat, lg, se, cap);
    h.querySelector('.sev-nlmatches').innerHTML = plat === 'nameless' && lg && !loadedFolded() ? nlMatches(s, lg, se, cap) : '';
    h.querySelector('.sev-legacy').hidden = !other;
  }

  // One card for whatever is loaded, from any provider.
  var ICON_EXT = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>';
  function eventCard(s, plat, lg, se, cap) {
    var ae = s.activeEvent || {};
    if (!plat || !(ae.name || lg)) {
      return '<div class="sev-card is-empty"><b>No event loaded</b><span>Find your event' + (host && host.classList.contains('is-narrow') ? ' above' : ' on the left') + ' and press Load, or paste a link into the search box. Teams, rosters, matches and standings fill in by themselves, and the live match goes on the scoreboard.</span></div>';
    }
    var name = ae.name || (lg && lg.name) || 'Event';
    var parts = [];
    if (ae.gameName) parts.push(ae.gameName);
    var n = ae.numEntrants || (lg ? (lg.teams || []).length : 0);
    if (n) parts.push(n + ' ' + (plat === 'nameless' || plat === 'sheet' || plat === 'feed' ? 'teams' : 'entrants'));
    if (ae.format && ae.format !== 'league') parts.push(ae.format);
    var sync = lg ? (s.compSync || {})[lg.id] || {} : (s.competition && s.competition.leagueId ? (s.compSync || {})[s.competition.leagueId] || {} : {});
    if (sync.lastError) parts.push('<span class="bad">' + esc(sync.lastError) + '</span>');
    else if (sync.lastOkAt && (plat === 'nameless' || plat === 'sheet' || plat === 'feed')) parts.push('synced ' + esc(new Date(sync.lastOkAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
    if (plat === 'nameless' && lg) {
      var live = (lg.schedule || []).filter(function (m) { return mStatus(m) === 'live'; }).length;
      if (live) parts.push('<b class="sev-livecount">' + live + ' live</b>');
    }
    var logo = ae.logo || gameLogo(s, s.activeGame);
    var url = ae.url || (plat === 'nameless' && lg && lg.source && lg.source.consoleUrl) || '';
    return '<div class="sev-live sev-card">'
      + (logo ? '<img class="sev-card-logo' + (ae.logo ? '' : ' game-logo-white') + '" alt="" src="' + esc(logo) + '">' : '<span class="sev-card-logo"></span>')
      + '<div class="sev-card-t"><span class="sev-card-prov">' + esc(PLAT_LABEL[plat] || plat) + '</span><b title="' + esc(name) + '">' + esc(name) + '</b><span>' + parts.map(function (p) { return /^<span|^<b/.test(p) ? p : esc(p); }).join(' · ') + '</span></div>'
      + '<div class="sev-card-a">'
      + '<button type="button" class="btn btn-ghost btn-sm" data-sev="reload" title="Fetch this event again from ' + esc(PLAT_LABEL[plat] || plat) + '">Refresh</button>'
      + (url && /^https?:/.test(url) ? '<button type="button" class="sev-ext" data-sev="open" data-url="' + esc(url) + '" title="Open on ' + esc(PLAT_LABEL[plat] || plat) + '" aria-label="Open the event page">' + ICON_EXT + '</button>' : '')
      + '<button type="button" class="btn btn-ghost btn-sm" data-sev="unload" title="Stop using this event: its matches, queue and auto-follow stop. Teams stay in your library.">Unload</button>'
      + '</div></div>';
  }

  // The provider's own fine-tuning, under the name on air.
  function finesse(s, plat, lg, se, cap) {
    if (plat === 'nameless' && lg) return nlSettings(s, lg, se, cap);
    if (plat === 'startgg') {
      var sg = s.startgg || {}, ev = sg.selectedEvent || {};
      var evName = ev.name || ev.eventName || '';
      if (!sg.tournamentSlug) return '';
      return '<div class="sev-fin"><div class="sev-fin-row"><span class="sev-fin-l">Event</span><b>' + esc(evName || 'Whole tournament') + '</b>'
        + '<button type="button" class="btn btn-ghost btn-sm" data-sev="sgg-switch" title="Pick another event of this tournament (bracket, teams and queue follow it)">Switch event</button></div>'
        + '<span class="sev-fin-hint">Stream / station, auto-follow and the queue are below.</span></div>';
    }
    if (plat === 'sheet' || plat === 'feed') {
      return '<div class="sev-fin"><span class="sev-fin-hint">The ticker, schedule and standings follow this ' + (plat === 'sheet' ? 'sheet' : 'feed') + ', and it is read again every few minutes. Edit the matches and results there.</span></div>';
    }
    return '';
  }

  // ── The list: search, provider chips, quick filters and date groups ───────────────────
  var DAY = 86400000;
  function startOfDay(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function isDone(c) { return c.status === 'completed' || c.status === 'archived'; }
  function bucketOf(c) {
    if (c.live) return 'live';
    if (isDone(c)) return 'done';
    var t = c.nextMatchAt || c.startsAt;
    if (!t) return 'nodate';
    var today = startOfDay(Date.now());
    if (t < today) return 'nodate';
    if (t < today + DAY) return 'today';
    if (t < today + 7 * DAY) return 'week';
    return 'later';
  }
  var BUCKETS = [['live', 'Live now'], ['today', 'Today'], ['week', 'Next 7 days'], ['later', 'Later'], ['nodate', 'No date'], ['done', 'Finished']];
  var FILTERS = [['all', 'All'], ['live', 'Live'], ['week', '7 days'], ['upcoming', 'Upcoming'], ['done', 'Finished']];
  function passFilter(c, f) {
    var b = bucketOf(c);
    if (f === 'live') return b === 'live';
    if (f === 'week') return b === 'live' || b === 'today' || b === 'week';
    if (f === 'upcoming') return b !== 'done';
    if (f === 'done') return b === 'done';
    return true;
  }
  function matchesQuery(s, c, q) {
    if (!q) return true;
    var hay = [c.name, c.season, c.host, gameName(s, c.game), c.game, c.gameText, c.kind, PLAT_LABEL[c.source] || c.source, STATUS[c.status] || c.status].join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every(function (w) { return hay.indexOf(w) >= 0; });
  }

  function renderList(s) {
    var h = host; if (!h) return;
    var list = allEvents(s);
    var link = classify(view.q);
    var q = link ? '' : view.q;
    // Provider dropdown: All + every provider with events in the list (counts follow the search).
    var bySrc = {};
    list.forEach(function (c) { if (matchesQuery(s, c, q)) bySrc[c.source] = (bySrc[c.source] || 0) + 1; });
    var srcs = PROV_ORDER.filter(function (k) { return bySrc[k] || view.src === k; });
    var nAll = Object.keys(bySrc).reduce(function (a, k) { return a + bySrc[k]; }, 0);
    var ps = h.querySelector('.sev-src');
    ps.innerHTML = '<option value="">All providers (' + nAll + ')</option>' + srcs.map(function (k) {
      return '<option value="' + k + '">' + esc(PROV[k].label) + ' (' + (bySrc[k] || 0) + ')</option>';
    }).join('');
    ps.value = srcs.indexOf(view.src) >= 0 ? view.src : '';
    ps.hidden = srcs.length < 2;
    var src = ps.hidden ? '' : ps.value;
    var base = list.filter(function (c) {
      return (!src || c.source === src) && (!view.game || c.game === view.game) && (!view.kind || c.kind === view.kind) && matchesQuery(s, c, q);
    });
    h.querySelector('.sev-seg').innerHTML = FILTERS.map(function (f) {
      var n = base.filter(function (c) { return passFilter(c, f[0]); }).length;
      return '<button type="button" role="tab" data-sevf="' + f[0] + '" class="' + (view.f === f[0] ? 'is-on' : '') + (f[0] === 'live' && n ? ' has-live' : '') + '"' + (n || f[0] === 'all' ? '' : ' disabled') + '>' + f[1] + '<em>' + n + '</em></button>';
    }).join('');
    var games = {};
    list.forEach(function (c) { if (c.game) games[c.game] = (games[c.game] || 0) + 1; });
    var gs = h.querySelector('.sev-game');
    var gKeys = Object.keys(games).sort(function (a, b) { return (gameName(s, a) || a).localeCompare(gameName(s, b) || b); });
    gs.innerHTML = '<option value="">All games</option>' + gKeys.map(function (g) { return '<option value="' + esc(g) + '">' + esc(gameName(s, g) || g) + ' (' + games[g] + ')</option>'; }).join('');
    gs.value = games[view.game] ? view.game : '';
    gs.hidden = gKeys.length < 2;
    var ks = h.querySelector('.sev-kind');
    ks.value = view.kind;
    ks.hidden = !(list.some(function (c) { return c.kind === 'league'; }) && list.some(function (c) { return c.kind === 'tournament'; }));

    var shown = base.filter(function (c) { return passFilter(c, view.f); });
    lastShown = shown;
    var out = '';
    // A pasted link: one row that loads it, whatever the filters say.
    if (link) out += linkRow(s, link);
    if (!shown.length && !link) {
      out += list.length
        ? '<div class="sev-none">No events match' + (view.q ? ' "' + esc(view.q) + '"' : '') + '. <button type="button" class="sev-link" data-sev="clear">Clear the filters</button></div>'
        : '<div class="sev-none">Nothing to list yet. Paste an event link above, or connect a provider below.</div>';
    } else if (shown.length) {
      var soon = function (a, b) { return isLoaded(s, b) - isLoaded(s, a) || (a.nextMatchAt || a.startsAt || 9e15) - (b.nextMatchAt || b.startsAt || 9e15) || String(a.name).localeCompare(String(b.name)); };
      BUCKETS.forEach(function (bk) {
        var rows = shown.filter(function (c) { return bucketOf(c) === bk[0]; });
        if (!rows.length) return;
        if (bk[0] === 'done') rows.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
        else rows.sort(soon);
        var fold = bk[0] === 'done' && view.f !== 'done' && !view.q && !view.showDone;
        out += '<div class="sev-group sev-group--' + bk[0] + '"><div class="sev-group-h">' + bk[1] + '<em>' + rows.length + '</em>'
          + (bk[0] === 'done' && view.f !== 'done' && !view.q ? '<button type="button" class="sev-link" data-sev="done">' + (fold ? 'Show' : 'Hide') + '</button>' : '') + '</div>'
          + (fold ? '' : '<div class="sev-rows">' + rows.map(function (c) { return row(s, c); }).join('') + '</div>') + '</div>';
      });
    }
    // Search of ALL of start.gg / FACEIT, below your own events (minus ones already listed).
    if (q && q.trim().length >= 3) {
      var have = {}; list.forEach(function (c) { have[c.id] = 1; });
      [['startgg', 'More on start.gg'], ['faceit', 'More on FACEIT']].forEach(function (g) {
        if (!PROV[g[0]].has(s)) return;
        var rows = (remote[g[0]] || []).filter(function (c) { return !have[c.id]; }).slice(0, 12);
        if (rows.length) out += '<div class="sev-group sev-group--remote"><div class="sev-group-h">' + g[1] + '<em>' + rows.length + '</em></div><div class="sev-rows">' + rows.map(function (c) { return row(s, c); }).join('') + '</div></div>';
      });
      if (remote.loading) out += '<div class="sev-searching">Searching start.gg and FACEIT...</div>';
    }
    h.querySelector('.sev-listbox').innerHTML = out;
  }

  function linkRow(s, link) {
    var label = PLAT_LABEL[link.src] || link.src;
    if (link.bad) {
      return '<div class="sev-group sev-group--link"><div class="sev-group-h">Pasted link</div><div class="sev-rows"><div class="sev-row is-link is-bad">'
        + '<span class="sev-row-logo sev-row-logo--link">!</span>'
        + '<div class="sev-row-main"><b>' + esc(link.bad) + '</b><span class="sev-row-l3" title="' + esc(link.url) + '">' + esc(link.url) + '</span></div>'
        + '</div></div></div>';
    }
    var id = 'link:' + (link.url || link.id);
    var busy = pending === id;
    var need = needsConnect(link.src);
    return '<div class="sev-group sev-group--link"><div class="sev-group-h">Pasted link</div><div class="sev-rows"><div class="sev-row is-link">'
      + '<span class="sev-row-logo sev-row-logo--link">' + esc(label.charAt(0)) + '</span>'
      + '<div class="sev-row-main"><b>' + (link.src === 'feed' ? 'Load as a JSON feed' : 'Load this ' + esc(label) + (link.src === 'sheet' ? '' : ' event')) + '</b><span class="sev-row-l3" title="' + esc(link.url) + '">'
      + (link.src === 'feed' ? 'Only for a link that returns event data (JSON). ' : '') + esc(link.url) + '</span></div>'
      + '<div class="sev-row-a">' + (need ? '<button type="button" class="btn btn-secondary btn-sm" data-sev="connect" data-prov="' + link.src + '">Connect ' + esc(PROV[link.src].label) + '</button>'
        : '<button type="button" class="btn btn-primary btn-sm" data-sev="loadlink"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Loading...' : 'Load') + '</button>') + '</div>'
      + '</div></div></div>';
  }

  function row(s, c) {
    var loaded = isLoaded(s, c);
    var busy = pending === c.id || pending === 'nameless:' + c.key;
    var logo = c.logo || gameLogo(s, c.game);
    var gLogo = gameLogo(s, c.game);
    var sub = [c.kind === 'tournament' ? 'Tournament' : 'League', c.season, c.host, c.teams ? c.teams + ' ' + (c.teamsWord || 'teams') : ''].filter(Boolean).join(' · ');
    var nextTxt = c.live ? '<span class="sev-badge live">Live</span>'
      : isDone(c) ? '<span class="sev-dim">Finished</span>'
      : c.nextMatchAt ? '<span title="Next match">' + esc(when(c.nextMatchAt)) + '</span>'
      : c.startsAt ? '<span>' + esc(when(c.startsAt)) + '</span>'
      : '<span class="sev-dim">' + esc(STATUS[c.status] || 'No date yet') + '</span>';
    var gTxt = gameName(s, c.game) || c.gameText || c.game || '';
    return '<div class="sev-row' + (loaded ? ' is-loaded' : '') + (c.live ? ' is-live' : '') + '">'
      + (logo ? '<img class="sev-row-logo' + (c.logo ? '' : ' game-logo-white') + '" alt="" src="' + esc(logo) + '">' : '<span class="sev-row-logo"></span>')
      + '<div class="sev-row-main"><b title="' + esc(c.name) + '">' + esc(c.name || 'Untitled event') + '</b>'
      +   '<span class="sev-row-l2"><span class="sev-row-next">' + nextTxt + '</span>'
      +     (gTxt ? '<span class="sev-row-game" title="' + esc(c.gameText || gTxt) + '">' + (gLogo ? '<img alt="" src="' + esc(gLogo) + '">' : '') + '<em>' + esc(gTxt) + '</em></span>' : '') + '</span>'
      +   '<span class="sev-row-l3"><i class="sev-src-tag sev-src-tag--' + esc(c.source) + '">' + esc(PROV[c.source] ? PROV[c.source].label : c.source) + '</i>' + esc(sub) + '</span></div>'
      + '<div class="sev-row-a">'
      + (loaded ? '<span class="sev-loaded">Loaded</span>'
                : '<button type="button" class="btn ' + (c.live ? 'btn-primary' : 'btn-secondary') + ' btn-sm" data-sev="load" data-id="' + esc(c.id) + '"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Loading...' : 'Load') + '</button>')
      + (c.consoleUrl || c.url ? '<button type="button" class="sev-ext" data-sev="open" data-url="' + esc(c.consoleUrl || c.url) + '" title="Open on ' + esc(PLAT_LABEL[c.source] || c.source) + '" aria-label="Open the event page">' + ICON_EXT + '</button>' : '')
      + '</div></div>';
  }
  function rowById(id) {
    var s = cur();
    var all = allEvents(s).concat(remote.startgg, remote.faceit);
    return all.find(function (c) { return c.id === id; }) || null;
  }

  // ── The website event: settings and matches ──────────────────────────────────────────────
  var FOLD_KEY = 'ne_sev_loaded_folded';
  function loadedFolded() { try { return localStorage.getItem(FOLD_KEY) === '1'; } catch (e) { return false; } }
  function nlSettings(s, lg, se, cap) {
    var onAir = cap.active && cap.leagueId === lg.id ? cap.matchId : '';
    return '<div class="sev-fin">'
      + '<div class="sev-switches">'
      + '<label class="sev-sw"><label class="switch"><input type="checkbox" data-sevset="autoFollow"' + (se.autoFollow !== false ? ' checked' : '') + '><span class="slider"></span></label><span><b>Auto-follow</b> When the website marks a match on your stream live, it goes on the scoreboard. A series you are in the middle of is never switched away.</span></label>'
      + '<label class="sev-sw"><label class="switch"><input type="checkbox" data-sevset="autoReport"' + (se.autoReport !== false ? ' checked' : '') + '><span class="slider"></span></label><span><b>Send scores to the website</b> Each game result goes up as it ends, and the final score moves the bracket and standings on. Needs organizer or moderator access.</span></label>'
      + '</div>'
      + streamPicker(lg, se)
      + (onAir ? onAirDetails(lg, (lg.schedule || []).find(function (m) { return m.id === onAir; })) : '')
      + (se.lastReport ? '<div class="sev-note' + (se.lastReportOk === false ? ' bad' : '') + '">' + esc(se.lastReport) + '</div>' : '')
      + '<button type="button" class="sev-link" data-sev="fold">' + (loadedFolded() ? 'Show matches' : 'Hide matches') + '</button>'
      + '</div>';
  }
  function nlMatches(s, lg, se, cap) {
    var sched = (lg.schedule || []).slice();
    var live = [], next = [], done = [];
    sched.forEach(function (m) {
      var st = mStatus(m);
      if (st === 'live') live.push(m); else if (st === 'completed') done.push(m); else if (st !== 'cancelled') next.push(m);
    });
    var key = function (m) { return (m.date || '9999') + (m.time || ''); };
    next.sort(function (a, b) { return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0; });
    done.sort(function (a, b) { return key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0; });
    var onAir = cap.active && cap.leagueId === lg.id ? cap.matchId : '';
    var mrow = function (m) {
      var st = mStatus(m), a = teamOf(lg, m.teamA), b = teamOf(lg, m.teamB);
      var score = m.result && m.result.scoreA != null ? '<b class="sev-score">' + esc(m.result.scoreA) + ' - ' + esc(m.result.scoreB) + '</b>' : '<span class="sev-vs">vs</span>';
      var logo = function (t) { return t && t.logo ? '<img alt="" src="' + esc(t.logo) + '">' : '<i></i>'; };
      var tags = [];
      if (st === 'live') tags.push('<span class="sev-badge live">Live</span>');
      if (m.onStream || m.featured) tags.push('<span class="sev-badge stream">' + esc(m.streamName || 'On stream') + (m.queuePos ? ' #' + esc(m.queuePos) : '') + '</span>');
      var isOn = onAir === m.id;
      var x = m.site || {};
      if (x.calledAt && st !== 'completed') tags.push('<span class="sev-badge">Called</span>');
      if (x.station) tags.push('<span class="sev-badge">' + esc(x.station) + '</span>');
      return '<div class="sev-m' + (isOn ? ' is-on' : '') + '">'
        + '<div class="sev-m-teams"><span class="sev-m-t">' + logo(a) + esc(tName(a)) + '</span>' + score + '<span class="sev-m-t sev-m-t--b">' + esc(tName(b)) + logo(b) + '</span></div>'
        + '<div class="sev-m-meta">' + esc([m.round, matchWhen(m), m.format ? m.format.toUpperCase() : ''].filter(Boolean).join(' · ')) + tags.join('') + '</div>'
        + (isOn ? '<span class="sev-m-on">On the scoreboard' + (cap.games && cap.games.length ? ' · game ' + (cap.games.length + 1) : '') + '</span>'
                : st !== 'completed' ? '<button type="button" class="btn btn-secondary btn-sm" data-sev="match" data-id="' + esc(m.id) + '">Put on scoreboard</button>' : '')
        + (st !== 'completed' && m.extId ? matchActions(m, st, se) : '')
        + '</div>';
    };
    var group = function (title, rows, empty, max) {
      return '<div class="sev-mg"><div class="sev-mg-h">' + title + (rows.length ? ' <em>' + rows.length + '</em>' : '') + '</div>'
        + (rows.length ? rows.slice(0, max).map(mrow).join('') + (rows.length > max ? '<div class="sev-more">' + (rows.length - max) + ' more on the website</div>' : '') : '<div class="sev-mg-empty">' + empty + '</div>') + '</div>';
    };
    return '<div class="sev-mgs">' + group('Live now', live, 'Nothing live. Matches the website marks in progress show here.', 6) + group('Up next', next, 'No matches scheduled.', 8) + group('Results', done, 'No results yet.', 5) + '</div>';
  }
  // Which of the event's streams this desk produces: auto-follow then takes that stream's queue.
  function streamPicker(lg, se) {
    var streams = lg.streams || [];
    if (!streams.length) return '';
    return '<div class="sev-desk"><label><b>This desk</b><select class="sev-sel" data-sevstream>'
      + '<option value="">Any stream (follow the live match)</option>'
      + streams.map(function (st) { return '<option value="' + esc(st.id) + '"' + (se.streamId === st.id ? ' selected' : '') + '>' + esc(st.name) + '</option>'; }).join('')
      + '</select></label><span>Auto-follow takes this stream\'s queue on the website: the match being played on it, else the next one lined up.</span></div>';
  }
  var busy = {};
  function actBtn(label, action, m, extra, title) {
    return '<button type="button" class="btn btn-ghost btn-xs" data-sev="act" data-act="' + action + '" data-id="' + esc(m.id) + '"' + (extra || '')
      + (title ? ' title="' + esc(title) + '"' : '') + (busy[m.id + ':' + action] ? ' disabled' : '') + '>' + label + '</button>';
  }
  function matchActions(m, st, se) {
    var x = m.site || {}, out = [];
    out.push(actBtn(x.calledAt ? 'Call again' : 'Call', 'call', m, '', 'Ping both teams to their match on the website (in-app, email and Discord)'));
    if (st !== 'live') out.push(actBtn('Start', 'start', m, '', 'Mark the match in progress on the website'));
    if (se.streamId) {
      out.push(x.streamId === se.streamId
        ? actBtn('Off my stream', 'queue', m, ' data-stream=""', 'Take it off this desk\'s stream queue')
        : actBtn('To my stream', 'queue', m, ' data-stream="' + esc(se.streamId) + '"', 'Add it to the end of this desk\'s stream queue'));
    }
    out.push(actBtn(m.featured ? 'Unfeature' : 'Feature', 'feature', m, ' data-on="' + (m.featured ? '0' : '1') + '"', 'The event\'s featured match on the website'));
    return '<div class="sev-m-acts">' + out.join('') + '</div>';
  }
  // The match on the scoreboard: what the producer and the observers need from the website.
  function onAirDetails(lg, m) {
    if (!m || !m.site) return '';
    var x = m.site, a = tName(teamOf(lg, m.teamA)), b = tName(teamOf(lg, m.teamB));
    var who = function (sd) { return sd === 'A' ? a : sd === 'B' ? b : sd === 'decider' ? 'Decider' : ''; };
    var rows = [];
    rows.push('<div><dt>Check-in</dt><dd>' + esc(a) + (x.checkIn && x.checkIn.a ? ' ready' : ' not checked in') + ' · ' + esc(b) + (x.checkIn && x.checkIn.b ? ' ready' : ' not checked in') + '</dd></div>');
    if (x.station) rows.push('<div><dt>Station</dt><dd>' + esc(x.station) + '</dd></div>');
    if (x.lobby) {
      rows.push('<div><dt>Lobby</dt><dd>'
        + (x.lobby.code ? '<code>' + esc(x.lobby.code) + '</code> <button type="button" class="btn btn-ghost btn-xs" data-sev="copy" data-text="' + esc(x.lobby.code) + '">Copy</button>' : '')
        + (x.lobby.password ? ' password <code>' + esc(x.lobby.password) + '</code> <button type="button" class="btn btn-ghost btn-xs" data-sev="copy" data-text="' + esc(x.lobby.password) + '">Copy</button>' : '')
        + '</dd></div>');
    }
    if (x.veto && (x.veto.picks.length || x.veto.bans.length)) {
      rows.push('<div><dt>Veto</dt><dd>' + x.veto.picks.map(function (p) {
        return '<b>' + esc(p.map) + '</b> (' + esc(who(p.by)) + (p.side ? ', ' + esc(who(p.sideBy)) + ' ' + esc(p.side) : '') + ')';
      }).join(', ')
        + (x.veto.bans.length ? '<br><span class="sev-dim">Bans: ' + x.veto.bans.map(function (bn) { return esc(bn.map) + (bn.by ? ' (' + esc(who(bn.by)) + ')' : ''); }).join(', ') + '</span>' : '')
        + '</dd></div>');
    } else if ((x.maps || []).some(function (g) { return g.map; })) {
      rows.push('<div><dt>Maps</dt><dd>' + x.maps.filter(function (g) { return g.map; }).map(function (g) {
        return 'G' + g.game + ' ' + esc(g.map) + (g.pickedBy ? ' (' + esc(who(g.pickedBy)) + ')' : '');
      }).join(', ') + '</dd></div>');
    }
    rows.push('<div><dt>VOD</dt><dd class="sev-inline"><input type="url" class="sev-in" data-sevvod="' + esc(m.id) + '" placeholder="https://..." value="' + esc(x.vod || '') + '">'
      + '<button type="button" class="btn btn-ghost btn-xs" data-sev="vod" data-id="' + esc(m.id) + '">Save</button></dd></div>');
    rows.push('<div><dt>Players</dt><dd class="sev-inline"><input type="text" class="sev-in" maxlength="300" data-sevmsg="' + esc(m.id) + '" placeholder="Message both teams in the match chat">'
      + '<button type="button" class="btn btn-ghost btn-xs" data-sev="msg" data-id="' + esc(m.id) + '">Send</button></dd></div>');
    return '<dl class="sev-onair">' + rows.join('') + '</dl>';
  }
  function runAct(matchId, body) {
    var key = matchId + ':' + body.action;
    busy[key] = true;
    tx('site_event_action', Object.assign({ matchId: matchId, reqId: key }, body));
    lastSig = ''; render(cur());
  }
  var ACT_DONE = { call: 'Called: both teams were pinged.', start: 'Marked in progress on the website.', queue: 'Stream queue updated.', feature: 'Featured match updated.', vod: 'VOD saved on the website.', message: 'Sent to the match chat.' };
  function onAction(d) {
    if (d.reqId) delete busy[d.reqId];
    flash(d.ok ? { text: ACT_DONE[d.action] || 'Done.', bad: false } : { text: d.message || 'The website said no.', bad: true }, d.ok ? 4000 : 9000);
  }
  function flash(n, ms) {
    note = n; lastSig = ''; render(cur());
    var mine = n;
    setTimeout(function () { if (note === mine) { note = { text: '', bad: false }; lastSig = ''; render(cur()); } }, ms || 6000);
  }

  // ── actions ──────────────────────────────────────────────────────────────────────────────
  function reloadActive() {
    var s = cur(), ae = s.activeEvent || {}, plat = ae.platform;
    if (plat === 'nameless') { note = { text: 'Checking the website...', bad: false }; tx('site_event_refresh'); lastSig = ''; render(s); return; }
    if (plat === 'startgg') { var sg = s.startgg || {}; var slug = sg.eventSlug || sg.tournamentSlug || ae.slug; if (slug) { startLoad('reload', 'start.gg'); tx('load_startgg_url', { url: 'https://www.start.gg/' + String(slug).replace(/^\/+/, '') }); } return; }
    if (plat === 'challonge') { startLoad('reload', 'Challonge'); tx('load_challonge_tournament', { slug: (s.challonge && s.challonge.tournamentSlug) || ae.slug }); return; }
    if (plat === 'nxgen') { startLoad('reload', 'NXGEN'); tx('load_nxgen_event', { slug: (s.nxgen && s.nxgen.eventSlug) || ae.slug }); return; }
    if (plat === 'faceit') { startLoad('reload', 'FACEIT'); tx('load_faceit_event', { id: (s.faceit && s.faceit.competitionId) || ae.slug, competitionType: (s.faceit && s.faceit.competitionType) || 'championship' }); return; }
    if (plat === 'challengermode') { startLoad('reload', 'Challengermode'); tx('load_challengermode_tournament', { id: (s.challengermode && s.challengermode.tournamentId) || ae.slug }); return; }
    if ((plat === 'sheet' || plat === 'feed') && ae.url) { startLoad('reload', PLAT_LABEL[plat]); tx('competition_link', { type: plat, url: ae.url, goLive: true, asEvent: true }); }
  }
  function unload() {
    var s = cur(), name = (s.activeEvent && s.activeEvent.name) || 'this event';
    var go = function () { tx('event_unload'); flash({ text: 'Unloaded. Teams stay in your library.', bad: false }, 4000); };
    if (typeof appConfirm === 'function') appConfirm('Unload ' + name + '? Its matches, queue and auto-follow stop. The teams stay in your library and the name on air stays until you change it.', 'Unload').then(function (ok) { if (ok) go(); });
    else go();
  }
  function onClick(e) {
    var f = e.target.closest('[data-sevf]');
    if (f) { view.f = f.getAttribute('data-sevf'); view.showDone = false; saveView(); renderList(cur()); return; }
    var b = e.target.closest('[data-sev]');
    if (!b) return;
    var act = b.getAttribute('data-sev');
    var s = cur();
    if (act === 'load') {
      loadRow(rowById(b.getAttribute('data-id')));
    } else if (act === 'loadlink') {
      loadLink(classify(view.q));
    } else if (act === 'connect') {
      connectProv(b.getAttribute('data-prov'));
    } else if (act === 'clear') {
      view.q = ''; view.f = 'all'; view.game = ''; view.kind = ''; view.src = ''; saveView();
      var q = host.querySelector('.sev-q'); if (q) q.value = '';
      renderList(s);
    } else if (act === 'fold') {
      try { localStorage.setItem(FOLD_KEY, loadedFolded() ? '0' : '1'); } catch (er) {}
      lastSig = '';
      render(s);
    } else if (act === 'done') {
      view.showDone = !view.showDone;
      renderList(s);
    } else if (act === 'match') {
      tx('site_event_match', { matchId: b.getAttribute('data-id') });
    } else if (act === 'act') {
      var a = b.getAttribute('data-act'), mid = b.getAttribute('data-id');
      if (a === 'queue') runAct(mid, { action: 'queue', streamId: b.getAttribute('data-stream') || null });
      else if (a === 'feature') runAct(mid, { action: 'feature', featured: b.getAttribute('data-on') === '1' });
      else runAct(mid, { action: a });
    } else if (act === 'vod') {
      var vin = host.querySelector('[data-sevvod="' + b.getAttribute('data-id') + '"]');
      runAct(b.getAttribute('data-id'), { action: 'vod', url: vin && vin.value.trim() ? vin.value.trim() : null });
    } else if (act === 'msg') {
      var min = host.querySelector('[data-sevmsg="' + b.getAttribute('data-id') + '"]');
      if (min && min.value.trim()) { runAct(b.getAttribute('data-id'), { action: 'message', text: min.value.trim() }); min.value = ''; }
    } else if (act === 'copy') {
      try { navigator.clipboard.writeText(b.getAttribute('data-text') || ''); flash({ text: 'Copied.', bad: false }, 2500); } catch (er) {}
    } else if (act === 'refresh') {
      note = { text: 'Checking every connected provider...', bad: false };
      if (s.cloudEventsMeta && s.cloudEventsMeta.signedIn) tx('site_event_refresh');
      PROV_ORDER.forEach(function (k) { if (k !== 'nameless') fetchList(k, true); });
      lastSig = ''; render(s);
      setTimeout(function () { if (note.text === 'Checking every connected provider...') { note = { text: '', bad: false }; lastSig = ''; render(cur()); } }, 5000);
    } else if (act === 'reload') {
      reloadActive();
    } else if (act === 'unload') {
      unload();
    } else if (act === 'sgg-switch') {
      var sg = s.startgg || {};
      if (sg.tournamentSlug) { startLoad('switch', 'start.gg'); tx('load_startgg_url', { url: 'https://www.start.gg/' + String(sg.tournamentSlug).replace(/^\/+/, '').replace(/^(?!tournament\/)/, 'tournament/') }); }
    } else if (act === 'create') {
      openUrl((s.cloudEventsMeta && s.cloudEventsMeta.createUrl) || 'https://www.namelessesports.com/compete/console/new');
    } else if (act === 'open') {
      openUrl(b.getAttribute('data-url'));
    } else if (act === 'signin') {
      connectProv('nameless');
    } else if (act === 'other') {
      var sec = host && host.parentNode;
      setOtherOpen(!(sec && sec.classList.contains('sev-other-open')));
      lastSig = '';
      render(s);
    }
  }
  function onChange(e) {
    var t = e.target;
    if (t && t.classList.contains('sev-game')) { view.game = t.value; saveView(); renderList(cur()); return; }
    if (t && t.classList.contains('sev-kind')) { view.kind = t.value; saveView(); renderList(cur()); return; }
    if (t && t.classList.contains('sev-src')) { view.src = t.value; saveView(); renderList(cur()); return; }
    if (t && t.hasAttribute('data-sevstream')) { tx('site_event_settings', { streamId: t.value }); return; }
    var k = t && t.getAttribute('data-sevset');
    if (!k) return;
    var d = {}; d[k] = !!e.target.checked;
    tx('site_event_settings', d);
  }
  // The website event's load / refresh answer.
  function onResult(d) {
    if (d.refreshed) note = { text: '', bad: false };
    else if (d.ok && d.leagueId) note = { text: 'Loaded: ' + (d.teams || 0) + ' teams, ' + (d.matches || 0) + ' matches. ' + (d.summary || ''), bad: false };
    else if (!d.ok) note = { text: d.error || 'That did not work.', bad: true };
    pending = '';
    lastSig = '';
    if (host) host._listSig = '';
    render(cur());
    if (d.ok && d.leagueId) settle();
  }
  // Every other provider's answer (16-websocket.js hands them all here). Only a load started on
  // this page is narrated; the immediate "working on it" acks keep the row on Loading.
  function onProvResult(type, d) {
    if (!pending) return;
    if (type === 'competition_result' && d.op !== 'link') return;
    if (d.pending || d.loading) return;
    if (type === 'event-result' && d.needsEventPick) {
      pending = '';
      note = { text: (d.tournamentName ? d.tournamentName + ' has ' : 'This tournament has ') + ((d.events || []).length || 'several') + ' events. Pick the one you are producing under the event card.', bad: false };
      lastSig = ''; if (host) host._listSig = ''; render(cur());
      var pk = $('dash-sgg-event-picker'); if (pk && pk.scrollIntoView) setTimeout(function () { pk.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 60);
      return;
    }
    var ok = d.ok !== false && !d.error;
    pending = '';
    note = ok ? { text: (type === 'competition_result' ? 'Linked: ' + (d.teams || 0) + ' teams, ' + (d.matches || 0) + ' matches.' : (d.message || 'Loaded.')), bad: false }
      : { text: d.message || d.error || 'That did not load.', bad: true };
    lastSig = ''; if (host) host._listSig = '';
    if (ok) { var q = host && host.querySelector('.sev-q'); if (q && classify(q.value)) { q.value = ''; view.q = ''; } }
    render(cur());
    if (ok) settle();
  }
  function settle() {
    if (host && host.classList.contains('is-narrow')) { var lb = host.querySelector('.sev-loadedbox'); if (lb && lb.firstChild) lb.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    var mine = note;
    setTimeout(function () { if (note === mine) { note = { text: '', bad: false }; lastSig = ''; render(cur()); } }, 8000);
  }

  // A crest that will not load is hidden, never a broken icon.
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t.tagName === 'IMG' && t.closest && t.closest('.sev')) t.style.visibility = 'hidden';
  }, true);

  window.__siteEvents = {
    render: render, onResult: onResult, onAction: onAction, onProvResult: onProvResult,
    // Search ("Platform loaders") lands on the old loaders: open them first, or the flash hits a hidden box.
    openOther: function () { setOtherOpen(true); lastSig = ''; render(cur()); },
    _classify: classify,   // tests
  };
})();
