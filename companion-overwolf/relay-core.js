/* relay-core.js — the game logic of the NE Broadcast Suite Relay, kept out of the Overwolf window so
   it runs (and is tested) under plain Node too: test/overwolf-relay.test.js.

   Per game: which GEP features to ask for, how to fold info updates and events into one buffer,
   and the body each suite route expects. Feature, key and event names come from Overwolf's own
   docs (dev.overwolf.com > Live game data > supported games), never guessed. Game class ids come
   from Overwolf's games list (%LOCALAPPDATA%\Overwolf\GamesList.*.xml): a running game's id is
   class id * 10 + an instance digit. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RelayCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // GEP delivers most structured values as JSON strings: decode when they look like JSON.
  function parseMaybeJson(v) {
    if (typeof v !== 'string') return v;
    var s = v.trim();
    if (s && (s[0] === '{' || s[0] === '[')) { try { return JSON.parse(s); } catch (e) {} }
    return v;
  }
  function str(v) { return v == null ? null : String(v); }
  function each(obj, fn) { Object.keys(obj || {}).forEach(function (k) { fn(k, obj[k]); }); }

  // ── Per-game adapters ──────────────────────────────────────────────────────────────────────────
  var GAMES = {};

  // Overwatch 2 (class 10844).
  GAMES[10844] = {
    key: 'ow', name: 'Overwatch 2',
    features: ['gep_internal', 'game_info', 'match_info', 'kill', 'death', 'assist', 'roster'],
    fresh: function () { return { roster: {}, map: null, game_mode: null, game_state: null, match_outcome: null }; },
    info: function (b, d) {
      if (d.match_info) {
        if (d.match_info.map) b.map = str(d.match_info.map);
        if (d.match_info.match_outcome) b.match_outcome = str(d.match_info.match_outcome);
      }
      if (d.game_info) {
        if (d.game_info.game_mode) b.game_mode = str(d.game_info.game_mode);
        if (d.game_info.game_state) b.game_state = str(d.game_info.game_state);
      }
      each(d.roster, function (k, v) { takeRoster(b, k, v); });
    },
    event: function (b, n, data, out) {
      if (['match_start', 'match_end', 'round_start', 'round_end'].indexOf(n) < 0) return;
      if (n === 'match_start' || n === 'round_start') b.match_outcome = null;
      if (n === 'match_start' || n === 'match_end') b.roster = {};
      out.push(n);
    },
    body: function (b, events) {
      return { roster: values(b.roster), map: b.map, game_mode: b.game_mode, game_state: b.game_state,
        match_outcome: b.match_outcome, events: events };
    }
  };

  // Marvel Rivals (class 24890).
  GAMES[24890] = {
    key: 'mr', name: 'Marvel Rivals',
    features: ['gep_internal', 'match_info', 'game_info'],
    fresh: function () {
      return { roster: {}, map: null, game_mode: null, game_type: null, match_id: null, scene: null, match_outcome: null,
        banned_characters: [], selected_character: null, player_stats: null, objective_progress: null };
    },
    info: function (b, d) {
      each(d.match_info, function (k, v) {
        if (/^roster_\d+$/.test(k)) return takeRoster(b, k, v);
        switch (k) {
          case 'map': case 'game_mode': case 'game_type': case 'match_id': case 'match_outcome': b[k] = str(v); break;
          case 'banned_characters': { var bans = parseMaybeJson(v); if (bans) b.banned_characters = Array.isArray(bans) ? bans : [bans]; break; }
          case 'selected_character': case 'player_stats': case 'objective_progress': b[k] = parseMaybeJson(v); break;
          // ability_cooldown_X / additional_ability_cd_X are local-player-only: not relayed.
        }
      });
      if (d.game_info && d.game_info.scene) b.scene = str(d.game_info.scene);
    },
    event: function (b, n, data, out) {
      if (['match_start', 'match_end', 'round_start', 'round_end'].indexOf(n) > -1) {
        if (n === 'match_start' || n === 'round_start') b.match_outcome = null;
        if (n === 'match_start' || n === 'match_end') b.roster = {};
        if (n === 'match_end') b.banned_characters = [];   // bans are drafted before match_start
        out.push(n);
      } else if (n === 'kill_feed') {
        var kf = parseMaybeJson(data) || {};
        out.push({ name: 'kill_feed', data: { attacker: kf.attacker || null, victim: kf.victim || null } });
      }
    },
    body: function (b, events) {
      return { roster: values(b.roster), map: b.map, game_mode: b.game_mode, game_type: b.game_type, match_id: b.match_id,
        scene: b.scene, match_outcome: b.match_outcome, banned_characters: b.banned_characters,
        selected_character: b.selected_character, player_stats: b.player_stats, objective_progress: b.objective_progress,
        events: events };
    }
  };

  // Valorant (class 21640). scoreboard_N / roster_N / match_score / kill_feed are JSON strings.
  GAMES[21640] = {
    key: 'val', name: 'Valorant',
    features: ['gep_internal', 'me', 'game_info', 'match_info', 'kill', 'death'],
    fresh: function () {
      return { roster: {}, scoreboard: {}, map: null, round_number: null, round_phase: null, match_score: null,
        team: null, observing: null, game_mode: null, match_outcome: null, pseudo_match_id: null, scene: null };
    },
    info: function (b, d) {
      each(d.match_info, function (k, v) {
        if (/^scoreboard_\d+$/.test(k)) { var sp = parseMaybeJson(v); if (sp && typeof sp === 'object' && sp.name) b.scoreboard[k] = sp; return; }
        if (/^roster_\d+$/.test(k)) return takeRoster(b, k, v);
        switch (k) {
          case 'map': case 'round_phase': case 'team': case 'observing': case 'game_mode': case 'match_outcome': case 'pseudo_match_id': b[k] = str(v); break;
          case 'round_number': b.round_number = parseInt(v, 10) || 0; break;
          case 'match_score': b.match_score = parseMaybeJson(v); break;
          // `score` is {won,lost} from the LOCAL player's side; match_score has both teams.
        }
      });
      if (d.game_info && d.game_info.scene) b.scene = str(d.game_info.scene);
    },
    event: function (b, n, data, out) {
      if (n === 'match_start' || n === 'match_end') {
        b.roster = {}; b.scoreboard = {};
        if (n === 'match_start') b.match_outcome = null;
        out.push(n);
      } else if (n === 'spike_defused' || n === 'spike_detonated') {
        out.push(n);
      } else if (n === 'planted_location') {
        // The plant itself: Overwolf has no spike_planted event, only the site ("A" / "B" / "C").
        // The relay used to wait for spike_planted, so plants never reached the overlay.
        out.push({ name: 'spike_planted', data: { site: str(data) } });
      } else if (n === 'kill_feed') {
        out.push({ name: 'kill_feed', data: parseMaybeJson(data) || {} });
      }
      // kill / assist / headshot / death counters are the local player's only: not relayed.
    },
    body: function (b, events) {
      return { scoreboard: values(b.scoreboard), roster: values(b.roster), map: b.map,
        round_number: b.round_number, round_phase: b.round_phase, match_score: b.match_score, team: b.team,
        observing: b.observing, game_mode: b.game_mode, match_outcome: b.match_outcome,
        pseudo_match_id: b.pseudo_match_id, events: events };
    }
  };

  // Rainbow Six Siege (class 10826). Overwolf documents these features: gep_internal, game_info,
  // match_info, match, roster, kill, death, me, defuser, damage. Score is {blue, orange} with the
  // LOCAL player always on blue, so `score` is relayed as seen from this seat.
  GAMES[10826] = {
    key: 'r6', name: 'Rainbow Six Siege',
    features: ['gep_internal', 'game_info', 'match_info', 'match', 'roster', 'defuser'],
    fresh: function () { return { roster: {}, map: null, game_mode: null, match_id: null, round: null, score: null, phase: null }; },
    info: function (b, d) {
      // Category names vary between GEP builds, so read the documented keys wherever they arrive.
      each(d, function (cat, vals) {
        if (!vals || typeof vals !== 'object') return;
        each(vals, function (k, v) {
          if (/^roster_\d+$/.test(k)) {
            var p = parseMaybeJson(v);
            if (p === null || p === '' || p === 'null') { delete b.roster[k]; return; }   // the player left
            if (p && typeof p === 'object' && (p.player || p.player_id)) b.roster[k] = p;
            return;
          }
          switch (k) {
            case 'map_id': b.map = str(v); break;
            case 'game_mode': { var gm = parseMaybeJson(v); b.game_mode = gm && typeof gm === 'object' ? (gm.mode_name || gm.game_type || gm.playlist || null) : str(v); break; }
            case 'match_id': case 'pseudo_match_id': if (!b.match_id || k === 'match_id') b.match_id = str(v); break;
            case 'number': if (cat === 'round' || cat === 'match') b.round = parseInt(v, 10) || 0; break;
            case 'score': if (cat !== 'players') { var sc = parseMaybeJson(v); if (sc && typeof sc === 'object') b.score = sc; } break;
            case 'phase': b.phase = str(v); break;
          }
        });
      });
    },
    event: function (b, n, data, out) {
      var map = { match_start: 'match_start', match_end: 'match_end', roundstart: 'round_start', roundend: 'round_end' };
      if (map[n]) {
        if (n === 'match_start') { b.roster = {}; b.score = null; b.round = null; }
        out.push(map[n]);
      } else if (n === 'kill_feed') {
        var kf = parseMaybeJson(data) || {};
        out.push({ name: 'kill_feed', data: { attacker: kf.attacker || null, victim: kf.victim || null, weapon: kf.weapon_type || null, headshot: !!kf.headshot } });
      } else if (n === 'defuser_planted' || n === 'defuser_disabled') {
        out.push(n);
      }
    },
    body: function (b, events) {
      var roster = values(b.roster).map(function (p) {
        return { name: p.player || '', player_id: p.player_id || '', team: p.team || '', operator: p.operator || '',
          kills: num(p.kills), deaths: num(p.deaths), assists: num(p.assists), score: num(p.score), is_local: !!p.is_local };
      });
      var sc = b.score || {};
      return { roster: roster, map: b.map, game_mode: b.game_mode, match_id: b.match_id, round: b.round,
        score: { a: num(sc.blue), b: num(sc.orange) },
        operators: roster.map(function (p) { return p.operator; }).filter(Boolean),
        events: events };
    }
  };

  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function values(o) { return Object.keys(o || {}).sort(function (a, b) { return (parseInt(a.replace(/\D/g, ''), 10) || 0) - (parseInt(b.replace(/\D/g, ''), 10) || 0); }).map(function (k) { return o[k]; }); }
  function takeRoster(b, k, v) {
    var p = parseMaybeJson(v);
    if (p && typeof p === 'object' && (p.player_name || p.hero_name || p.name || p.character_name || p.character)) b.roster[k] = p;
  }

  // ── One relay session for the running game ─────────────────────────────────────────────────────
  // classOf(83) → 8; a running game's id is class id * 10 + instance digit.
  function classOf(runningId) { return Math.floor(Number(runningId) / 10); }
  function forRunningGame(runningId) { return GAMES[classOf(runningId)] || null; }

  function Session(game) {
    this.game = game;
    this.buf = game.fresh();
    this.events = [];
    this.dirty = false;
  }
  Session.prototype.onInfo = function (info) {
    var d = info && (info.info || info);
    if (!d || typeof d !== 'object') return;
    this.game.info(this.buf, d);
    this.dirty = true;
  };
  Session.prototype.onEvents = function (e) {
    var self = this;
    ((e && e.events) || []).forEach(function (ev) {
      var before = self.events.length;
      self.game.event(self.buf, String(ev.name || '').toLowerCase(), ev.data, self.events);
      if (self.events.length !== before) self.dirty = true;
    });
  };
  // The body to post now, or null when nothing changed since the last one.
  Session.prototype.take = function () {
    if (!this.dirty && !this.events.length) return null;
    var body = this.game.body(this.buf, this.events);
    this.events = []; this.dirty = false;
    return body;
  };

  // ── Where to send it ───────────────────────────────────────────────────────────────────────────
  // cfg = { mode: 'local' | 'lan', host: '192.168.1.20', port: 3006, code: 'ABCD-EFGH' }
  //   local → the app on this PC, its own API on 127.0.0.1:3000
  //   lan   → the app's opt-in relay listener on another PC, with the pairing code
  function normalizeConfig(cfg) {
    cfg = cfg || {};
    var port = parseInt(cfg.port, 10);
    return {
      mode: cfg.mode === 'lan' ? 'lan' : 'local',
      host: String(cfg.host || '').trim().replace(/^https?:\/\//i, '').replace(/[\/:].*$/, ''),
      port: port >= 1 && port <= 65535 ? port : 3006,
      code: String(cfg.code || '').trim().toUpperCase()
    };
  }
  function target(cfg, gameKey) {
    cfg = normalizeConfig(cfg);
    if (cfg.mode === 'lan') {
      if (!cfg.host || !cfg.code) return null;
      return { url: 'http://' + cfg.host + ':' + cfg.port + '/relay/' + gameKey, headers: { 'X-NE-Relay-Code': cfg.code } };
    }
    return { url: 'http://127.0.0.1:3000/api/' + gameKey + '-gep', headers: {} };
  }
  function helloTarget(cfg) {
    cfg = normalizeConfig(cfg);
    if (cfg.mode === 'lan') return cfg.host && cfg.code ? { url: 'http://' + cfg.host + ':' + cfg.port + '/relay/hello', code: cfg.code } : null;
    return { url: 'http://127.0.0.1:3000/api/relay/hello', code: '' };
  }

  return { GAMES: GAMES, classOf: classOf, forRunningGame: forRunningGame, Session: Session, parseMaybeJson: parseMaybeJson,
    normalizeConfig: normalizeConfig, target: target, helloTarget: helloTarget };
});
