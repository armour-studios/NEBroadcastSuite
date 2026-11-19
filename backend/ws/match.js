'use strict';
// The match: teams on air, series score, best-of, game number, active game and player — panel messages (moved out of server.js's message dispatcher).
// Registered by server.js through registerWsHandlers once every declaration there has run, so the
// dependencies below are bound once and can be used directly; values server.js reassigns are
// read and written through ctx (_csManualSwapKey, _smashGameClosed, savedTeams).
let
  GAMES, abbrForTeamName, applyActiveGame, broadcastFullState, cleanTeamAbbr, csCinematicApply,
  csGameTeamsKey, entrantOrgName, finalizeAndResetSeries, gameDefaultColors, persistMatchCrest,
  rebuildCombinedPlayers, resetOvertimeTrigger, retuneRoundLabel, saveAppState, state,
  swapTeamSides, vetoDraws, owDraftLoadMap;
let ctx;
const teamRosters = require('../team-rosters');   // per-game rosters inside one saved team
const series = require('../series');               // series length: Best of 1-99 / First to 1-50
const MATCH_FORMAT = require('../match-format');

// Set the series length and keep what depends on it in range: the game number, each side's wins
// (never past the wins needed) and the match FORMAT string.
function applyBestOf(bo) {
  state.bestOf = bo;
  const need = series.winsNeeded(bo);
  state.game.number = Math.max(1, Math.min(state.game.number, state.bestOf));
  state.series.blue = Math.min(state.series.blue, need);
  state.series.orange = Math.min(state.series.orange, need);
  // Keep the series FORMAT string in step with the global best-of. set_match already syncs the
  // other direction (format → bestOf); without this the reverse drifts, so anything reading
  // match.format — the Lineup card's "Format" row — kept showing a stale BO3 after the producer
  // changed best-of from the Scorecard or Map Pool. Only rewrite an EXISTING bo-style format:
  // if they deliberately set Format to "None" (''), leave that row switched off.
  const curFmt = (state.match && state.match.format) || '';
  if (/^bo\d+$/i.test(curFmt)) state.match.format = series.formatFor(state.bestOf);
  saveAppState();
  broadcastFullState();
}

const handlers = {
  set_default_bo(msg, ws) {
    if (typeof msg.data.bestOf === 'number') state.defaultBestOf = series.clampBestOf(msg.data.bestOf, state.defaultBestOf || 5);
    saveAppState();
  },

  set_follow_set_game(msg, ws) {
    state.followSetGame = !!(msg.data && msg.data.enabled);
    saveAppState();
    broadcastFullState();
  },

  // ── Game & overlay design (theme) ────────────────────────────────────
  set_active_game(msg, ws) {
    const g = msg.data?.game;
    if (g && GAMES[g]) {
      applyActiveGame(g);
      csCinematicApply();
      saveAppState();
      broadcastFullState();
    }
  },

  // A team's seed typed in the team card (leagues with no start.gg event). Shown on the overlays
  // with "Show start.gg seed" on; a different team on that side brings its own (start.gg or none).
  set_team_seed(msg) {
    const d = msg.data || {};
    if (d.side !== 'blue' && d.side !== 'orange') return;
    state.teams[d.side].seed = Math.max(0, Math.min(9999, Math.floor(Number(d.seed) || 0)));
    saveAppState(); broadcastFullState();
  },

  set_team(msg, ws) {
    if (msg.data.side === 'blue' || msg.data.side === 'orange') {
      // A DIFFERENT team arriving without a roster or colour (bracket Go Live, platform sync
      // buttons, the matchup picker) must not inherit the previous team's players and brand
      // colour through the spread below: that is how a stale roster rode onto the facecam rows.
      // Resolve both from the library when the name is a saved team, else fall back to an empty
      // roster and the side's per-game default colour. Same-name writes (abbr/logo edits) keep
      // everything, exactly as before.
      {
        const prevName = String((state.teams[msg.data.side] || {}).name || '').trim().toLowerCase();
        const newName = String(msg.data.name || '').trim().toLowerCase();
        if (newName && newName !== prevName) {
          // The team library is the module-level savedTeams — state.savedTeams is never assigned,
          // so this lookup always missed and a new team arriving without a roster got none.
          const lib = (ctx.savedTeams || []).find((t) => t && String(t.name || '').trim().toLowerCase() === newName);
          // A copy: the match roster gets mutated (vdoStreamId backfill, edits) and must not write
          // through to the saved library team.
          if (!Array.isArray(msg.data.players)) msg.data.players = (lib && Array.isArray(lib.players)) ? lib.players.map((p) => (p && typeof p === 'object' ? { ...p } : p)) : [];
          if (typeof msg.data.color !== 'string') {
            const def = gameDefaultColors(state.activeGame);
            msg.data.color = (lib && typeof lib.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(lib.color))
              ? lib.color : (msg.data.side === 'blue' ? def.a : def.b);
          }
        }
      }
      // A different team: its start.gg seed and entrant id come from the LOADED event's entrant list,
      // never from whoever was on this side before. The spread below used to carry both forward, so
      // renaming a side or picking a team from the library kept the previous team's seed on the HUD
      // (GOAT showed Arepassion's SEED 1). No match in the event = no seed, rather than a wrong one.
      const sidePrev = String((state.teams[msg.data.side] || {}).name || '').trim().toLowerCase();
      const sideNew = String(msg.data.name || '').trim().toLowerCase();
      let seedFix = null;
      if (sideNew !== sidePrev) {
        // the loaded event's own entrant list, whatever platform it is from (Challonge and
        // Challengermode seeds were dropped to 0: this read start.gg's only)
        const plat = state.activeEvent && state.activeEvent.platform;
        const evTeams = (plat && plat !== 'startgg' && state[plat] && Array.isArray(state[plat].eventTeams)) ? state[plat].eventTeams : ((state.startgg && state.startgg.eventTeams) || []);
        const ev = evTeams.find((t) => t && String(t.name || '').trim().toLowerCase() === sideNew);
        seedFix = {
          seed: (ev && Number(ev.seed) > 0) ? Number(ev.seed) : 0,
          entrantId: (ev && ev.startggId) ? String(ev.startggId) : '',
          nameRaw: msg.data.name || '',
        };
      }
      // Preserve color/players already set for this side
      state.teams[msg.data.side] = {
        ...state.teams[msg.data.side],
        ...(seedFix || {}),
        name: msg.data.name || '',
        logo: msg.data.logo || null
      };
      // Carry the saved team's own colour when one is provided (so Team colour-mode reflects it).
      if (typeof msg.data.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(msg.data.color)) {
        state.teams[msg.data.side].color = msg.data.color;
      }
      // Abbreviation: the tag typed on the card wins; blank or absent (queue clicks, bracket Go
      // Live, auto-fill) re-resolves from the library for whoever is NOW on this side, so the
      // spread above can never carry the previous team's tag forward.
      state.teams[msg.data.side].abbr = cleanTeamAbbr(msg.data.abbr) || abbrForTeamName(msg.data.name);
      // A saved team with per-game rosters (every picker sends its whole roster) brings only the
      // game on air's players: Nameless Esports on Rocket League is its Rocket League roster.
      if (Array.isArray(msg.data.players) && teamRosters.usesGameRosters(msg.data.players)) {
        msg.data.players = teamRosters.rosterForGame(msg.data.players, state.activeGame);
      }
      // Optional roster (e.g. picking a seeded start.gg team) → feeds the facecam rows.
      if (Array.isArray(msg.data.players)) {
        state.teams[msg.data.side].players = msg.data.players;
        // New roster → reset the active/on-air player to the first (avoids a stale id).
        state.activePlayer[msg.data.side] = '';
        if (state.observedPlayer && state.observedPlayer.side === msg.data.side) state.observedPlayer = { side: '', playerId: '' };
        rebuildCombinedPlayers();
      }
      // The org is DERIVED from whoever is now on this side, never inherited from whoever was
      // here before. No caller sends one, so spreading the old team forward kept the previous
      // entrant's sponsor: put Agency | Morris on a side and every later unsponsored player on
      // that half read "AGENCY DREDAWG". state.teams[].org feeds exactly two things - the smash
      // and camera-scene sponsor lines, both of which take the roster's shared prefix when
      // start.gg supplies one - so rebuilding it from the roster is the whole truth.
      state.teams[msg.data.side].org = (typeof msg.data.org === 'string')
        ? msg.data.org.trim()
        : entrantOrgName(state.teams[msg.data.side].players || []);
      // Only the Match > Teams logo controls set this (upload / media library / Default). Every
      // other set_team caller - bracket Go Live, queue clicks, swaps - passes the crest it READ,
      // which may itself be stale, so those must never write into the vault.
      if (msg.data.logoChanged === true) persistMatchCrest(msg.data.side);
      retuneRoundLabel();   // producer swapped a side — the pushed set's round may no longer apply
      saveAppState();
      broadcastFullState();
    }
  },

  // Which roster member is the one on the overlay for a side (FGC 1v1 within a multi-player
  // team). playerId '' → the side's first player. The FGC scoreboard reads state.activePlayer.
  set_active_player(msg, ws) {
    if (msg.data && (msg.data.side === 'blue' || msg.data.side === 'orange')) {
      state.activePlayer[msg.data.side] = String(msg.data.playerId || '');
      saveAppState();
      broadcastFullState();
    }
  },

  // Which player the in-game observer is spectating (one across both sides). Empty playerId or
  // no side clears it — the overlay then hides its player plate.
  set_observed_player(msg, ws) {
    const d = msg.data || {};
    const ok = (d.side === 'blue' || d.side === 'orange') && d.playerId;
    state.observedPlayer = ok ? { side: d.side, playerId: String(d.playerId) } : { side: '', playerId: '' };
    saveAppState();
    broadcastFullState();
  },

  adjust_series(msg, ws) {
    // A stock format (Match ▸ Format) owns the score: the stocks taken ARE the series. A +1 from any
    // score button (Dashboard, Live dock, Stream Deck, Control API) is the other team losing a game,
    // a -1 takes the last game back; a plain +1 here would vanish on the next stock result.
    const fmt = MATCH_FORMAT.findPreset(MATCH_FORMAT.pickedId(state));
    if (fmt && fmt.kind === 'stocks' && state.stockBattle && state.stockBattle.drivesSeries && typeof ctx.runWs === 'function'
        && (msg.data.side === 'blue' || msg.data.side === 'orange') && Number(msg.data.delta)) {
      if (Number(msg.data.delta) > 0) ctx.runWs('stock_battle_game', { loser: msg.data.side === 'blue' ? 'orange' : 'blue' });
      else ctx.runWs('stock_battle_undo');
      return;
    }
    // Overwatch and Marvel Rivals count the series from their per-map winners, and every map-winner
    // click recounts it from them: a +1 here (Match card, Stream Deck) used to vanish on the next click.
    // There the button records / removes a map result instead, so both stay in step.
    const mw = state.activeGame === 'overwatch' ? state.owMatch : state.activeGame === 'marvel-rivals' ? state.mrMatch : null;
    if (mw && (msg.data.side === 'blue' || msg.data.side === 'orange') && Number(msg.data.delta)) {
      const ab = msg.data.side === 'blue' ? 'a' : 'b';
      const list = Array.isArray(mw.mapWinners) ? mw.mapWinners.slice() : [];
      if (Number(msg.data.delta) > 0) {
        const need = series.winsNeeded(state.bestOf);
        if (list.filter((w) => w === ab).length < need) {
          let i = list.findIndex((w) => !w); if (i < 0) i = list.length;
          list[i] = ab;
        }
      } else {
        for (let i = list.length - 1; i >= 0; i--) { if (list[i] === ab) { list[i] = null; break; } }
      }
      mw.mapWinners = list;
      const wa = list.filter((w) => w === 'a').length, wb = list.filter((w) => w === 'b').length;
      state.series.blue = wa; state.series.orange = wb;
      state.game.number = Math.max(1, Math.min(state.bestOf || 5, wa + wb + 1));
      saveAppState();
      broadcastFullState();
      return;
    }
    if (msg.data.side === 'blue' || msg.data.side === 'orange') {
      state.series[msg.data.side] = Math.max(0, Math.min(series.winsNeeded(state.bestOf), state.series[msg.data.side] + (msg.data.delta || 0)));
      // Auto-advance the current game to (games played + 1) so producers don't
      // have to bump BOTH the series win and the game number.
      const played = (state.series.blue || 0) + (state.series.orange || 0) + vetoDraws();
      state.game.number = Math.max(1, Math.min(state.bestOf, played + 1));
      saveAppState();
      broadcastFullState();
    }
  },

  // Series/match editor: format, division, per-map results.
  set_match(msg, ws) {
    const p = msg.data || {};
    if (typeof p.format === 'string') {
      state.match.format = p.format;
      const bo = series.bestOfFromFormat(p.format);   // 'bo10', 'bo25', 'ft4' (Bo7)
      if (bo) state.bestOf = bo;   // keep the legacy best-of in sync with the format
    }
    if (typeof p.seriesVisible === 'boolean') state.match.seriesVisible = p.seriesVisible;
    if (typeof p.division === 'string') state.match.division = p.division;
    if (Array.isArray(p.maps)) {
      state.match.maps = p.maps.slice(0, series.MAX_BEST_OF).map((m) => ({
        name: typeof m.name === 'string' ? m.name : '',
        scoreA: Math.max(0, Number(m.scoreA) || 0),
        scoreB: Math.max(0, Number(m.scoreB) || 0),
        played: !!m.played
      }));
    }
    saveAppState();
    broadcastFullState();
  },

  // Series wording on every overlay: 'bo' = Best of N, 'ft' = First to N wins (Overwatch, FGC).
  set_series_label(msg) {
    const v = msg.data && msg.data.label;
    if (v !== 'bo' && v !== 'ft') return;
    state.seriesLabel = v;
    if (state.owMatch) state.owMatch.seriesLabel = v;
    saveAppState();
    broadcastFullState();
  },

  // Any whole Best of from 1 to 99, even ones (a Bo10 can end 5-5: a draw).
  set_best_of(msg, ws) {
    // junk (a blank box, "abc") is ignored, not turned into a Bo5 behind the producer's back
    const n = series.clampBestOf(msg.data && msg.data.value, 0);
    if (!n) return;
    applyBestOf(n);
  },

  // First to N (1-50) is played as Best of 2N-1 and worded 'First to' on every overlay.
  set_first_to(msg) {
    const n = series.clampFirstTo(msg.data && msg.data.value, 0);
    if (!n) return;
    state.seriesLabel = 'ft';
    if (state.owMatch) state.owMatch.seriesLabel = 'ft';
    applyBestOf(series.bestOfForFirstTo(n));
  },

  adjust_game_number(msg, ws) {
    state.game.number = Math.max(1, Math.min(state.bestOf, state.game.number + (msg.data.delta || 0)));
    saveAppState();
    broadcastFullState();
  },


  reset_series(msg, ws) {
    ctx._smashGameClosed = false;
    finalizeAndResetSeries();
    saveAppState();
    broadcastFullState();
  },

  swap_teams(msg, ws) {
    swapTeamSides();
    // The Overwatch ban editor holds the current map's bans by side: reload it from the swapped
    // per-map bans, so its next edit doesn't write them back under the old side.
    if (state.draft && (state.draft.game === 'overwatch' || state.draft.game === 'marvel-rivals') && typeof owDraftLoadMap === 'function') owDraftLoadMap();
    // CS2 with auto team names: the next GSI tick would put the game's names straight back and
    // leave the logos crossed. Hold the producer's swap until the game reports different names.
    if (state.activeGame === 'csgo' && state.autoTeamsFromGame) ctx._csManualSwapKey = csGameTeamsKey();
    saveAppState();
    broadcastFullState();
  },

  reset_all(msg, ws) {
    state.eventName = '';
    state.eventNameSlug = '';
    // (the overlay font is a look setting, not match data: it stays)
    state.banner = { ...state.banner, visible: false };
    // The prompt promises a reset of MATCH data. The caster library, VDO rooms, shifts, staff and
    // API key, and the banner / ticker content are set-up that outlives a match — replacing those
    // objects wholesale used to wipe all of it. Clear only what belongs to the show on the desk.
    state.casters = { ...state.casters, visible: true, list: [], lowerThird: '', lineup: [], autoFillSuppress: [] };
    // Looks (Title only, the winner's style, the matchup look, real names, bench) stay; only the
    // match's own content goes. Replacing these objects wholesale reset them, and real names
    // then went off for good at the next intro edit.
    state.breakScreen = { ...state.breakScreen, visible: false, title: 'STARTING SOON', message: '', endsAt: null, frozenSeconds: null, thenScene: '' };
    state.ticker = { ...state.ticker, visible: false };
    state.spotlight = { ...state.spotlight, visible: false, playerName: '' };
    state.winner = { ...state.winner, visible: false, side: '', name: '', logo: null, color: '', subtitle: '' };
    delete state.winner.frozen;
    state.intro  = { ...state.intro, visible: false, side: 'blue', title: '' };
    state.veto   = { visible: false, title: state.veto.title || '', maps: [] };
    state.draft  = { ...state.draft, visible: false, ops: [], turn: null, complete: false };
    state.bestOf = 5;
    // the game's own side colours (Rocket League's blue / orange were forced on every game)
    const dc = gameDefaultColors(state.activeGame) || { a: '#055fdb', b: '#e97139' };
    state.teams = {
      blue:   { ...state.teams.blue,   name: 'BLUE TEAM',   logo: null, color: dc.a, abbr: null, players: [], seed: null, entrantId: null, org: '' },
      orange: { ...state.teams.orange, name: 'ORANGE TEAM', logo: null, color: dc.b, abbr: null, players: [], seed: null, entrantId: null, org: '' }
    };
    if (state.activePlayer) state.activePlayer = { blue: '', orange: '' };
    // Overwatch / Marvel Rivals map results and hero bans are match data too: left behind, map 1's
    // old bans reloaded onto the board and the next map-winner click recounted the old series.
    if (state.owMatch) state.owMatch = { ...state.owMatch, mapWinners: [], bansByMap: [], currentMapIdx: 0 };
    if (state.mrMatch) state.mrMatch = { ...state.mrMatch, mapWinners: [], bansByMap: [] };
    state.series = { blue: 0, orange: 0 };
    state.game = { blueScore: 0, orangeScore: 0, time: 300, isOT: false, number: 1 };
    resetOvertimeTrigger();
    state.awaitingKickoff = false;
    state.view = 'hud';
    state.playerCache = {};
    state.players = [];

    saveAppState();
    broadcastFullState();
  },
};

module.exports = function createMatchHandlers(c) {
  ctx = c;
  ({
    GAMES, abbrForTeamName, applyActiveGame, broadcastFullState, cleanTeamAbbr,
    csCinematicApply, csGameTeamsKey, entrantOrgName, finalizeAndResetSeries,
    gameDefaultColors, persistMatchCrest, rebuildCombinedPlayers, resetOvertimeTrigger,
    retuneRoundLabel, saveAppState, state, swapTeamSides, vetoDraws, owDraftLoadMap
  } = c);
  return handlers;
};
