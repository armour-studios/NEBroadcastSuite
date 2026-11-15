/*
  snk-scene.js — driver for the SNK full-screen scenes (overlay/snk/versus.html, winner.html,
  player-cams.html, break.html). Same look as the SNK broadcast proposal: each SNK title gets its own
  theme (background, colours, fonts, VS treatment) and its OFFICIAL game logo, picked from the
  active game automatically.

  Which game: state.activeGame ('fatal-fury' | 'kof15' | 'samsho'), or ?game=cotw|kof|samsho to pin
  a source. Any other active game falls back to City of the Wolves so the scene never renders empty.

  Data (full_state) — the same fields the SNK scoreboards read (snk-board.js):
    teams.blue/orange → active roster player (gamertag, prefix, countryCode, seed, camUrl)
    series.blue/orange, bestOf, roundLabel, eventName, casters, brand.logo
    winner.side ('blue'|'orange') for the winner scene, else whoever leads the series
    breakScreen { title, endsAt, frozenSeconds } for the break clock
    startgg.matchFeed / startgg.queue for the "Around the Event" rail

  Character art (official SNK renders in /snk/art/chars, registry in snk-chars.js), first match wins:
    state.snk.blue.character / state.snk.orange.character        (if the panel ever sets it)
    player.character / player.main, or the player profile's character / main
    ?charA=terry&charB=rock                                       (per source)
    the game's default pair
  Names are matched loosely ("Terry Bogard", "terry", "Kim Kaphwan" all resolve).

  Params: ?game=  ?lang=ja  ?chars=0  ?flipA=1 / ?flipB=1 (mirror one side's art)  ?bg=0 (transparent, for layering over your own background)
          ?foot=0  ?title=off  ?casters=0  ?anim=0  ?camA= ?camB= (player cam view links)
*/
(function (global) {
  'use strict';

  var QP = new URLSearchParams(location.search);
  var FLAG = '/fgc/static/flags/flags/1x1/';
  var ART = '/snk/art/';
  var MIC = '<svg class="mic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14.5a3.2 3.2 0 0 0 3.2-3.2V5.2a3.2 3.2 0 1 0-6.4 0v6.1A3.2 3.2 0 0 0 12 14.5z"/><path d="M17.6 11.3a5.6 5.6 0 0 1-11.2 0H4.6a7.4 7.4 0 0 0 6.5 7.3V21H8.9v1.8h6.2V21h-2.2v-2.4a7.4 7.4 0 0 0 6.5-7.3h-1.8z"/></svg>';
  var CAM_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3z"/></svg>';

  // ── Game themes ──────────────────────────────────────────────────────────
  var THEMES = {
    cotw: {
      logo: 'logo-cotw.png', logoh: '210px', bg: 'bg-cotw.jpg', bgfilter: 'none',
      bgfx: 'linear-gradient(180deg, rgba(0,0,0,.25), rgba(0,0,0,.65))',
      wash: 'radial-gradient(900px 900px at 12% 70%, rgba(224,56,62,.55), transparent 65%), radial-gradient(900px 900px at 88% 70%, rgba(245,196,0,.42), transparent 65%), linear-gradient(105deg, transparent 48%, rgba(245,196,0,.10) 49.5%, transparent 51%)',
      p1: '#E0383E', p2: '#F5C400', accent: '#F5C400', chipink: '#111', muted: '#d8cfa8', line: 'rgba(245,196,0,.45)',
      plate: 'linear-gradient(90deg, rgba(10,10,12,.92), rgba(18,18,22,.85))',
      vsfont: "'Teko'", vssize: '330px', vsstyle: 'normal', vsy: '470px', glow: 'rgba(245,196,0,.55)',
      vsfill: 'linear-gradient(180deg, #fff7c2 0%, #f5c400 45%, #b57d00 55%, #ffe27a 100%)',
      namefont: "'Teko'", namestyle: 'normal', namels: '.02em',
      chars: ['terry', 'rock']
    },
    kof: {
      logo: 'logo-kof.png', logoh: '150px', bg: 'bg-kof.jpg', bgfilter: 'blur(14px) saturate(1.2)',
      bgfx: 'linear-gradient(180deg, rgba(4,10,30,.62), rgba(4,8,24,.9))',
      wash: 'radial-gradient(900px 900px at 10% 70%, rgba(42,127,255,.55), transparent 65%), radial-gradient(900px 900px at 90% 70%, rgba(224,56,62,.45), transparent 65%)',
      p1: '#2A7FFF', p2: '#E0383E', accent: '#3FE0B4', chipink: '#06142c', muted: '#a9c4e6', line: 'rgba(63,224,180,.45)',
      plate: 'linear-gradient(90deg, rgba(6,14,36,.94), rgba(10,24,58,.86))',
      vsfont: "'Chakra Petch'", vssize: '280px', vsstyle: 'italic', vsy: '480px', glow: 'rgba(63,224,180,.5)',
      vsfill: 'linear-gradient(180deg, #ffffff 0%, #cfe9ff 40%, #3FE0B4 60%, #1aa98a 100%)',
      namefont: "'Chakra Petch'", namestyle: 'italic', namels: '0',
      chars: ['kyo', 'iori']
    },
    samsho: {
      logo: 'logo-ss.png', logoh: '150px', bg: '', bgfilter: 'none',
      bgfx: 'radial-gradient(520px 520px at 50% 40%, rgba(181,18,27,.85), rgba(181,18,27,0) 70%), linear-gradient(180deg, #1a120d, #0c0806)',
      wash: 'linear-gradient(90deg, rgba(217,177,85,.10), transparent 30%, transparent 70%, rgba(217,177,85,.10)), repeating-linear-gradient(0deg, rgba(255,255,255,.015) 0 2px, transparent 2px 6px)',
      p1: '#B5121B', p2: '#D9B155', accent: '#D9B155', chipink: '#1a0f08', muted: '#cdb98f', line: 'rgba(217,177,85,.45)',
      plate: 'linear-gradient(90deg, rgba(14,9,6,.94), rgba(26,18,12,.86))',
      vsfont: "'Cinzel'", vssize: '230px', vsstyle: 'normal', vsy: '480px', glow: 'rgba(217,177,85,.45)',
      vsfill: 'linear-gradient(180deg, #fff3d1 0%, #d9b155 50%, #8a6a2a 100%)',
      namefont: "'Cinzel'", namestyle: 'normal', namels: '.02em',
      chars: ['haohmaru', 'nakoruru']
    }
  };
  var GAME_ALIAS = { 'fatal-fury': 'cotw', cotw: 'cotw', 'fatalfury': 'cotw', kof15: 'kof', kof: 'kof', 'kof-xv': 'kof', samsho: 'samsho', ss: 'samsho', 'samurai-shodown': 'samsho' };

  // ── Labels (English / Japanese) ──────────────────────────────────────────
  var JA = QP.get('lang') === 'ja';
  var L = JA ? {
    seed: 'シード', bo: function (n) { return (Math.floor(n / 2) + 1) + '本先取'; }, vs: 'VS', win: '勝者', draw: '引き分け', beat: 'VS', adv: '勝利',
    brb: 'まもなく再開', next: '次の試合', ate: '大会速報', live: 'LIVE', fin: '終了', up: '次', cam: 'プレイヤーカメラ', feed: 'カメラ映像', empty: '試合情報なし'
  } : {
    seed: 'SEED', bo: function (n) { return 'BEST OF ' + n; }, vs: 'VS', win: 'WINNER', draw: 'DRAW', beat: 'VS', adv: '',
    brb: 'BE RIGHT BACK', next: 'UP NEXT', ate: 'AROUND THE EVENT', live: 'LIVE', fin: 'FINAL', up: 'NEXT', cam: 'PLAYER CAM', feed: 'CAMERA FEED', empty: 'RESULTS WILL APPEAR HERE'
  };
  if (JA) document.documentElement.style.setProperty('--jp', "'Yu Gothic UI', 'Yu Gothic', 'Meiryo', 'Noto Sans JP'");
  else document.documentElement.style.setProperty('--jp', 'sans-serif');

  // ── Helpers ──────────────────────────────────────────────────────────────
  function el(id) { return document.getElementById(id); }
  function str(v) { return (v == null ? '' : String(v)).trim(); }
  function esc(v) { return str(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function norm(v) { return str(v).toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function activePlayer(team, id) {
    var r = (team && Array.isArray(team.players)) ? team.players : [];
    if (id) for (var i = 0; i < r.length; i++) if (r[i] && String(r[i].id) === String(id)) return r[i];
    return r[0] || null;
  }
  function profileFor(profiles, p, team) {
    var keys = [p && p.gamertag, p && p.name, team && team.name];
    for (var i = 0; i < keys.length; i++) { var k = str(keys[i]).toLowerCase(); if (k && profiles && profiles[k]) return profiles[k]; }
    return null;
  }
  function countryCode(p, prof) {
    var c = [p && p.countryCode, prof && prof.countryCode, p && p.country, prof && prof.country];
    for (var i = 0; i < c.length; i++) { var s = str(c[i]).toLowerCase(); if (/^[a-z]{2}$/.test(s)) return s; }
    return '';
  }
  // Shrink one line until it fits its box.
  function fit(node, maxW) {
    if (!node) return;
    node.style.fontSize = '';
    var max = parseFloat(getComputedStyle(node).fontSize) || 40, min = Math.round(max * 0.55);
    for (var px = max; px > min && node.scrollWidth > maxW; px -= 2) node.style.fontSize = (px - 2) + 'px';
  }

  function gameKey(data) {
    var q = str(QP.get('game')).toLowerCase();
    if (GAME_ALIAS[q]) return GAME_ALIAS[q];
    return GAME_ALIAS[str(data && data.activeGame).toLowerCase()] || 'cotw';
  }

  // ── Characters ───────────────────────────────────────────────────────────
  function resolveChar(game, value) {
    var roster = (global.SnkChars && SnkChars[game]) || {};
    var n = norm(value);
    if (!n) return null;
    if (roster[n]) return { slug: n, info: roster[n] };
    var keys = Object.keys(roster), i;
    for (i = 0; i < keys.length; i++) { var a = roster[keys[i]].a || []; for (var j = 0; j < a.length; j++) if (norm(a[j]) === n) return { slug: keys[i], info: roster[keys[i]] }; }
    var first = norm(str(value).split(/\s+/)[0]);
    if (roster[first]) return { slug: first, info: roster[first] };
    for (i = 0; i < keys.length; i++) if ((keys[i].length > 2 && n.indexOf(keys[i]) === 0) || norm(roster[keys[i]].n) === n) return { slug: keys[i], info: roster[keys[i]] };
    return null;
  }
  function charFor(game, data, side, p, prof) {
    var snk = (data && data.snk) || {}, s = snk[side === 'A' ? 'blue' : 'orange'] || {};
    var picks = [s.character, p && p.character, p && p.main, prof && prof.character, prof && prof.main, QP.get('char' + side)];
    for (var i = 0; i < picks.length; i++) { var c = resolveChar(game, picks[i]); if (c) return c; }
    return resolveChar(game, THEMES[game].chars[side === 'A' ? 0 : 1]);
  }
  // Native facing 'l' or 'r'. Side A should face right (toward centre), side B left.
  function charImg(game, c, side) {
    if (!c) return '';
    var flip = side === 'A' ? c.info.f === 'l' : c.info.f === 'r';
    if (QP.get('flip' + side) === '1') flip = !flip;
    return '<img src="' + ART + 'chars/' + game + '-' + (c.info.file || c.slug) + '.webp" class="' + (flip ? 'flip' : '') + '" alt="">';
  }

  // ── Theme ────────────────────────────────────────────────────────────────
  var _game = null;
  function applyTheme(game) {
    if (_game === game) return;
    _game = game;
    var T = THEMES[game], root = document.documentElement.style;
    ['p1', 'p2', 'accent', 'chipink', 'muted', 'line', 'plate', 'vssize', 'vsstyle', 'vsy', 'glow', 'vsfill', 'namestyle', 'namels', 'logoh'].forEach(function (k) { root.setProperty('--' + k, T[k]); });
    root.setProperty('--vsfont', T.vsfont + ', sans-serif');
    root.setProperty('--namefont', T.namefont + ', sans-serif');
    var bg = el('bgimg');
    if (bg) { bg.style.backgroundImage = T.bg ? 'url(' + ART + T.bg + ')' : 'none'; bg.style.filter = T.bgfilter; }
    if (el('bgfx')) el('bgfx').style.background = T.bgfx;
    if (el('wash')) el('wash').style.background = T.wash;
    [].forEach.call(document.querySelectorAll('.glogo, .wlogo, .blogo'), function (img) { img.src = ART + T.logo; });
    document.body.setAttribute('data-game', game);
  }

  // ── Shared pieces ────────────────────────────────────────────────────────
  function sideInfo(data, side) {
    var teams = data.teams || {}, act = data.activePlayer || {};
    var key = side === 'A' ? 'blue' : 'orange', team = teams[key] || {};
    var p = activePlayer(team, act[key]) || {};
    var prof = profileFor(data.playerProfiles || {}, p, team);
    var name = firstNonEmpty(p.gamertag, p.name, team.name) || ('PLAYER ' + (side === 'A' ? 1 : 2));
    var pre = firstNonEmpty(p.prefix, prof && prof.prefix);
    var parts = name.split(/\s*[|｜]\s*/);
    if (parts.length > 1) { if (!pre) pre = parts[0]; name = parts[parts.length - 1]; }
    return { team: team, p: p, prof: prof, name: name, pre: pre, cc: countryCode(p, prof), seed: (Number(p.seed || team.seed) > 0 ? String(Number(p.seed || team.seed)) : ''),   // 0 = no seed (a team not in the loaded start.gg event)
      cam: str(p.camUrl || team.camUrl || QP.get('cam' + side)) };
  }
  function firstNonEmpty() { for (var i = 0; i < arguments.length; i++) { var s = str(arguments[i]); if (s) return s; } return ''; }
  function flagHtml(cc) { return cc ? '<span class="flag"><img src="' + FLAG + cc + '.svg" alt="" onerror="this.parentNode.style.display=\'none\'"></span>' : ''; }
  function metaHtml(s, side) {
    var bits = [];
    if (s.seed) bits.push('<span>' + esc(L.seed + ' ' + s.seed) + '</span>');
    var inner = bits.join('<span class="dot"></span>');
    return side === 'A' ? flagHtml(s.cc) + inner : inner + flagHtml(s.cc);
  }
  function renderFoot(data) {
    var f = el('foot');
    if (!f) return;
    var logo = str(SceneBase.brandLogo(data));
    var ev = QP.get('title') === 'off' ? '' : str(data.eventName);
    var names = (QP.get('casters') !== '0' && global.CasterRail) ? CasterRail.talent(data) : [];
    var parts = [];
    if (logo) parts.push('<img src="' + esc(logo) + '" alt="">');
    if (ev) parts.push('<span>' + esc(ev.toUpperCase()) + '</span>');
    if (names.length) {
      if (ev) parts.push('<span class="sep"></span>');
      parts.push('<span>' + (names.length === 2 ? esc(names[0].toUpperCase()) + MIC + esc(names[1].toUpperCase()) : MIC + names.map(function (n) { return esc(n.toUpperCase()); }).join(' · ')) + '</span>');
    }
    var html = parts.join('');
    if (f.dataset.sig !== html) { f.dataset.sig = html; f.innerHTML = html; }
    f.classList.toggle('is-hidden', !parts.length);
  }
  function roundText(data) { return firstNonEmpty(data.roundLabel, data.match && data.match.division).toUpperCase(); }

  // ── Scenes ───────────────────────────────────────────────────────────────
  var _charSig = {};
  function setChar(id, html) { var n = el(id); if (n && _charSig[id] !== html) { _charSig[id] = html; n.innerHTML = html; } }

  function renderVersus(data, game) {
    var A = sideInfo(data, 'A'), B = sideInfo(data, 'B');
    setChar('charA', charImg(game, charFor(game, data, 'A', A.p, A.prof), 'A'));
    setChar('charB', charImg(game, charFor(game, data, 'B', B.p, B.prof), 'B'));
    [['A', A], ['B', B]].forEach(function (pair) {
      var s = pair[0], d = pair[1], row = el('tag' + s);
      var html = s === 'A'
        ? (d.pre ? '<span class="pre">' + esc(d.pre) + '</span>' : '') + '<span class="tag">' + esc(d.name.toUpperCase()) + '</span>'
        : '<span class="tag">' + esc(d.name.toUpperCase()) + '</span>' + (d.pre ? '<span class="pre">' + esc(d.pre) + '</span>' : '');
      if (row.dataset.sig !== html) { row.dataset.sig = html; row.innerHTML = html; fit(row.querySelector('.tag'), 520 - (d.pre ? 120 : 0)); }
      el('meta' + s).innerHTML = metaHtml(d, s);
    });
    var rd = roundText(data), bo = Number(data.bestOf) || 0;
    el('chip').textContent = rd; el('chip').classList.toggle('is-hidden', !rd);
    el('bo').textContent = bo ? L.bo(bo) : '';
    renderFoot(data);
  }

  function renderWinner(data, game) {
    var w = data.winner || {}, ser = data.series || {};
    // A drawn set (an even Best of that finished level, winner.side 'draw'): both players, the level
    // score, nobody crowned.
    var lbl = el('wlabel');
    if (w.side === 'draw') {
      var DA = sideInfo(data, 'A'), DB = sideInfo(data, 'B');
      setChar('wchar', '');
      if (lbl) lbl.textContent = L.draw;
      var dn = el('wname'), dh = '<span class="tag">' + esc(DA.name.toUpperCase()) + '</span><span class="pre"> ' + esc(L.vs) + ' </span><span class="tag">' + esc(DB.name.toUpperCase()) + '</span>';
      if (dn.dataset.sig !== dh) { dn.dataset.sig = dh; dn.innerHTML = dh; }
      el('score').innerHTML = '<span>' + (Number(ser.blue) || 0) + '</span><span class="sx">-</span><span>' + (Number(ser.orange) || 0) + '</span>';
      el('wsub').textContent = firstNonEmpty(w.subtitle, roundText(data)).toUpperCase();
      renderFoot(data);
      return;
    }
    if (lbl) lbl.textContent = L.win;
    var side = w.side === 'blue' ? 'A' : w.side === 'orange' ? 'B' : ((Number(ser.orange) || 0) > (Number(ser.blue) || 0) ? 'B' : 'A');
    var W = sideInfo(data, side), O = sideInfo(data, side === 'A' ? 'B' : 'A');
    var c = charFor(game, data, side, W.p, W.prof);
    setChar('wchar', charImg(game, c, 'A'));
    var nm = el('wname');
    var html = flagHtml(W.cc) + (W.pre ? '<span class="pre">' + esc(W.pre) + '</span>' : '') + '<span class="tag">' + esc(W.name.toUpperCase()) + '</span>';
    if (nm.dataset.sig !== html) { nm.dataset.sig = html; nm.innerHTML = html; fit(nm.querySelector('.tag'), 640); }
    var ws = side === 'A' ? ser.blue : ser.orange, ls = side === 'A' ? ser.orange : ser.blue;
    el('score').innerHTML = '<span class="w">' + (Number(ws) || 0) + '</span><span class="sx">-</span><span>' + (Number(ls) || 0) + '</span><span class="opp">' + esc(L.beat + ' ' + O.name.toUpperCase()) + '</span>';
    var sub = firstNonEmpty(w.subtitle, roundText(data));
    el('wsub').textContent = sub.toUpperCase();
    renderFoot(data);
  }

  var _camSig = {};
  function renderCams(data, game) {
    var A = sideInfo(data, 'A'), B = sideInfo(data, 'B');
    [['A', A], ['B', B]].forEach(function (pair) {
      var s = pair[0], d = pair[1], box = el('cam' + s);
      var url = d.cam;
      if (_camSig[s] !== url) {
        _camSig[s] = url;
        var old = box.querySelector('iframe'); if (old) old.remove();
        if (url) { var fr = document.createElement('iframe'); fr.src = url; fr.allow = 'autoplay'; box.insertBefore(fr, box.firstChild); }
        box.classList.toggle('has-feed', !!url);
      }
      var tg = el('ctag' + s);
      var html = (s === 'A' && d.pre ? '<span class="pre">' + esc(d.pre) + '</span>' : '') + '<span class="tag">' + esc(d.name.toUpperCase()) + '</span>';
      if (tg.dataset.sig !== html) { tg.dataset.sig = html; tg.innerHTML = html; fit(tg.querySelector('.tag'), 520); }
      el('cmeta' + s).innerHTML = metaHtml(d, 'A');
    });
    var rd = roundText(data);
    el('chip').textContent = rd; el('chip').classList.toggle('is-hidden', !rd);
    renderFoot(data);
  }

  // Break: clock, up next (current Match ▸ Teams), Around the Event rail (start.gg feed + queue).
  var _endsAt = null, _frozen = null, _hasTimer = false;
  function paintClock(sec) {
    var m = Math.floor(sec / 60), s = sec % 60;
    el('clock').textContent = (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function railRows(data) {
    var sg = data.startgg || {}, feed = Array.isArray(sg.matchFeed) ? sg.matchFeed : [], queue = Array.isArray(sg.queue) ? sg.queue : [];
    var rows = [], seen = {};
    var real = function (r) { return r && r.teamA && r.teamB && !/^tbd$/i.test(r.teamA) && !/^tbd$/i.test(r.teamB); };
    var push = function (r, kind) {
      var key = r.setId ? String(r.setId) : (r.teamA + '|' + r.teamB + '|' + r.round);
      if (seen[key] || !real(r)) return; seen[key] = 1;
      rows.push({ kind: kind, round: str(r.round), a: str(r.teamA), b: str(r.teamB), sa: r.scoreA, sb: r.scoreB });
    };
    feed.forEach(function (m) { if (m && m.status === 'live') push(m, 'live'); });
    queue.forEach(function (q) { if (q && q.state !== 3 && !q.live) push(q, 'next'); });
    feed.forEach(function (m) { if (m && m.status === 'done') push(m, 'done'); });
    return rows.slice(0, 6);
  }
  function renderBreak(data, game) {
    var b = data.breakScreen || {};
    el('bk').textContent = str(data.eventName).toUpperCase();
    el('bk').classList.toggle('is-hidden', !str(data.eventName) || QP.get('title') === 'off');
    var title = str(b.title);
    // The producer's break title wins ("Starting Soon", "Be Right Back"…); the Japanese scene keeps
    // its own label unless the title itself is Japanese.
    el('bt').textContent = title && (!JA || /[^\x00-\x7f]/.test(title)) ? title.toUpperCase() : L.brb;
    _frozen = b.frozenSeconds != null ? Math.max(0, Math.round(b.frozenSeconds)) : null;
    _endsAt = b.endsAt || null;
    _hasTimer = _frozen != null || !!_endsAt;
    el('clock').classList.toggle('is-hidden', !!b.titleOnly || !_hasTimer);
    if (_frozen != null) paintClock(_frozen);

    var A = sideInfo(data, 'A'), B = sideInfo(data, 'B');
    var ca = charFor(game, data, 'A', A.p, A.prof), cb = charFor(game, data, 'B', B.p, B.prof);
    setChar('portA', charImg(game, ca, 'A'));
    setChar('portB', charImg(game, cb, 'B'));
    el('nextA').textContent = A.name.toUpperCase();
    el('nextB').textContent = B.name.toUpperCase();

    var rows = railRows(data);
    var html = rows.length ? rows.map(function (r) {
      var st = r.kind === 'live' ? '<b>&#9679; ' + L.live + '</b>' : r.kind === 'next' ? '<span class="nx">' + L.up + '</span>' : '<span>' + L.fin + '</span>';
      var sc = (r.sa == null || r.sb == null || r.kind === 'next') ? L.vs : (Number(r.sa) || 0) + ' - ' + (Number(r.sb) || 0);
      return '<div class="ri"><div class="st"><span>' + esc(r.round.toUpperCase()) + '</span>' + st + '</div><div class="row"><span>' + esc(r.a.toUpperCase()) + '</span><span class="s">' + sc + '</span><span>' + esc(r.b.toUpperCase()) + '</span></div></div>';
    }).join('') : '<div class="empty">' + L.empty + '</div>';
    var rail = el('railList');
    if (rail.dataset.sig !== html) { rail.dataset.sig = html; rail.innerHTML = html; }
    renderFoot(data);
  }

  var RENDER = { versus: renderVersus, winner: renderWinner, cams: renderCams, break: renderBreak };

  // ── Preview data (?preview=1 / file://) ──────────────────────────────────
  var PREVIEW = {
    activeGame: 'fatal-fury',
    teams: { blue: { name: 'KAZE', players: [{ gamertag: 'KAZE', prefix: 'WLF', countryCode: 'jp', seed: 2 }] },
             orange: { name: 'ROOK', players: [{ gamertag: 'ROOK', countryCode: 'us', seed: 5 }] } },
    series: { blue: 3, orange: 1 }, bestOf: 5, roundLabel: 'Winners Final',
    eventName: 'SNK World Championship Qualifier',
    winner: { side: 'blue', subtitle: 'Advances to Grand Final' },
    brand: { logo: '' },
    casters: { nameMode: 'gamertag', list: [{ slot: 1, gamertag: 'Mika Arai' }, { slot: 2, gamertag: 'Dan Reyes' }] },
    breakScreen: { title: 'Be Right Back', endsAt: Date.now() + 299000 },
    startgg: { matchFeed: [
      { status: 'live', teamA: 'VALE', teamB: 'OKAMI', scoreA: 1, scoreB: 1, round: 'Losers Semi-Final' },
      { status: 'done', teamA: 'MARA', teamB: 'JUNO', scoreA: 3, scoreB: 0, round: 'Losers Quarter-Final' },
      { status: 'done', teamA: 'TETSU', teamB: 'BLITZ', scoreA: 3, scoreB: 2, round: 'Losers Quarter-Final' },
      { status: 'done', teamA: 'KAZE', teamB: 'VALE', scoreA: 3, scoreB: 1, round: 'Winners Semi-Final' } ] }
  };

  function start(mode, sceneKey) {
    if (QP.get('anim') === '0') document.body.classList.add('no-anim');
    if (QP.get('bg') === '0') document.body.classList.add('no-bg');
    if (QP.get('chars') === '0') document.body.classList.add('no-chars');
    if (QP.get('foot') === '0') document.body.classList.add('no-foot');
    if (JA) document.body.classList.add('ja');
    var label = function (id, t) { var n = el(id); if (n) n.textContent = t; };
    label('wlabel', L.win); label('nextLbl', L.next); label('railTitle', L.ate);
    [].forEach.call(document.querySelectorAll('.lbl-cam'), function (n) { n.textContent = L.cam; });
    [].forEach.call(document.querySelectorAll('.lbl-feed'), function (n) { n.textContent = L.feed; });
    var fn = RENDER[mode];
    var draw = function (data) {
      data = data || {};
      var game = gameKey(data);
      applyTheme(game);
      try { fn(data, game); } catch (e) { console.error('[snk-scene]', e); }
      document.body.classList.add('live');
    };
    if (mode === 'break') {
      setInterval(function () {
        if (_frozen != null || !_hasTimer) return;
        var now = (typeof SceneBase !== 'undefined' && SceneBase.now) ? SceneBase.now() : Date.now();
        paintClock(Math.max(0, Math.round((_endsAt - now) / 1000)));
      }, 250);
      if (typeof SceneBase !== 'undefined' && SceneBase.trustVisibility) SceneBase.trustVisibility('breakScreen');
    }
    if (typeof SceneBase === 'undefined' || SceneBase.preview || location.protocol === 'file:') {
      var demo = JSON.parse(JSON.stringify(PREVIEW));
      demo.breakScreen.endsAt = Date.now() + 299000;
      draw(demo);
      return;
    }
    SceneBase.connect(function (data) {
      if (SceneBase.applySceneConfig) SceneBase.applySceneConfig(sceneKey, data);
      draw(data);
    });
  }

  global.SnkScene = { start: start, themes: THEMES, resolveChar: resolveChar };
})(window);
