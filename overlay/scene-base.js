/* ─── Shared scene bootstrap — connects ported broadcast scenes to the WS bridge ───
 *
 * Ported from the EsportsDashBoard HTML packs, which polled localhost:8080/getFullJson.
 * Here every scene instead subscribes to Broadcast Studio's WS bridge (:3001) and renders
 * from `full_state` — the same data model the HUD/bracket/caster scenes already use.
 *
 *   SceneBase.connect(state => { ...render... })
 *
 * Before the callback runs we apply the active Brand Kit (accent colours + font) to CSS
 * vars so every scene recolours per client with no extra code. Read helpers:
 *   SceneBase.brandColor(state)  -> primary accent (brand colour or --accent)
 *   SceneBase.brandAccent(state) -> secondary accent
 *   SceneBase.teamSide(state, 'blue'|'orange') -> { name, logo, color, players }
 *   SceneBase.qp(name)           -> URL query param (scenes accept ?team=, ?style=, etc.)
 */
(function (global) {
  // Host-aware: a source loaded from another machine (http://<host>:3000) keeps that host. But
  // 'localhost' is rewritten to 127.0.0.1, because server.js binds 127.0.0.1 ONLY while Windows
  // resolves 'localhost' to ::1 first — and the app's own OBS instructions hand out localhost URLs.
  // HTTP falls back from a refused ::1 to the IPv4 address; a WebSocket is not guaranteed to, so a
  // source could sit on its last render for a whole show with no error anywhere.
  const _host = location.hostname;
  const HOST = (!_host || _host === 'localhost') ? '127.0.0.1' : _host;
  const WS_URL = 'ws://' + HOST + ':3001';
  // HTTP must stay SAME-ORIGIN. A scene served from http://localhost:3000 that fetches
  // http://127.0.0.1:3000 is cross-origin (the host string is part of the origin), and only a few
  // routes send CORS headers — so the fetch is blocked. Only a file:// preview needs an absolute base.
  const HTTP_BASE = /^https?:$/.test(location.protocol) ? location.origin : 'http://127.0.0.1:3000';
  const FALLBACK_ACCENT = '#055fdb';
  const FALLBACK_ACCENT2 = '#e97139';
  // Every Overwatch portrait in assets/overwatch/heroes (test/ow-heroes.test.js keeps the two equal).
  const OW_HERO_IDS = ['ana', 'anran', 'ashe', 'baptiste', 'bastion', 'brigitte', 'cassidy', 'dmon', 'doctrine',
    'domina', 'doomfist', 'dva', 'echo', 'emre', 'freja', 'genji', 'hanzo', 'hazard', 'illari', 'jetpack-cat',
    'junker-queen', 'junkrat', 'juno', 'kiriko', 'lifeweaver', 'lucio', 'mauga', 'mei', 'mercy', 'mizuki', 'moira',
    'orisa', 'pharah', 'ramattra', 'reaper', 'reinhardt', 'roadhog', 'shion', 'sierra', 'sigma', 'sojourn',
    'soldier-76', 'sombra', 'symmetra', 'torbjorn', 'tracer', 'vendetta', 'venture', 'widowmaker', 'winston',
    'wrecking-ball', 'wuyang', 'zarya', 'zenyatta'];
  const OW_HERO_BY_KEY = {};
  OW_HERO_IDS.forEach((id) => { OW_HERO_BY_KEY[id.replace(/-/g, '')] = id; });

  function qp(name) {
    return new URLSearchParams(global.location.search).get(name);
  }

  // Preview mode: open any scene with ?preview=1 to render sample data, ignoring the
  // on-air visibility gate — for styling/positioning in OBS before going live.
  const PREVIEW = qp('preview') === '1' || qp('preview') === 'true';

  // Thumbnail mode (?thumb=1): scale the whole page to fill the iframe viewport.
  // Uses CSS zoom on <body> so layout collapses to the visual size — no overflow fights.
  if (qp('thumb') === '1') {
    var _applyThumb = function() {
      var w = global.innerWidth;
      if (!w || !document.body) return;
      document.body.style.zoom = (w / 1920);
      document.documentElement.style.overflow = 'hidden';
    };
    _applyThumb();
    global.addEventListener('resize', _applyThumb);
    document.addEventListener('DOMContentLoaded', _applyThumb);
  }

  // Two-line name plate (see applyNamePlate) — the gamertag with the org under it on head-to-head
  // games. Injected here rather than pasted into all ten camera scenes' <style> blocks: one
  // definition, and every rule is scoped to .has-sub so a plate showing a plain team name renders
  // exactly as before. Sizes are em-based so the second line tracks each scene's own plate size.
  (function injectPlateCss() {
    var css = '.match-name.has-sub{display:flex;flex-direction:column;justify-content:center;gap:.06em;overflow:visible;}'
      + '.match-name.has-sub .plate-main,.match-name.has-sub .plate-sub{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
      + '.match-name.has-sub .plate-sub{font-size:.42em;font-weight:700;letter-spacing:.12em;opacity:.6;text-shadow:none;}'
      + '.match-team--b .match-name.has-sub{align-items:flex-end;}';
    var mount = function () {
      if (document.getElementById('sb-plate-css')) return;
      var st = document.createElement('style');
      st.id = 'sb-plate-css';
      st.textContent = css;
      (document.head || document.documentElement).appendChild(st);
    };
    if (document.head) mount(); else document.addEventListener('DOMContentLoaded', mount);
  })();

  // The per-scene background wash (?bg=RRGGBB&bgop=0-100, plus live sceneBg updates) lives in
  // scene-bg.js, which the server injects into EVERY served overlay — including the many that never
  // load this file. When a scene is opened straight off disk (file://, e.g. a developer previewing
  // a layout) there is no server to inject it, so fall back to the URL-param pass here. Guarded on
  // SceneBg's absence so the injected script stays the single implementation in production.
  (function applyBgParamFallback() {
    if (global.SceneBg) return;
    var bg = qp('bg');
    var op = parseFloat(qp('bgop'));
    if (!bg || !(op > 0)) return;
    var hex = bg.replace(/^#/, '');
    if (!/^[0-9a-fA-F]{3,8}$/.test(hex)) return;
    var div = document.createElement('div');
    div.id = 'scene-bg-wash';
    div.style.cssText = 'position:fixed;inset:0;z-index:-9999;pointer-events:none;background:#' + hex + ';opacity:' + Math.min(1, op / 100) + ';';
    var mount = function () { var p = document.body || document.documentElement; if (p && !document.getElementById('scene-bg-wash')) p.insertBefore(div, p.firstChild); };
    if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
  })();

  // Small valid placeholder logo so previews aren't broken images.
  function svgLogo(letter, color) {
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" rx="22" fill="${color}"/><text x="80" y="108" font-size="86" fill="#fff" text-anchor="middle" font-family="Arial,sans-serif" font-weight="bold">${letter}</text></svg>`);
  }

  // Sample full_state used by ?preview=1. Every visibility flag is on so each scene shows.
  function demoState() {
    return {
      theme: 'default', fontFamily: 'Rajdhani',
      eventName: 'PRO INVITATIONAL — GRAND FINAL',
      brand: { color: '#7c3aed', accent: '#22d3ee', font: 'Rajdhani', logo: svgLogo('J', '#7c3aed'),
        sponsors: [{ name: 'ACME', logo: svgLogo('A', '#0ea5e9'), tier: 'presenting' }], sponsorLabel: 'PARTNERS', sponsorInterval: 6 },
      game: { blueScore: 2, orangeScore: 1, time: 300, number: 3 },
      series: { blue: 2, orange: 1 }, bestOf: 5,
      seriesStats: { enabled: true, visible: true, design: 'table', liveBanked: false, games: [
        { number: 1, blueScore: 3, orangeScore: 2, endedAt: 0, players: [
          { name: 'Aqua', team: 0, score: 512, goals: 2, assists: 1, saves: 3, shots: 5, demos: 1 },
          { name: 'Nova', team: 0, score: 331, goals: 1, assists: 2, saves: 1, shots: 3, demos: 0 },
          { name: 'Rhythm', team: 0, score: 288, goals: 0, assists: 1, saves: 4, shots: 2, demos: 2 },
          { name: 'Blaze', team: 1, score: 402, goals: 1, assists: 1, saves: 2, shots: 4, demos: 0 },
          { name: 'Cinder', team: 1, score: 356, goals: 1, assists: 0, saves: 3, shots: 3, demos: 1 },
          { name: 'Ash', team: 1, score: 240, goals: 0, assists: 2, saves: 2, shots: 1, demos: 0 } ] },
        { number: 2, blueScore: 1, orangeScore: 4, endedAt: 0, players: [
          { name: 'Aqua', team: 0, score: 298, goals: 1, assists: 0, saves: 2, shots: 4, demos: 0 },
          { name: 'Nova', team: 0, score: 245, goals: 0, assists: 1, saves: 3, shots: 2, demos: 1 },
          { name: 'Rhythm', team: 0, score: 210, goals: 0, assists: 0, saves: 2, shots: 1, demos: 0 },
          { name: 'Blaze', team: 1, score: 588, goals: 3, assists: 1, saves: 1, shots: 6, demos: 2 },
          { name: 'Cinder', team: 1, score: 410, goals: 1, assists: 2, saves: 2, shots: 3, demos: 0 },
          { name: 'Ash', team: 1, score: 302, goals: 0, assists: 1, saves: 4, shots: 2, demos: 1 } ] }
      ] },
      teams: {
        blue:   { name: 'FROST ESPORTS', color: '#3b82f6', logo: svgLogo('F', '#3b82f6'),
          players: [{ name: 'Aqua', platformId: 'aqua' }, { name: 'Nova', platformId: 'nova' }, { name: 'Rhythm', platformId: 'rhythm' }] },
        orange: { name: 'EMBER GAMING', color: '#f97316', logo: svgLogo('E', '#f97316'),
          players: [{ name: 'Blaze', platformId: 'blaze' }, { name: 'Cinder', platformId: 'cinder' }, { name: 'Ash', platformId: 'ash' }] }
      },
      casters: { visible: true, lowerThird: 'Grand Final — Best of 5', list: [
        { id: '1', name: 'Jordan Reyes', handle: '@jreyescasts', camUrl: '', slot: 1, social: 'x' },
        { id: '2', name: 'Mia Tanaka', handle: 'miaplays', camUrl: '', slot: 2, social: 'twitch' },
        { id: '3', name: 'Sam Okoye', handle: '@samok', camUrl: '', slot: 3, social: 'youtube' } ] },
      breakScreen: { visible: true, title: 'STARTING SOON', message: 'Grand Final begins shortly', endsAt: Date.now() + 125000, finalMessage: "WE'RE LIVE!" },
      winner: { visible: true, side: 'blue', name: '', logo: null, color: '', subtitle: '2026 Spring Champions' },
      veto: { visible: true, title: 'Grand Final — Map Veto', maps: [
        { name: 'Mirage', mode: 'CS2', action: 'ban', by: 'a' },
        { name: 'Inferno', mode: 'CS2', action: 'ban', by: 'b' },
        { name: 'Nuke', mode: 'CS2', action: 'pick', by: 'a', winner: 'a', score: { a: 13, b: 9 } },
        { name: 'Ancient', mode: 'CS2', action: 'pick', by: 'b' },
        { name: 'Anubis', mode: 'CS2', action: 'decider' } ] },
      intro: { visible: true, side: 'blue', title: 'STARTING LINE-UP', style: 1 },
      owMatch: { visible: true, format: 'FT3', currentMapIdx: 1,
        bansByMap: [
          { a: { hero: 'Ana',    role: 'Support' }, b: { hero: 'Genji',   role: 'Damage' } },
          { a: { hero: 'Mercy',  role: 'Support' }, b: { hero: 'Tracer',  role: 'Damage' } }
        ] },
      veto: { visible: true, title: 'Grand Final — Map Veto', maps: [
        { name: "King's Row",    mode: 'Hybrid',  type: 'Hybrid',  action: 'pick', by: 'a', winner: 'a', score: { a: 2, b: 1 } },
        { name: 'Ilios',         mode: 'Control', type: 'Control', action: 'pick', by: 'b' },
        { name: 'Circuit Royal', mode: 'Escort',  type: 'Escort',  action: 'pick', by: 'a' },
        { name: 'Colosseo',      mode: 'Push',    type: 'Push',    action: 'pick', by: 'b' },
        { name: 'Suravasa',      mode: 'Flashpoint', type: 'Flashpoint', action: 'decider' } ] },
      // Bracket + upcoming + stream-queue demo data (for ?preview=1 / scene thumbnails).
      startgg: (function () {
        const L = (l, c) => svgLogo(l, c);
        const logoMap = {
          'frost esports': L('F', '#3b82f6'), 'ember gaming': L('E', '#f97316'),
          'apex titans': L('A', '#22d3ee'), 'void kings': L('V', '#7c3aed'),
          'storm riders': L('S', '#10b981'), 'neon wolves': L('N', '#ec4899'),
          'solar flare': L('S', '#eab308'), 'iron clad': L('I', '#64748b')
        };
        return {
          logoMap,
          queue: [
            { setId: '1', stream: 'Main Stage', round: 'Semifinal', state: 2, teamA: 'FROST ESPORTS', teamB: 'APEX TITANS', logoA: logoMap['frost esports'], logoB: logoMap['apex titans'], scoreA: 2, scoreB: 1, live: true },
            { setId: '2', stream: 'Main Stage', round: 'Semifinal', state: 1, teamA: 'VOID KINGS', teamB: 'STORM RIDERS', logoA: logoMap['void kings'], logoB: logoMap['storm riders'], scoreA: null, scoreB: null, live: false },
            { setId: '3', stream: 'Stream 2', round: 'Losers Round 2', state: 1, teamA: 'EMBER GAMING', teamB: 'IRON CLAD', logoA: logoMap['ember gaming'], logoB: logoMap['iron clad'], scoreA: null, scoreB: null, live: false },
            { setId: '4', stream: '', round: 'Losers Round 2', state: 1, teamA: 'NEON WOLVES', teamB: 'SOLAR FLARE', logoA: logoMap['neon wolves'], logoB: logoMap['solar flare'], scoreA: null, scoreB: null, live: false }
          ]
        };
      })(),
      upcoming: { visible: true, title: 'SCHEDULE', matches: [] },
      bracket: {
        // A tournament IN FLIGHT: quarterfinals done, one semifinal live (FROST vs EMBER —
        // the demo's on-air pair, so the LIVE badge shows), later rounds still TBD.
        // set.state mirrors start.gg (1=upcoming → dimmed, 2=live, 3=done).
        visible: true, title: 'PRO INVITATIONAL', type: 'DOUBLE_ELIMINATION', activePhaseId: 'p1',
        phases: [{ id: 'p1', name: 'Playoffs' }, { id: 'p2', name: 'Day 2' }],
        winners: [
          { name: 'Quarterfinals', round: 1, sets: [
            { a: { name: 'FROST ESPORTS', score: 3, winner: true },  b: { name: 'NEON WOLVES', score: 1, winner: false }, state: 3 },
            { a: { name: 'EMBER GAMING', score: 3, winner: true },   b: { name: 'APEX TITANS', score: 2, winner: false }, state: 3 },
            { a: { name: 'VOID KINGS', score: 3, winner: true },     b: { name: 'SOLAR FLARE', score: 0, winner: false }, state: 3 },
            { a: { name: 'STORM RIDERS', score: 3, winner: true },   b: { name: 'IRON CLAD', score: 1, winner: false }, state: 3 }
          ] },
          { name: 'Semifinals', round: 2, sets: [
            { a: { name: 'FROST ESPORTS', score: 2 },                b: { name: 'EMBER GAMING', score: 2 }, state: 2 },
            { a: { name: 'VOID KINGS', score: 3, winner: true },     b: { name: 'STORM RIDERS', score: 2, winner: false }, state: 3 }
          ] }
        ],
        losers: [
          { name: 'Losers Round 1', round: -1, sets: [
            { a: { name: 'NEON WOLVES', score: 3, winner: true },    b: { name: 'APEX TITANS', score: 2, winner: false }, state: 3 },
            { a: { name: 'SOLAR FLARE', score: 1, winner: false },   b: { name: 'IRON CLAD', score: 3, winner: true }, state: 3 }
          ] },
          { name: 'Losers Final', round: -2, sets: [
            { a: { name: 'STORM RIDERS', score: 0 },                 b: { name: 'TBD', score: 0 }, state: 1 }
          ] }
        ],
        finals: [
          { name: 'Grand Final', round: 3, sets: [
            { a: { name: 'VOID KINGS', score: 0 },                   b: { name: 'TBD', score: 0 }, state: 1 }
          ] }
        ],
        // Pool-play demo (schedule / standings / head-to-head grid views + ?part= overrides).
        schedule: [
          { name: 'Round 1', round: 1, sets: [
            { a: { name: 'FROST ESPORTS', score: 3, winner: true }, b: { name: 'SOLAR FLARE', score: 1, winner: false }, state: 3 },
            { a: { name: 'EMBER GAMING', score: 3, winner: true },  b: { name: 'IRON CLAD', score: 0, winner: false }, state: 3 },
            { a: { name: 'VOID KINGS', score: 2, winner: false },   b: { name: 'STORM RIDERS', score: 3, winner: true }, state: 3 }
          ] },
          { name: 'Round 2', round: 2, sets: [
            { a: { name: 'FROST ESPORTS', score: 2 },               b: { name: 'EMBER GAMING', score: 2 }, state: 2 },
            { a: { name: 'STORM RIDERS', score: 3, winner: true },  b: { name: 'IRON CLAD', score: 1, winner: false }, state: 3 },
            { a: { name: 'VOID KINGS', score: 0 },                  b: { name: 'SOLAR FLARE', score: 0 }, state: 1 }
          ] },
          { name: 'Round 3', round: 3, sets: [
            { a: { name: 'FROST ESPORTS', score: 0 },               b: { name: 'STORM RIDERS', score: 0 }, state: 1 },
            { a: { name: 'EMBER GAMING', score: 0 },                b: { name: 'VOID KINGS', score: 0 }, state: 1 },
            { a: { name: 'SOLAR FLARE', score: 0 },                 b: { name: 'IRON CLAD', score: 0 }, state: 1 }
          ] }
        ],
        standings: [
          { placement: 1, name: 'STORM RIDERS', wins: 2, losses: 0, played: true,  setsPlayed: 2, setsTotal: 3, gameWins: 6, gameLosses: 3 },
          { placement: 2, name: 'FROST ESPORTS', wins: 1, losses: 0, played: true,  setsPlayed: 1, setsTotal: 3, gameWins: 3, gameLosses: 1 },
          { placement: 3, name: 'EMBER GAMING', wins: 1, losses: 0, played: true,  setsPlayed: 1, setsTotal: 3, gameWins: 3, gameLosses: 0 },
          { placement: 4, name: 'VOID KINGS', wins: 0, losses: 1, played: true,   setsPlayed: 1, setsTotal: 3, gameWins: 2, gameLosses: 3 },
          { placement: 5, name: 'SOLAR FLARE', wins: 0, losses: 1, played: true,  setsPlayed: 1, setsTotal: 3, gameWins: 1, gameLosses: 3 },
          { placement: 6, name: 'IRON CLAD', wins: 0, losses: 2, played: true,    setsPlayed: 2, setsTotal: 3, gameWins: 1, gameLosses: 6 }
        ],
        roster: ['STORM RIDERS', 'FROST ESPORTS', 'EMBER GAMING', 'VOID KINGS', 'SOLAR FLARE', 'IRON CLAD'],
        matrix: {
          teams: [
            { id: 't1', name: 'FROST ESPORTS' }, { id: 't2', name: 'EMBER GAMING' },
            { id: 't3', name: 'VOID KINGS' }, { id: 't4', name: 'STORM RIDERS' },
            { id: 't5', name: 'SOLAR FLARE' }, { id: 't6', name: 'IRON CLAD' }
          ],
          cells: {
            't1_t5': { aScore: 3, bScore: 1, winner: 'a', played: true }, 't5_t1': { aScore: 1, bScore: 3, winner: 'b', played: true },
            't2_t6': { aScore: 3, bScore: 0, winner: 'a', played: true }, 't6_t2': { aScore: 0, bScore: 3, winner: 'b', played: true },
            't3_t4': { aScore: 2, bScore: 3, winner: 'b', played: true }, 't4_t3': { aScore: 3, bScore: 2, winner: 'a', played: true },
            't4_t6': { aScore: 3, bScore: 1, winner: 'a', played: true }, 't6_t4': { aScore: 1, bScore: 3, winner: 'b', played: true }
          }
        }
      }
    };
  }

  function applyBrand(data) {
    const root = document.documentElement;
    root.dataset.theme = data.theme || 'default';
    // Brand kit colours first, then Settings font wins for typography.
    const brand = data.brand;
    if (brand) {
      if (brand.color)  root.style.setProperty('--accent', brand.color);
      if (brand.accent) root.style.setProperty('--accent-2', brand.accent);
    }
    // The Settings "Overlay Font" is the default; a font set on the live brand kit wins over it
    // (the kit editor's Font field, blank = the app font). The kit font used to be overridden
    // always, which made it a dead field.
    if (data.fontFamily) {
      root.style.setProperty('--main-font', `'${data.fontFamily}', sans-serif`);
    }
    if (brand && brand.font) root.style.setProperty('--main-font', `'${brand.font}', sans-serif`);
    refreshInk();
  }

  // "Ink" twins of the colour variables scenes print TEXT in. Brand and team colours are chosen as
  // fills, and a dark one (a navy kit, a black-and-gold team) is fine as a bar but unreadable as
  // type on the suite's near-black furniture — series scores, "BEST OF 7", eyebrow labels all
  // vanished on a navy kit. Each --x gets an --x-ink lifted just far enough to read (hue kept, see
  // liftForDark); scenes write `color: var(--x-ink, var(--x))`, and fills keep using --x so the
  // brand colour itself is never altered. The floor is the 3:1 large-text threshold against the
  // panel colour, which leaves the default palettes exactly as they were.
  const INK_VARS = ['--accent', '--accent-2', '--duo-accent', '--duo-accent2', '--team-a', '--team-b'];
  const _inkLast = {};
  function refreshInk() {
    const root = document.documentElement;
    let cs;
    try { cs = getComputedStyle(root); } catch (e) { return; }
    INK_VARS.forEach((name) => {
      const v = cs.getPropertyValue(name).trim();
      if (!v || _inkLast[name] === v) return;
      _inkLast[name] = v;
      root.style.setProperty(name + '-ink', SceneBase.liftForDark(v, 0.12));
    });
  }
  // Scenes set these variables from their own render — often late (winner.html re-tints --accent to
  // the champion's colour after its artwork loads) — so follow the root's inline style rather than
  // relying on being called at the right moment. refreshInk only writes when a SOURCE value changed,
  // so its own writes settle after one extra pass.
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(refreshInk).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
  }

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  const STANDALONE_CASTER_RE = /\/(casters|duorow|duorow-noscore|triorow|duosinglecam|singlecam|analystspecial|campip|talentbar|interview|quaddesk|quaddesk-noscore|spotlightdesk|vertical|vertical-casters|preshow)\.html$/i;
  const standaloneCasterScene = STANDALONE_CASTER_RE.test(global.location.pathname);
  // State keys a scene has claimed via SceneBase.trustVisibility() — never force-shown (see there).
  const _trustVisible = new Set();
  // Keys a scene has claimed via SceneBase.liveUpdates() — see there. Null = opted out (default).
  let _liveKeys = null;
  let _lastFull = null;

  // fitText: what was fitted, to re-fit once web fonts load (a fallback font measures differently)
  // (fonts.ready alone resolves before a page's web font has even been requested; loadingdone
  // fires each time a face arrives, so a name that "fit" in the fallback font is measured again)
  const _fitted = new Set(), _fitOpts = new WeakMap(), _groups = new Set();
  function _refitAll() {
    _fitted.forEach((el) => {
      if (!el.isConnected) { _fitted.delete(el); return; }
      delete el.dataset.fitKey; SceneBase.fitText(el, null, _fitOpts.get(el));
    });
    _groups.forEach((g) => { if (!g.every((e) => e.isConnected)) { _groups.delete(g); return; } SceneBase.fitGroup(g, null, true); });
  }
  if (global.document && document.fonts) {
    if (document.fonts.ready) document.fonts.ready.then(_refitAll);
    if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', _refitAll);
  }
  // A platform's bare round number as words (Challonge's negative rounds are the losers side)
  function roundText(r) {
    if (typeof r !== 'number') return r == null ? '' : String(r);
    return r < 0 ? 'Losers Round ' + (-r) : 'Round ' + r;
  }
  const SceneBase = {
    qp,
    standaloneCasterScene,
    /** Dedicated OBS caster scenes always render; visibility toggle is for layered overlays only. */
    casterStageVisible(casters) {
      if (PREVIEW || standaloneCasterScene) return true;
      return !!(casters && casters.visible);
    },
    /* ── Server-clock offset ────────────────────────────────────────────────
       The break countdown is an absolute epoch (breakScreen.endsAt) written by the server but
       evaluated by whichever machine is running this browser source. A second OBS box, a caster's
       laptop or a cloud browser whose clock is a few seconds (or minutes) off showed a countdown
       off by exactly that much — the classic "timer is desyncing". Sample /api/time and correct.
       Round-trip is halved out SNTP-style so the sample isn't biased by network latency. */
    _clockSkew: 0,
    async syncClock() {
      try {
        const t0 = Date.now();
        const r = await fetch(HTTP_BASE + '/api/time', { cache: 'no-store' });
        const t1 = Date.now();
        const { now } = await r.json();
        if (typeof now === 'number') this._clockSkew = now - (t0 + (t1 - t0) / 2);
      } catch (e) { /* keep whatever skew we had; a bad sample must not stop the clock */ }
    },
    /** Date.now() corrected to the SERVER's clock. Use this for anything comparing against an
        epoch the server authored (countdown targets, scheduled cuts) — never bare Date.now(). */
    now() { return Date.now() + this._clockSkew; },

    brandColor(data) {
      return (data && data.brand && data.brand.color) || cssVar('--accent', FALLBACK_ACCENT);
    },
    /** A player's name as a camera match key: case, spaces, dots, dashes, underscores, accents and a
        trailing "(note)" don't count, so a cam saved as "alpha 3" or "Soku(?)" finds the in-game
        "Alpha3" / "Soku". The panel (_pcamKey) uses the same rule. */
    camKey(s) {
      return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[\s_.\-]+/g, '');
    },
    /** The series format in words, from bestOf + seriesLabel ('ft' = first to N wins, else best of):
        seriesText(data) -> 'Best of 5' / 'First to 3'; seriesText(data, true) -> 'BO5' / 'FT3'.
        A single game reads 'Best of 1' / 'BO1' either way. */
    seriesText(data, short) {
      // Match ▸ Format: a points format reads as the race / match count (a stock format already
      // runs through bestOf: first to 10 stocks = FT10)
      const mf = data && data.matchFormatMeta && data.matchFormatMeta.current;
      if (mf && mf.kind === 'points') {
        const br = data.br || {};
        const n = (br.format && br.format.matches) || 0;
        const played = new Set((br.results || []).map((r) => r.match)).size;
        const cur = Math.max(1, n ? Math.min(n, played + 1) : played + 1);
        return short ? 'R' + cur + (n ? '/' + n : '') : 'Race ' + cur + (n ? ' of ' + n : '');
      }
      const bo = SceneBase.bestOf(data, 1);
      const ft = !!data && data.seriesLabel === 'ft' && bo > 1;
      const n = ft ? SceneBase.winsNeeded(bo) : bo;
      return short ? (ft ? 'FT' : 'BO') + n : (ft ? 'First to ' : 'Best of ') + n;
    },
    /** The series length, a whole number 1-99 (Best of 10 is real; First to N is Bo 2N-1). */
    bestOf(data, fallback) {
      const n = Math.trunc(Number(data && typeof data === 'object' ? data.bestOf : data));
      return n >= 1 ? Math.min(99, n) : (fallback || 5);
    },
    /** Wins that take the series: floor(bo / 2) + 1, so Bo10 needs 6 (Math.ceil(bo / 2) said 5). */
    winsNeeded(bo) {
      return Math.floor(SceneBase.bestOf(bo, 5) / 2) + 1;
    },
    /** Where the series stands: { done, winner: 'blue' | 'orange' | null, draw } — an even Best of
        that finishes level (5-5 in a Bo10) is a draw. */
    seriesResult(a, b, bo, draws) {
      bo = SceneBase.bestOf(bo, 5);
      const need = SceneBase.winsNeeded(bo), wa = Math.max(0, Number(a) || 0), wb = Math.max(0, Number(b) || 0);
      if (wa >= need && wa > wb) return { done: true, winner: 'blue', draw: false };
      if (wb >= need && wb > wa) return { done: true, winner: 'orange', draw: false };
      if (wa + wb + Math.max(0, Number(draws) || 0) >= bo) {
        return wa === wb ? { done: true, winner: null, draw: true } : { done: true, winner: wa > wb ? 'blue' : 'orange', draw: false };
      }
      return { done: false, winner: null, draw: false };
    },
    /** Past this many pips a per-game / per-win pip row reads as a compact '3 – 2 (BO10)' instead. */
    PIP_MAX: 7,
    /** Compact series text for long series: '3 – 2 (BO10)'. */
    seriesCompact(a, b, data) {
      return (Number(a) || 0) + ' – ' + (Number(b) || 0) + ' (' + SceneBase.seriesText(data, true) + ')';
    },
    /** Series pips for any length. Up to `max` wins needed (7, or 13 where the overlay has slim
        pips) the overlay draws its own dots; a longer series (a crew battle, first to 25) would run
        off the graphic, so the pip row shows the count instead ("4/10"). Call at the top of a pip renderer: if it returns true, stop. */
    pipsCompact(container, won, needed, max) {
      if (!container || !(needed > (max || 7))) return false;
      container.innerHTML = '<span class="sb-pip-count" style="font:inherit;font-weight:800;font-size:14px;line-height:1;letter-spacing:.06em;white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--pip-count-color,rgba(255,255,255,.9));text-shadow:0 1px 2px rgba(0,0,0,.5);">'
        + Math.max(0, Number(won) || 0) + '/' + needed + '</span>';
      return true;
    },
    brandAccent(data) {
      return (data && data.brand && data.brand.accent) || cssVar('--accent-2', FALLBACK_ACCENT2);
    },
    /** The platform the loaded event comes from ('startgg' when none is loaded). */
    eventPlatform(data) {
      const p = data && data.activeEvent && data.activeEvent.platform;
      return (p === 'challonge' || p === 'nxgen' || p === 'faceit' || p === 'challengermode') ? p : 'startgg';
    },
    /** The loaded event's match queue, whatever platform it comes from, in start.gg's shape
        (setId, round text, teamA/B, logoA/B, state 1 to play / 2 live / 3 done). Boards that read
        start.gg's queue only were empty on Challonge, FACEIT, NXGEN and Challengermode events. */
    eventQueue(data) {
      const p = SceneBase.eventPlatform(data);
      if (p === 'startgg') return ((data && data.startgg) || {}).queue || [];
      return (((data || {})[p] || {}).queue || []).map((m) => {
        const done = m.state === 3 || m.state === 'complete' || m.status === 'done' || m.status === 'final';
        // Challonge's 'open' (its `live`) is "ready to play"; underway_at says it is being played
        const live = !done && (m.state === 2 || !!m.underway || (!!m.live && p !== 'challonge'));
        return Object.assign({}, m, { setId: m.setId != null ? m.setId : m.matchId, round: roundText(m.round), state: done ? 3 : live ? 2 : 1, live });
      });
    },
    /** The loaded event's live + finished match feed (start.gg's matchFeed shape: status 'live' / 'done'). */
    eventFeed(data) {
      const p = SceneBase.eventPlatform(data);
      if (p === 'startgg') return ((data && data.startgg) || {}).matchFeed || [];
      return (((data || {})[p] || {}).matchFeed || []).map((m) => Object.assign({}, m, {
        setId: m.setId != null ? m.setId : m.matchId, round: roundText(m.round),
        status: m.status === 'final' || m.status === 'completed' ? 'done' : m.status }));
    },
    brandLogo(data) {
      return (data && data.brand && data.brand.logo) || null;
    },
    /** Lift a colour until it reads against a DARK panel, preserving hue and saturation.
        Scenes with near-black furniture (the countdown bar, the replay desk) paint accent-coloured
        fills and kicker text; a dark brand kit made those vanish into the background. Scaling in
        LINEAR light rather than blending toward white is what keeps the brand identity — mixing
        white turns a deep purple into pale mauve, scaling turns it into a vivid purple.
        Returns the colour unchanged when it's already bright enough. */
    liftForDark(color, minLum) {
      const floor = (minLum == null) ? 0.20 : minLum;
      const c = String(color == null ? '' : color).trim();
      let r, g, b, m;
      if ((m = c.match(/^#([0-9a-f]{3})$/i))) { r = parseInt(m[1][0] + m[1][0], 16); g = parseInt(m[1][1] + m[1][1], 16); b = parseInt(m[1][2] + m[1][2], 16); }
      else if ((m = c.match(/^#([0-9a-f]{6})$/i))) { r = parseInt(m[1].slice(0, 2), 16); g = parseInt(m[1].slice(2, 4), 16); b = parseInt(m[1].slice(4, 6), 16); }
      else if ((m = c.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i))) { r = +m[1]; g = +m[2]; b = +m[3]; }
      else return c;
      const toLin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      const toSrgb = (v) => {
        v = Math.min(1, Math.max(0, v));
        const s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
        return Math.round(s * 255);
      };
      const lr = toLin(r), lg = toLin(g), lb = toLin(b);
      const lum = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
      if (lum >= floor) return c;
      if (lum < 0.0008) return '#8b93a8';       // black/near-black has no hue to preserve
      const k = floor / lum;
      return 'rgb(' + toSrgb(lr * k) + ',' + toSrgb(lg * k) + ',' + toSrgb(lb * k) + ')';
    },
    /** Text colour that stays legible ON a filled brand colour. A white/pastel kit used to put
        white text on a white pill (invisible on air); anything mid-to-dark keeps white text, so
        the default palettes look exactly as before. Accepts #rgb, #rrggbb or rgb()/rgba(). */
    onColor(color, dark, light) {
      const c = String(color == null ? '' : color).trim();
      let r = 0, g = 0, b = 0;
      let m = c.match(/^#([0-9a-f]{3})$/i);
      if (m) { r = parseInt(m[1][0] + m[1][0], 16); g = parseInt(m[1][1] + m[1][1], 16); b = parseInt(m[1][2] + m[1][2], 16); }
      else if ((m = c.match(/^#([0-9a-f]{6})$/i))) { r = parseInt(m[1].slice(0, 2), 16); g = parseInt(m[1].slice(2, 4), 16); b = parseInt(m[1].slice(4, 6), 16); }
      else if ((m = c.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i))) { r = +m[1]; g = +m[2]; b = +m[3]; }
      else return light || '#fff';
      const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      return lum > 0.45 ? (dark || '#04121f') : (light || '#fff');
    },
    // Resolve one of the configured RL-style team slots into a normalised shape.
    /** Desk display name: the gamertag/handle by default (casters.nameMode 'gamertag'),
        the crew profile's real name only when the producer switches nameMode to 'name'.
        Applied here centrally so every desk scene inherits it; the original name stays
        available as .fullName for scenes that want both lines. */
    _casterDisplay(casters, c) {
      if (!c) return c;
      const mode = (casters && casters.nameMode) === 'name' ? 'name' : 'gamertag';
      // ONLY the crew gamertag qualifies as a display name — `handle` is the @social
      // username in the caster-card UIs and must never become the on-air first name.
      // No crew gamertag → keep the profile name.
      const tag = (c.gamertag || '').toString().replace(/^@/, '').trim();
      if (mode === 'gamertag' && tag) return Object.assign({}, c, { name: tag, fullName: c.name || '' });
      return c;
    },
    /** Resolve caster assigned to desk slot 1–4 (falls back to list order). */
    casterBySlot(casters, slot) {
      const list = (casters && Array.isArray(casters.list)) ? casters.list : [];
      const n = Number(slot);
      if (!n || n < 1) return null;
      const hit = list.find(c => c && Number(c.slot) === n);
      if (hit) return this._casterDisplay(casters, hit);
      // Positional fallback ONLY for legacy lists where NO caster carries an explicit slot.
      // Once any caster is slotted, resolution is strict so slot 2's caster never bleeds into
      // slot 1 (and an unassigned slot stays empty rather than borrowing the wrong feed).
      const anySlotted = list.some(c => c && Number(c.slot) >= 1);
      if (anySlotted) return null;
      return this._casterDisplay(casters, list[n - 1] || null);
    },
    castersBySlots(casters, count) {
      const out = [];
      for (let i = 1; i <= count; i++) out.push(this.casterBySlot(casters, i));
      return out;
    },
    socialPlatformClass(platform) {
      const p = (platform || 'none').toString().toLowerCase();
      if (p === 'x' || p === 'twitter') return 'x-twitter';
      if (p === 'twitch') return 'twitch';
      if (p === 'youtube') return 'youtube';
      if (p === 'instagram') return 'instagram';
      if (p === 'tiktok') return 'tiktok';
      if (p === 'discord') return 'discord';
      if (p === 'facebook') return 'facebook';
      if (p === 'kick') return 'kick';
      if (p === 'other') return 'link';
      return '';
    },
    formatCasterHandle(caster) {
      // The @-line prefers the dedicated social username (crew socialHandle); the gamertag
      // (`handle`) is only the fallback — the two often differ (gamertag "Jonzey", socials
      // "@ItzJonzey") and the gamertag is already the display name in nameMode 'gamertag'.
      const handle = ((caster && (caster.socialHandle || caster.handle)) || '').toString().trim();
      if (!handle) return '';
      const social = ((caster && caster.social) || 'none').toString().toLowerCase();
      if (social === 'x' && !handle.startsWith('@')) return '@' + handle.replace(/^@/, '');
      return handle;
    },
    /** True when the URL is a built-in game mark (dark on light — needs invert on overlays). */
    isDefaultGameLogo(src) {
      if (!src) return true;
      const s = src.toString();
      return /\/assets\/rl\.png(\?|$)/i.test(s)
        || /\/assets\/games\/[^/]+\.(svg|png)(\?|$)/i.test(s);
    },
    applyTeamLogo(img, src, fallback) {
      if (!img) return;
      const fb = (fallback || '/assets/rl.png').toString().trim();
      const custom = (src || '').toString().trim();
      const url = custom || fb;
      img.src = url;
      img.style.display = '';
      img.classList.toggle('logo-on-dark', !custom || this.isDefaultGameLogo(url));
    },
    /** Head-to-head titles (Smash SINGLES, the FGC games, EA FC) enter one PLAYER per side — the
        "team" record is just that entrant, so a name plate reading the team name prints the entry
        ("RIP TWO-EM, YOU WILL BE MISSED") where the broadcast needs the competitor. Returns
        { name, sub } for those games — the gamertag, with their org/team for the second line — and
        null for squad games so every other scene keeps its team name untouched.
        Smash runs three ways: a crew battle IS a team event (null), doubles prints the PAIR, and
        singles collapses to the one player. */
    /* Role icon for a player role string ('' when the game/role has none). A producer-uploaded icon
       (state.gameConfigs[game].roleIcons, from Custom content) wins over the bundled one. Bundled
       icons are white-on-transparent SVGs, so they sit on any dark plate without recolouring. */
    roleIcon(game, role, data) {
      const key = String(role || '').trim().toLowerCase();
      const cfg = data && data.gameConfigs && data.gameConfigs[game];
      if (cfg && cfg.roleIcons && cfg.roleIcons[key]) return cfg.roleIcons[key];
      const set = { overwatch: { tank: 'tank', dps: 'damage', damage: 'damage', support: 'support' } }[game];
      const file = set && set[key];
      return file ? '/assets/' + game + '/roles/' + file + '.svg' : '';
    },
    /* A character added or overridden through Custom content, matched by name → { image, role }
       (null when there is none). Overlays check this before their bundled portrait path so a
       producer-added hero shows without an app update. */
    customCharacter(data, game, name) {
      const cfg = data && data.gameConfigs && data.gameConfigs[game];
      const key = String(name || '').trim().toLowerCase();
      if (!key || !cfg || !Array.isArray(cfg.characters)) return null;
      return cfg.characters.find((c) => c && String(c.name || '').toLowerCase() === key) || null;
    },
    /* Overwatch hero name → portrait id (assets/overwatch/heroes/<id>.png), '' for no name. Names
       arrive as the display name ("D.Va", "Lúcio", "Soldier: 76") or as Overwolf's run-together
       caps ("SOLDIER76", "JUNKERQUEEN"), so both are matched on letters and digits alone. A name
       not in OW_HERO_IDS still gets the display-name slug, so a new hero only needs its portrait. */
    owHeroSlug(name) {
      const s = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
      if (!s) return '';
      const known = OW_HERO_BY_KEY[s.replace(/[^a-z0-9]/g, '')];
      if (known) return known;
      return s.replace(/[.']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    },

    soloIdentity(data, side, team) {
      const g = data && data.games && data.activeGame && data.games[data.activeGame];
      if (!g || g.format !== '1v1') return null;
      // Brawlhalla carries rosterSize 2 (the doubles PAIR) but is a head-to-head game either way:
      // which format is live is state.brawlhalla.mode, not something the registry can say. Without
      // this it failed the rosterSize gate and every 1v1 Brawlhalla name plate came up blank.
      const bhMode = data.activeGame === 'brawlhalla'
        ? (((data.brawlhalla && data.brawlhalla.mode) === '2v2') ? '2v2' : '1v1')
        : '';
      if ((Number(g.rosterSize) || 1) > 1 && !bhMode) return null;
      if (data.activeGame === 'smash' && data.smash && data.smash.mode === 'team') return null;
      const str = (v) => (v == null ? '' : String(v)).trim();
      const roster = (team && Array.isArray(team.players)) ? team.players : [];
      // Smash DOUBLES: the competitors are the PAIR - print both tags ("DDOG / PIGGY"), with the
      // team's own name on the second line when it is a real name rather than the two tags again.
      // A PAIR (Smash doubles / Brawlhalla 2v2): the competitors are both players, so print both.
      if ((data.activeGame === 'smash' && data.smash && data.smash.mode === 'doubles') || bhMode === '2v2') {
        const tags = roster.slice(0, 2).map((x) => str(x && (x.gamertag || x.name))).filter(Boolean);
        if (tags.length < 2) return null;   // only one player known - fall back to the team name
        const name = tags.join(' / ');
        const tn = str(team && team.name);
        const same = tn.toLowerCase().replace(/[^a-z0-9]/g, '') === tags.join('').toLowerCase().replace(/[^a-z0-9]/g, '');
        return { name, sub: same ? '' : tn };
      }
      const activeId = (data.activePlayer && data.activePlayer[side]) || '';
      // activePlayer picks the competitor within a multi-entrant record; a stale id falls to the first.
      let p = activeId ? roster.find((x) => x && String(x.id) === String(activeId)) : null;
      if (!p) p = roster[0] || null;
      const name = str(p && (p.gamertag || p.name));
      if (!name) return null;   // no roster on the side — the team name is all we have
      // The org line. start.gg stores it as the player's PREFIX ("MVG") while the entrant name is
      // the two mashed together ("MVG | Zain"), so prefer the prefix, then the resolved team org,
      // and only then the team name with the "PREFIX | TAG" half that repeats the gamertag stripped.
      let sub = str(p && p.prefix) || str(team && team.org);
      if (!sub) {
        const cut = str(team && team.name).split(/\s*[|\uFF5C]\s*/).filter(Boolean);
        sub = cut.length > 1 ? (cut.filter((x) => x.toLowerCase() !== name.toLowerCase())[0] || '') : (cut[0] || '');
      }
      if (sub.toLowerCase() === name.toLowerCase()) sub = '';
      return { name, sub };
    },
    /** Fill a scoreboard name plate from a teamSide() result. On head-to-head games it prints the
        competitor's gamertag with their org underneath (see soloIdentity); everywhere else it is
        the plain team name it always was. Shared so all ten camera scenes stay identical. */
    /** Shrink a one-line text box until it fits, 1px at a time down to a floor (60% of its CSS size,
        never under 12px), then let its own ellipsis take the rest. Long team / event names used to
        go straight to "UNIVERSITY OF CO..." in boxes that had room at a smaller size.
          fitText(el)              re-fit the text it holds
          fitText(el, 'TEXT')      set the text, then fit
          opts.floor (0-1) / opts.min (px): the smallest size; opts.measure: the box that overflows
          (a child that keeps its own ellipsis), while the font size is set on el.
        Integer px steps, so font-tune.js can still even out the capitals. */
    fitText(el, text, opts) {
      if (!el) return;
      opts = opts || {};
      if (text != null) { const t = String(text); if (el.textContent !== t) el.textContent = t; }
      const box = opts.measure || el;
      if (!box.clientWidth) return;                     // not laid out (hidden): fit when shown
      const key = el.textContent + '|' + box.clientWidth + '|' + (opts.floor || '') + '|' + (opts.min || '');
      if (el.dataset.fitKey === key) return;
      el.style.fontSize = '';
      const base = parseFloat(getComputedStyle(el).fontSize) || 16;
      const min = opts.min || Math.max(12, Math.round(base * (opts.floor || 0.6)));
      // headroom for font-tune.js, which may then raise the size up to 1.5px to even the capitals
      // (tried at that size: scrollWidth never reads below the box width, so it can't be scaled)
      const over = (s) => { el.style.fontSize = (s + 1.5) + 'px'; const o = box.scrollWidth > box.clientWidth + 1; el.style.fontSize = s + 'px'; return o; };
      let size = Math.round(base), guard = 0;
      if (!over(size)) { el.style.fontSize = ''; size = 0; }   // fits as designed: keep the CSS size
      while (size && over(size) && size > min && guard++ < 80) { size -= 1; el.style.fontSize = size + 'px'; }
      el.dataset.fitKey = el.textContent + '|' + box.clientWidth + '|' + (opts.floor || '') + '|' + (opts.min || '');
      _fitted.add(el); _fitOpts.set(el, opts);
    },
    /** fitText both team names, then give both the smaller size so the two sides match. */
    fitPair(a, textA, b, textB, opts) {
      if (a && textA != null && a.textContent !== String(textA)) a.textContent = String(textA);
      if (b && textB != null && b.textContent !== String(textB)) b.textContent = String(textB);
      SceneBase.fitGroup([a, b].filter(Boolean), opts);
    },
    /** fitText a set of names that sit side by side or in a list, then give them all the smallest
        size, so one long name doesn't leave its row at a different size from the rest. */
    fitGroup(els, opts, again) {
      const list = Array.from(els || []).filter(Boolean);
      if (!list.length) return;
      const sig = list.map((e) => e.textContent + '|' + e.clientWidth).join('\u0001');
      if (!again && list[0].dataset.groupKey === sig) return;
      list.forEach((e) => { delete e.dataset.fitKey; SceneBase.fitText(e, null, opts); });
      const shown = list.filter((e) => e.clientWidth);
      if (shown.length > 1) {
        const small = Math.min.apply(null, shown.map((e) => parseFloat(getComputedStyle(e).fontSize)));
        shown.forEach((e) => { if (parseFloat(getComputedStyle(e).fontSize) !== small) e.style.fontSize = small + 'px'; });
      }
      list[0].dataset.groupKey = sig;
      if (!again) { _groups.forEach((g) => { if (g[0] === list[0]) _groups.delete(g); }); _groups.add(list); }
    },
    /** Scale a row (sponsor logos) down until it fits its container's width; re-checked as images
        load. A dozen sponsors in one centred row ran off both screen edges. */
    fitRow(row, container, origin) {
      if (!row) return;
      const box = container || row.parentElement;
      const apply = () => {
        row.style.transform = '';
        const cs = box ? getComputedStyle(box) : null;
        const need = row.scrollWidth, room = box ? box.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) : 0;
        if (!need || !room) return;
        row.style.transformOrigin = origin || 'center center';
        if (need > room) row.style.transform = 'scale(' + (room / need).toFixed(3) + ')';
      };
      apply();
      row.querySelectorAll('img').forEach((img) => { if (!img.complete) img.addEventListener('load', apply, { once: true }); });
    },
    applyNamePlate(node, team, fallback) {
      if (!node) return;
      const main = ((team && (team.soloName || team.name)) || fallback || '').toString().toUpperCase();
      const sub = ((team && team.soloSub) || '').toString().toUpperCase();
      node.textContent = '';
      const m = document.createElement('span');
      m.className = 'plate-main';
      m.textContent = main;
      node.appendChild(m);
      if (sub) {
        const s = document.createElement('span');
        s.className = 'plate-sub';
        s.textContent = sub;
        node.appendChild(s);
      }
      node.classList.toggle('has-sub', !!sub);
      // a long name shrinks to fit before it ellipsizes (both lines scale: the sub line is em-sized)
      SceneBase.fitText(node, null, { measure: sub ? m : node });
    },
    teamSide(data, side) {
      const t = (data && data.teams && data.teams[side]) || {};
      // Fall back to the active game's logo when the team has no custom logo.
      const g = data && data.games && data.activeGame && data.games[data.activeGame];
      const gLogo = g && g.logo ? `/assets/${g.logo}` : '/assets/rl.png';
      const customLogo = (t.logo || '').toString().trim();
      const logo = customLogo || gLogo;
      const solo = this.soloIdentity(data, side, t);
      return {
        name: t.name || (side === 'orange' ? 'ORANGE' : 'BLUE'),
        // Head-to-head games: the competitor's gamertag + their org, for scenes that print a plate.
        soloName: solo ? solo.name : '',
        soloSub: solo ? solo.sub : '',
        logo,
        customLogo,
        // Short tag set on Match > Teams (or banked in the library); '' = derive initials locally.
        abbr: (t.abbr || '').toString().trim(),
        logoOnDark: !customLogo || this.isDefaultGameLogo(logo),
        color: t.color || (side === 'orange' ? FALLBACK_ACCENT2 : FALLBACK_ACCENT),
        players: Array.isArray(t.players) ? t.players : [],
        score: (data && data.game) ? (side === 'orange' ? data.game.orangeScore : data.game.blueScore) : 0,
        series: (data && data.series) ? (data.series[side] || 0) : 0
      };
    },
    /** Delegates to the injected scene-bg.js so one implementation owns #scene-bg-wash. Kept as a
        SceneBase method because scenes and older overrides call it directly. */
    applyBg(bg) {
      if (global.SceneBg) global.SceneBg.apply(bg);
    },
    preview: PREVIEW,
    standalone: !PREVIEW && (typeof window !== 'undefined') && (window.parent === window),
    demoState,
    /** Opt a state key OUT of the standalone/preview "force visible" rule below, so the scene sees
        the producer's REAL show/hide. For furniture scenes (a desk, a bar) that merely BORROW a
        triggered graphic's state — e.g. the break timer printed as one segment of a footer — the
        force made Hide a no-op: the scene is a standalone source, so visible was rewritten to true
        on every tick and the clock kept ticking after the producer took the countdown down.
        Call before connect(): SceneBase.trustVisibility('breakScreen'). */
    trustVisibility(...keys) { keys.flat().forEach((k) => k && _trustVisible.add(k)); return this; },
    /* Re-render on the LIVE tick, not just on full_state.
       The RL Stats API path broadcasts a PARTIAL `state_update` ({game, players, spectatedPlayer,
       facecams}) on every packet and only sends a full_state on producer-level changes — so a scene
       that renders live per-player numbers from full_state alone sits frozen through an entire game.
       Opt in with the keys you need merged, before connect():
         SceneBase.liveUpdates('players', 'game')
       Each named key present on a state_update is merged into the last full payload and the scene
       re-renders. Deliberately opt-in: every existing scene keeps full_state-only behaviour. */
    liveUpdates(...keys) { _liveKeys = new Set(keys.flat().filter(Boolean)); return this; },
    connect(onState) {
      this.syncClock();
      if (!this._clockTimer) this._clockTimer = setInterval(() => this.syncClock(), 5 * 60 * 1000);
      // Standalone: scene is the top-level frame, not embedded inside gfx.html's iframe system.
      // Standalone sources added directly to OBS always show their content — they don't participate
      // in the on-demand trigger/switch system (that's gfx.html's job).
      const standalone = !PREVIEW && (global.parent === global);

      // Preview: render sample data immediately (live WS data, if any, overrides it).
      let _pwBadge = null;
      if (PREVIEW) {
        document.documentElement.classList.add('preview');
        // Safety net: if a ?preview=1 URL ever ends up pasted into a real OBS Browser Source
        // (e.g. copied from the control panel's "Preview" button instead of "Copy"/"Open"), this
        // makes it obvious on sight instead of silently airing fabricated team names as if real.
        _pwBadge = document.createElement('div');
        _pwBadge.textContent = 'PREVIEW — SAMPLE DATA';
        // Inside the panel the 1920px page is scaled to a few hundred px wide, so a 13px badge
        // shrank to an unreadable ~2px: draw it big when embedded. (UX-51)
        const _pwEmbedded = global.parent !== global;
        _pwBadge.style.cssText = 'position:fixed;top:10px;left:10px;z-index:999999;font:800 ' + (_pwEmbedded ? '44px/1.1' : '13px/1') + ' ui-monospace,monospace;'
          + 'letter-spacing:.08em;color:#0b0d12;background:#ffcc00;padding:5px 10px;border-radius:5px;'
          + 'box-shadow:0 2px 10px rgba(0,0,0,.5);pointer-events:none;';
        const _mountBadge = () => { const p = document.body || document.documentElement; if (p) p.appendChild(_pwBadge); };
        if (document.body) _mountBadge(); else document.addEventListener('DOMContentLoaded', _mountBadge);
        const demo = demoState();
        applyBrand(demo);
        try { onState(demo); } catch (e) { console.error('[scene] preview render error', e); }
        refreshInk();
      }

      // NOTE: standalone sources used to render demoState() immediately here too ("so the scene is
      // never invisible while WS connects") — removed. That meant EVERY real OBS Browser Source
      // (i.e. every scene in actual production use, not just ?preview=1) briefly showed fake teams
      // ("FROST ESPORTS"/"EMBER GAMING") on load, and indefinitely if the :3001 WS never connected
      // (server not started yet, wrong host/IP, port blocked). A scene's own empty state while it
      // waits half a second for WS to connect is correct; fabricated data pretending to be real
      // never is. Preview mode (?preview=1, explicit opt-in above) is unaffected.

      let ws;
      // The server omits the heavy brand/banner blobs (base64 sponsor/banner images) from most
      // broadcasts and only re-sends them when they change — backfill from the last full payload
      // so every render still has them.
      const _cache = {};
      const BACKFILL_KEYS = ['brand', 'banner', 'mainBanner', 'brandKits', 'bracket', 'replay', 'playerProfiles', 'savedTeams'];
      // The bridge (:3001) requires a token on every connection (server.js getOrCreateWsToken/
      // verifyClient) — fetched once from the HTTP API this page was itself loaded from (same
      // trust boundary as the overlay HTML/CSS) and cached for reconnects.
      let _wsToken = null;
      // Reconnect delay: 800ms, growing to 5s while the app stays down (a restarting app was hit by
      // every source every 800ms), back to 800ms once connected. Jitter spreads many sources apart.
      let _retryMs = 800;
      const retry = () => {
        const wait = _retryMs + Math.round(Math.random() * 300);
        _retryMs = Math.min(5000, Math.round(_retryMs * 1.6));
        setTimeout(() => { open().catch(retry); }, wait);
      };
      const open = async () => {
        if (!_wsToken) {
          // Deadline on the token fetch: a stalled app must not stall reconnection forever.
          let ac = null, t = null;
          try {
            ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
            if (ac) t = setTimeout(() => ac.abort(), 4000);
            const r = await fetch(HTTP_BASE + '/api/ws-token', ac ? { signal: ac.signal } : undefined);
            const j = await r.json();
            _wsToken = j.token || '';
          } catch (e) { _wsToken = ''; }
          finally { if (t) clearTimeout(t); }
        }
        ws = new WebSocket(WS_URL + (_wsToken ? ('?token=' + encodeURIComponent(_wsToken)) : ''));
        ws.onopen = () => {
          _retryMs = 800;
          // Identify as a live overlay browser source (feeds the pre-flight "overlays reachable" check).
          try { ws.send(JSON.stringify({ type: 'register', role: 'overlay', page: global.location.pathname })); } catch (e) {}
          ws.send(JSON.stringify({ type: 'request_state' }));
          _holeSig = '';   // a (re)connected app has not heard where the holes are
          // Re-sample the server clock on every (re)connect — a machine that slept, or one whose
          // clock drifts, would otherwise keep an hours-old skew for the rest of the broadcast.
          this.syncClock();
        };
        ws.onmessage = ({ data }) => handleFrame(data);
        // A refused handshake can mean a stale token (the app regenerated it): fetch a fresh one.
        let _opened = false;
        const _onopen = ws.onopen;
        ws.onopen = (ev) => { _opened = true; _onopen(ev); };
        ws.onclose = () => { if (!_opened) _wsToken = null; retry(); };
        ws.onerror = () => { try { ws.close(); } catch {} };
      };
      // Frames-only desk overlays (?cams=off) tell the app where their camera holes are, so the
      // cameras the app framed in OBS (backend/obs-show-suite.js reframeFromHoles) stay on them when
      // the layout moves: a seat filled or emptied, a Presented-by sponsor shown, a tagline added.
      // Only the real OBS source reports: never a preview or an embedded copy (demo data, other size).
      const _q = new URLSearchParams(global.location.search);
      const HOLE_REPORT = _q.get('cams') === 'off' && !_q.has('preview') && global.top === global;
      let _holeSig = '', _holeTimer = null;
      const reportHoles = () => {
        if (!HOLE_REPORT || _holeTimer) return;
        _holeTimer = setTimeout(() => {
          _holeTimer = null;
          if (!ws || ws.readyState !== 1) return;
          const holes = {};
          document.querySelectorAll('.cam-hole[id], .sp-cam-hole[id], .sp-player-hole[id]').forEach((h) => {
            const r = h.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) holes[h.id] = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
          });
          const sig = JSON.stringify(holes) + '|' + global.innerWidth + 'x' + global.innerHeight;
          if (sig === _holeSig) return;
          _holeSig = sig;
          try { ws.send(JSON.stringify({ type: 'desk_holes', data: { page: global.location.pathname, holes, vw: global.innerWidth, vh: global.innerHeight } })); } catch (e) {}
        }, 150);
      };
      if (HOLE_REPORT) setInterval(reportHoles, 3000);   // fonts / images settling after a render
      const handleFrame = (data) => {
          let msg;
          try { msg = JSON.parse(data); } catch { return; }
          // Overlay code changed on disk (or a producer hit "Reload OBS"). Reloading blanks the
          // browser source, which is jarring mid-broadcast — so keep it SMOOTH and SCOPED:
          //  • no file list (explicit "reload everything" button/editor) → hard reload.
          //  • a change to some OTHER overlay's file → ignore (don't blank this source).
          //  • a pure .css change to a stylesheet this page links → hot-swap it in place, no reload.
          //  • an .html / .js change affecting this page → reload (its code must re-execute).
          // Data/name edits never take this path at all — they arrive as `full_state` and
          // re-render in place, so updating a name is always seamless.
          if (msg.type === 'reload_overlays') {
            const files = Array.isArray(msg.files)
              ? msg.files.map((f) => String(f).replace(/\\/g, '/').toLowerCase().split('/').pop()).filter(Boolean)
              : null;
            if (!files || !files.length) { try { location.reload(); } catch (e) {} return; }
            const page = (location.pathname.split('/').pop() || '').toLowerCase();
            const relevant = files.filter((f) => f === 'scene-base.js' || f === 'scene.css' || f === page);
            if (!relevant.length) return;                          // change to a different overlay — leave this one alone
            if (relevant.every((f) => f.endsWith('.css'))) {       // stylesheet-only → hot-swap, no blank frame
              const bust = '?r=' + Date.now();
              document.querySelectorAll('link[rel="stylesheet"]').forEach((lnk) => {
                const href = lnk.getAttribute('href') || '';
                const base = href.split('?')[0].split('/').pop().toLowerCase();
                if (relevant.indexOf(base) === -1) return;
                const clone = lnk.cloneNode(false);
                clone.setAttribute('href', href.split('?')[0] + bust);
                clone.addEventListener('load', () => setTimeout(() => { try { lnk.remove(); } catch (e) {} }, 60));
                lnk.parentNode.insertBefore(clone, lnk.nextSibling);
              });
              return;
            }
            try { location.reload(); } catch (e) {}
            return;
          }
          if (msg.type === 'full_state') {
            for (const k of BACKFILL_KEYS) {
              if (k in msg.data) _cache[k] = msg.data[k];
              else if (k in _cache) msg.data[k] = _cache[k];
            }
            // Preview + standalone both force visibility flags on so the scene always renders
            // its content regardless of the on-air trigger state.
            if (PREVIEW || standalone) {
              const d = msg.data;
              const forceVisible = (obj) => obj && typeof obj === 'object' ? { ...obj, visible: true } : obj;
              ['breakScreen', 'winner', 'intro', 'veto', 'casters', 'ticker', 'owMatch', 'upcoming', 'spotlight', 'watchlist', 'draft', 'bracket', 'standings'].forEach((k) => {
                if (d[k] && !_trustVisible.has(k)) d[k] = forceVisible(d[k]);
              });
            }
            applyBrand(msg.data);
            // sceneBg is applied by the injected scene-bg.js, which observes this same socket for
            // every overlay (not just the ones loading this file) — nothing to do here.
            _lastFull = msg.data;
            // Preview: real data has replaced the sample. Say so on the badge, and tell the panel
            // so its caption stops saying "sample teams". (UX-51)
            if (_pwBadge && !_pwBadge.dataset.live) {
              _pwBadge.dataset.live = '1';
              _pwBadge.textContent = 'PREVIEW';
              try { global.parent.postMessage({ type: 'ne-preview', live: true }, '*'); } catch (e) {}
            }
            try { onState(msg.data); } catch (e) { console.error('[scene] render error', e); }
            refreshInk();
            reportHoles();
          } else if (msg.type === 'state_update' && _liveKeys && _lastFull && msg.data) {
            // Partial live tick — merge only the keys this scene asked for, then re-render off the
            // last full payload so brand/teams/settings are all still present.
            let touched = false;
            _liveKeys.forEach((k) => { if (k in msg.data) { _lastFull[k] = msg.data[k]; touched = true; } });
            if (touched) { try { onState(_lastFull); } catch (e) { console.error('[scene] live render error', e); } refreshInk(); reportHoles(); }
          }
      };
      // Inside a wrapper source that shares its socket (gfx.html sets data-ne-bridge and exposes
      // window.__neBridge): ride that ONE socket instead of opening another. The wrapper's socket
      // already restores images (sticky-logos.js) and its frames reach us as raw strings, so each page
      // parses its own copy. scene-bg.js only watches sockets a page opens itself, so it is fed here.
      const bridgeParent = (() => {
        try {
          if (global.parent === global) return null;
          const pd = global.parent.document;
          return pd && pd.documentElement && pd.documentElement.getAttribute('data-ne-bridge') === '1' ? global.parent : null;
        } catch (e) { return null; }   // cross-origin parent: not ours
      })();
      const viaBridge = (bridge) => {
        // Unsubscribe when this page goes away (a reload_overlays reload, "Reload OBS"), or its
        // handler stays in the wrapper's list, parsing every frame into a detached page.
        const unsub = bridge.subscribe((kind, data) => {
          if (kind === 'open') {
            bridge.send({ type: 'register', role: 'overlay', page: global.location.pathname });
            bridge.send({ type: 'request_state' });
            this.syncClock();
          } else if (kind === 'message') {
            try { handleFrame(data); } catch (e) { console.error('[scene] frame error', e); }
            if (global.SceneBg && typeof data === 'string' && data.indexOf('sceneBg') >= 0) {
              try { const m = JSON.parse(data); if (m && m.type === 'full_state') global.SceneBg.fromState(m.data); } catch (e) {}
            }
          }
        });
        if (typeof unsub === 'function') global.addEventListener('pagehide', unsub);
      };
      if (bridgeParent) {
        // The wrapper's script may run a moment after this page: wait up to 3s, then fall back.
        let waited = 0;
        const tryBridge = () => {
          let b = null;
          try { b = bridgeParent.__neBridge; } catch (e) {}
          if (b && typeof b.subscribe === 'function') return viaBridge(b);
          if ((waited += 100) > 3000) return open().catch(retry);
          setTimeout(tryBridge, 100);
        };
        tryBridge();
      } else {
        // open() throwing (a bad URL, a failed fetch) must not end the reconnect chain.
        open().catch(retry);
      }
    }
  };

  // Apply per-scene color/font preset config to :root CSS vars.
  // Call this in each overlay's onState after applyBrand so it takes priority.
  // A preset only overrides the fields it sets. A blank field used to REMOVE the variable, so a
  // preset with just a font wiped the brand kit's colours on that scene (and one with just a
  // colour wiped the font); applyBrand has already put the brand's values there.
  SceneBase.applySceneConfig = function(sceneKey, data) {
    if (!((data.sceneConfig || {})[sceneKey])) return;
    const cfg = data.sceneConfig[sceneKey];
    const root = document.documentElement;
    if (cfg.accent) {
      root.style.setProperty('--duo-accent',  cfg.accent);
      root.style.setProperty('--accent',       cfg.accent);
    }
    if (cfg.accent2) {
      root.style.setProperty('--duo-accent2', cfg.accent2);
      root.style.setProperty('--accent-2',    cfg.accent2);
    }
    if (cfg.font) {
      const fv = `'${cfg.font}', sans-serif`;
      root.style.setProperty('--main-font',  fv);
      root.style.setProperty('--scene-font', fv);
    }
  };

  global.SceneBase = SceneBase;

  // ── Frame guide ────────────────────────────────────────────────────────────
  // Open any desk overlay with ?cams=off&guide=1 to outline every cam-hole and print its
  // exact 1920×1080 rectangle (on-screen + console). Use those numbers to set the separated-mode
  // OBS cam frame positions so they line up perfectly with the holes.
  (function frameGuide() {
    try {
      const q = new URLSearchParams(global.location.search);
      if (q.get('cams') !== 'off' || q.get('guide') !== '1') return;
      let tries = 0;
      const report = () => {
        const holes = Array.prototype.slice.call(document.querySelectorAll('.cam-hole'));
        if (!holes.length && tries++ < 20) { setTimeout(report, 250); return; }
        const rects = holes.map((h, i) => {
          const r = h.getBoundingClientRect();
          const rect = { i: i + 1, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
          h.style.outline = '3px solid #ff2fd6';
          h.style.background = 'rgba(255,47,214,.14)';
          const lbl = document.createElement('div');
          lbl.style.cssText = 'position:absolute;top:4px;left:4px;z-index:9999;font:800 16px ui-monospace,monospace;color:#ff7fe6;background:rgba(0,0,0,.78);padding:3px 7px;border-radius:5px;pointer-events:none;';
          lbl.textContent = `#${rect.i}  x:${rect.x} y:${rect.y}  ${rect.w}×${rect.h}`;
          h.appendChild(lbl);
          return rect;
        });
        console.log('[FRAME GUIDE]', global.location.pathname, JSON.stringify(rects));
      };
      global.addEventListener('load', () => setTimeout(report, 700));
    } catch (e) {}
  })();
})(window);
