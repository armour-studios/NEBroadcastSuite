/*
  snk-board.js — the shared driver behind the SNK scoreboards (overlay/snk/<game>.html).

  Each SNK game gets its OWN page, because each HUD leaves a different part of the frame free (see
  the comment at the top of every page for the measurements). What they share is everything that
  isn't shape: who the two players are, the set score, the round and best-of, the event title,
  casters, sponsors and the side colours. That lives here, so a fix to the data side lands on all
  four boards at once.

  A page lays out whatever subset of these ids it wants (all optional) and calls SnkBoard.start():
    #sb                 the board root; gets .show on the first frame (entrance animation)
    #nameA  #nameB      player name, org prefix in <span class="pre">
    #flagA  #flagB      <img> country flag (hidden when unknown or 404)
    #scoreA #scoreB     set score
    #pipsA  #pipsB      one <span class="pip"> per game needed to take the set, .won when taken
    #round              bracket round ("Losers Quarter-Final")
    #match              "Best of 3 · Game 2 of 3"
    #mid                hidden (.is-hidden) when the round, match line and logo are all empty
    #logo               <img> brand kit logo
    #event / #eventBox  the event title; the box is hidden when there is none
    #casters / #castBox caster names (mic between a pair); the box is hidden when there are none
    #spon               sponsor logos, ONE at a time, rotating
  CSS custom properties set on <html> every frame:
    --a --a-deep --a-lite --a-ink --a-ink-soft --a-shadow   (and the same for --b)
    --glow   the brand kit's colour

  Data (full_state):
    teams.blue/orange → players (active roster member: gamertag, org prefix, country)
    series.blue/orange → score + pips      roundLabel → #round
    bestOf, match.format, game.number → #match       eventName → #event
    casters / brand.sponsors → via caster-rail.js's own resolvers (same people/logos as the rail)

  Position: each page passes `layout` — { param: [cssVar, default, min, max, unit] } — and any of
  those params on the source URL moves that piece (?top=6, ?w=1200 …) for a one-off per-source fit.
  Common params:  ?info=0 drops the best-of / game line · ?title=off hides the event title
                  · ?casters=0 · ?sponsors=0 · ?anim=0 cuts the entrance · ?railrotate=8 seconds
*/
(function (global) {
  'use strict';

  var FLAG_BASE = '/fgc/static/flags/flags/1x1/';
  var QP = new URLSearchParams(location.search);
  var MIC = '<svg class="mic" viewBox="0 0 24 24" aria-hidden="true">'
    + '<path d="M12 14.5a3.2 3.2 0 0 0 3.2-3.2V5.2a3.2 3.2 0 1 0-6.4 0v6.1A3.2 3.2 0 0 0 12 14.5z"/>'
    + '<path d="M17.6 11.3a5.6 5.6 0 0 1-11.2 0H4.6a7.4 7.4 0 0 0 6.5 7.3V21H8.9v1.8h6.2V21h-2.2v-2.4a7.4 7.4 0 0 0 6.5-7.3h-1.8z"/></svg>';

  function el(id) { return document.getElementById(id); }
  function str(v) { return (v == null ? '' : String(v)).trim(); }
  function firstNonEmpty() { for (var i = 0; i < arguments.length; i++) { var s = str(arguments[i]); if (s) return s; } return ''; }
  function esc(v) { return str(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function setText(id, t) { var e = el(id); if (e && e.textContent !== t) e.textContent = t; }
  function hide(id, on) { var e = el(id); if (e) e.classList.toggle('is-hidden', !!on); }

  // ── Who is playing ───────────────────────────────────────────────────────
  // Same rules as tokon.html / smash.html: the ACTIVE roster member (Match ▸ Teams), the org as a
  // prefix (start.gg's own PREFIX first), and an "ORG | Name" entrant name split so the tag isn't
  // printed twice.
  function activePlayer(team, activeId) {
    var roster = (team && Array.isArray(team.players)) ? team.players : [];
    if (activeId) { for (var i = 0; i < roster.length; i++) { if (roster[i] && String(roster[i].id) === String(activeId)) return roster[i]; } }
    return roster[0] || null;
  }
  function abbrev(name) {
    var n = str(name);
    if (n.length <= 10) return n;
    var words = n.split(/[\s\-_]+/).filter(Boolean);
    if (words.length < 2) return n.slice(0, 10);
    return words.map(function (w) { return w[0]; }).join('').toUpperCase().slice(0, 4);
  }
  function orgOf(p, prof, team, shown) {
    var pre = firstNonEmpty(p && p.prefix, prof && prof.prefix);
    if (pre) return pre;
    var org = str(team && team.org);
    if (org) return org;
    var nm = str(team && team.name);
    if (!nm) return '';
    var cut = nm.split(/\s*[|｜]\s*/);
    if (cut.length > 1) {
      var keep = cut.filter(function (x) { return x.toLowerCase() !== str(shown).toLowerCase(); });
      nm = (keep.length ? keep[0] : cut[0]).trim();
    }
    return nm.toLowerCase() === str(shown).toLowerCase() ? '' : abbrev(nm);
  }
  function stripOrg(name, org) {
    var parts = str(name).split(/\s*[|｜]\s*/).filter(Boolean);
    if (parts.length < 2 || !str(org)) return str(name);
    var o = str(org).toLowerCase();
    var keep = parts.filter(function (x) { return x.toLowerCase() !== o && abbrev(x).toLowerCase() !== o; });
    return keep.length ? keep.join(' | ') : str(name);
  }
  function profileFor(profiles, p, team, raw) {
    var keys = [p && p.gamertag, p && p.name, raw, str(team && team.name).split(/\s*[|｜]\s*/).pop()];
    for (var i = 0; i < keys.length; i++) { var k = str(keys[i]).toLowerCase(); if (k && profiles[k]) return profiles[k]; }
    return null;
  }
  // ISO-2 only: start.gg puts the country NAME on `country`, and a name is not a flag file.
  function countryCode(p, prof) {
    var c = [p && p.countryCode, prof && prof.countryCode, p && p.country, prof && prof.country];
    for (var i = 0; i < c.length; i++) { var s = str(c[i]).toLowerCase(); if (/^[a-z]{2}$/.test(s)) return s; }
    return '';
  }
  function spellFormat(v) {
    var t = str(v), m = /^bo\s*[-.]?\s*(\d+)$/i.exec(t);
    if (m) return 'Best of ' + m[1];
    m = /^ft\s*[-.]?\s*(\d+)$/i.exec(t);
    if (m) return 'First to ' + m[1];
    return t;
  }

  var _badFlag = {};
  function wireFlags() {
    ['A', 'B'].forEach(function (s) {
      var f = el('flag' + s);
      if (f) f.addEventListener('error', function () { _badFlag[f.getAttribute('src')] = true; f.classList.add('is-hidden'); });
    });
  }

  // Shrink a single-line box's font until the text fits (long gamertags / event names). `max` is
  // the size the page's CSS starts from; the page can override per element with data-fit-min.
  function fit(node) {
    if (!node) return;
    node.style.fontSize = '';
    var max = parseFloat(getComputedStyle(node).fontSize) || 20;
    var min = Number(node.getAttribute('data-fit-min')) || Math.round(max * 0.6);
    for (var px = max; px > min && node.scrollWidth > node.clientWidth + 1; px--) node.style.fontSize = (px - 1) + 'px';
  }

  function renderSide(s, team, score, activeId, profiles) {
    team = team || {};
    var p = activePlayer(team, activeId);
    var raw = firstNonEmpty(p && (p.gamertag || p.name), team.name) || ('PLAYER ' + (s === 'A' ? '1' : '2'));
    var prof = profileFor(profiles, p, team, raw);
    var org = orgOf(p, prof, team, raw);
    var name = stripOrg(raw, org);
    var nm = el('name' + s);
    if (nm) {
      var html = (org ? '<span class="pre">' + esc(org) + '</span>' : '') + '<span class="nm">' + esc(name) + '</span>';
      if (nm.innerHTML !== html) { nm.innerHTML = html; fit(nm); }
    }
    setText('score' + s, String(Number(score) || 0));
    var f = el('flag' + s);
    if (f) {
      var cc = countryCode(p, prof), url = cc ? FLAG_BASE + cc + '.svg' : '';
      if (url && !_badFlag[url]) { if (f.getAttribute('src') !== url) f.src = url; f.classList.remove('is-hidden'); }
      else f.classList.add('is-hidden');
    }
  }

  // ── Side colours (tints in JS: OBS's older CEF has no color-mix()) ────────
  function rgb(hex) { var m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); var n = m ? parseInt(m[1], 16) : 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function lighten(hex, a) { return 'rgb(' + rgb(hex).map(function (v) { return Math.round(v + (255 - v) * a); }).join(',') + ')'; }
  function darken(hex, a) { return 'rgb(' + rgb(hex).map(function (v) { return Math.round(v * (1 - a)); }).join(',') + ')'; }
  function applyColors(teams, defaults) {
    var root = document.documentElement.style;
    [['a', str(teams.blue && teams.blue.color) || defaults.a], ['b', str(teams.orange && teams.orange.color) || defaults.b]].forEach(function (pair) {
      var k = pair[0], hex = pair[1];
      if (!/^#?[0-9a-f]{6}$/i.test(hex)) hex = k === 'a' ? defaults.a : defaults.b;
      var ink = SceneBase.onColor(hex), pale = ink !== '#fff', ic = pale ? rgb(ink) : [255, 255, 255];
      root.setProperty('--' + k, hex);
      root.setProperty('--' + k + '-ink', ink);
      root.setProperty('--' + k + '-ink-soft', 'rgba(' + ic.join(',') + ',.72)');
      root.setProperty('--' + k + '-shadow', pale ? 'none' : '0 2px 8px rgba(0,0,0,.4)');
      root.setProperty('--' + k + '-deep', darken(hex, pale ? 0.22 : 0.6));
      root.setProperty('--' + k + '-lite', pale ? darken(hex, 0.08) : lighten(hex, 0.26));
    });
  }

  // ── Position params ──────────────────────────────────────────────────────
  function applyLayout(layout) {
    var root = document.documentElement.style;
    Object.keys(layout || {}).forEach(function (k) {
      var spec = layout[k], raw = QP.get(k), v = Number(raw);
      var val = (raw == null || raw === '' || !isFinite(v)) ? spec[1] : clamp(v, spec[2], spec[3]);
      root.setProperty(spec[0], val + (spec[4] == null ? 'px' : spec[4]));
    });
  }

  // ── Casters + sponsors ───────────────────────────────────────────────────
  var _sponTimer = null;
  function renderCasters(data) {
    var box = el('casters');
    if (!box) return;
    var names = (QP.get('casters') !== '0' && global.CasterRail) ? CasterRail.talent(data) : [];
    var sig = names.join('~');
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig;
      var nm = function (n) { return '<span class="cname">' + esc(n) + '</span>'; };
      box.innerHTML = !names.length ? '' : (names.length === 2
        ? nm(names[0]) + MIC + nm(names[1]) : MIC + names.map(nm).join('<span class="csep"></span>'));
    }
    hide('castBox', !names.length);
  }
  function renderSponsors(data) {
    var sp = el('spon');
    if (!sp) return;
    var logos = (QP.get('sponsors') !== '0' && global.CasterRail) ? CasterRail.sponsors(data) : [];
    var sig = logos.join('|');
    if (sp.dataset.sig !== sig) {
      sp.dataset.sig = sig;
      if (_sponTimer) { clearInterval(_sponTimer); _sponTimer = null; }
      sp.innerHTML = logos.map(function (u, i) {
        return '<div class="spage' + (i ? '' : ' on') + '"><img src="' + String(u).replace(/"/g, '%22') + '" alt=""></div>';
      }).join('');
      if (logos.length > 1) {
        var brand = data.brand || {};
        var secs = Math.max(3, Number(QP.get('railrotate')) || Number(brand.sponsorInterval) || 6), idx = 0;
        _sponTimer = setInterval(function () {
          var k = sp.children;
          if (k.length < 2) return;
          k[idx % k.length].classList.remove('on');
          idx = (idx + 1) % k.length;
          k[idx].classList.add('on');
        }, secs * 1000);
      }
    }
    sp.classList.toggle('is-hidden', !logos.length);
  }

  function render(data, opts) {
    data = data || {};
    var teams = data.teams || {}, series = data.series || {}, active = data.activePlayer || {};
    var profiles = data.playerProfiles || {};
    applyColors(teams, opts.colors);
    document.documentElement.style.setProperty('--glow', SceneBase.brandColor(data) || opts.glow);

    renderSide('A', teams.blue, series.blue, active.blue, profiles);
    renderSide('B', teams.orange, series.orange, active.orange, profiles);

    var bo = Number(data.bestOf) || 0;
    var fmt = spellFormat(firstNonEmpty(data.match && data.match.format, bo > 0 ? ('Best of ' + bo) : ''));
    var gameN = Number(data.game && data.game.number) || 0;
    var game = gameN > 0 ? ('Game ' + gameN + (bo > 0 ? ' of ' + bo : '')) : '';
    var round = firstNonEmpty(data.roundLabel, data.match && data.match.division);
    var matchLine = QP.get('info') !== '0' ? [fmt, game].filter(Boolean).join('  ·  ') : '';
    setText('round', round);
    setText('match', matchLine);

    var logo = str(SceneBase.brandLogo(data)), lg = el('logo');
    if (lg) {
      if (logo) { if (lg.getAttribute('src') !== logo) lg.src = logo; lg.classList.remove('is-hidden'); }
      else lg.classList.add('is-hidden');
    }
    hide('mid', !round && !matchLine && !(lg && logo));

    var need = SceneBase.winsNeeded(bo || 3);   // Bo10 -> 6
    [['A', Number(series.blue) || 0], ['B', Number(series.orange) || 0]].forEach(function (pair) {
      var row = el('pips' + pair[0]);
      if (!row) return;
      if (row.dataset.need !== String(need)) {
        row.dataset.need = String(need);
        row.innerHTML = new Array(need + 1).join('<span class="pip"></span>');
      }
      [].forEach.call(row.children, function (pip, i) { pip.classList.toggle('won', i < pair[1]); });
      row.classList.toggle('many', need > SceneBase.PIP_MAX);   // First to 8+: smaller pips (each board's CSS)
      row.classList.toggle('is-hidden', need < 2);
    });

    var title = QP.get('title') === 'off' ? '' : str(data.eventName), ev = el('event');
    if (ev && ev.textContent !== title) { ev.textContent = title; fit(ev); }
    hide('eventBox', !title);

    renderCasters(data);
    renderSponsors(data);
    if (typeof opts.after === 'function') opts.after(data);
    var sb = el('sb');
    if (sb) sb.classList.add('show');
    document.body.classList.add('live');
  }

  var PREVIEW = {
    teams: { blue: { name: 'Xiaohai', color: '#e0383e', players: [{ gamertag: 'Xiaohai', prefix: 'TS', countryCode: 'cn' }] },
             orange: { name: 'ViolentKain', color: '#2a7fff', players: [{ gamertag: 'ViolentKain', countryCode: 'us' }] } },
    series: { blue: 1, orange: 0 }, bestOf: 5, game: { number: 2 },
    eventName: 'SNK World Championship Qualifier', roundLabel: 'Winners Semi-Final',
    brand: { logo: '', color: '' },
    casters: { nameMode: 'gamertag', list: [{ slot: 1, gamertag: 'JONZEY' }, { slot: 2, gamertag: 'VELLO' }] }
  };

  /* opts: { scene: 'snk-kof15', layout: {...}, colors: { a, b }, glow: '#hex', after(data) } */
  function start(opts) {
    opts = opts || {};
    opts.colors = opts.colors || { a: '#e0383e', b: '#2a7fff' };
    opts.glow = opts.glow || '#ffffff';
    if (QP.get('anim') === '0') document.body.classList.add('no-anim');
    applyLayout(opts.layout);
    wireFlags();
    // Web fonts swap in after the first frame and run wider than the fallback; re-fit the
    // shrink-to-fit lines once they land.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { ['nameA', 'nameB', 'event'].forEach(function (id) { fit(el(id)); }); });
    // The caster/sponsor lists are laid out by each page; caster-rail.js only resolves them.
    if (typeof SceneBase === 'undefined') return;
    if (SceneBase.preview) { render(PREVIEW, opts); return; }
    SceneBase.connect(function (data) {
      if (opts.scene) SceneBase.applySceneConfig(opts.scene, data);
      render(data, opts);
    });
  }

  global.SnkBoard = { start: start, fit: fit };
})(window);
