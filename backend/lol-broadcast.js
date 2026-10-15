'use strict';
// League broadcast layer: what a broadcast HUD needs beyond the raw scoreboard, all derived from the
// Live Client Data API (port 2999) the app already polls (backend/lol-live.js).
//
//   timers    objective timers: dragon / elder respawns, baron, herald and void grubs windows,
//             inhibitor respawns. Respawn times come from the kill events; FIRST spawn times are not
//             in the API at all, so they come from OBJECTIVE_RULES (changes with the season: the
//             producer can override them, state.lol.objectiveRules).
//   buffs     baron / elder buff countdowns for the team that took it
//   killfeed  the last kills, champion to champion
//   moments   one-off broadcast beats, each reported once: first blood, multikills, ace, objectives
//             (stolen or not), first tower, inhibitors, completed legendary items, levels 6/11/16
//   goldHistory  [gameTime, goldDiff] every 15 game seconds, for the gold graph
//
// Event names and fields are Riot's (liveclientdata_events.json): GameStart, MinionsSpawning,
// FirstBrick, TurretKilled, InhibKilled, DragonKill {DragonType, Stolen}, HeraldKill, BaronKill,
// ChampionKill {VictimName, KillerName, Assisters}, Multikill {KillStreak}, Ace {Acer, AcingTeam},
// plus FirstBlood {Recipient} and HordeKill (void grubs) seen on current patches.

// First spawns and respawns, in game seconds. Respawns are stable; first spawns move between seasons.
const OBJECTIVE_RULES = {
  dragon: { first: 300, respawn: 300 },
  elder:  { afterSoul: 360, respawn: 360 },
  baron:  { first: 1500, respawn: 360, buff: 180 },
  herald: { first: 900, despawn: 1485 },
  grubs:  { first: 480, despawn: 885, count: 3 },
  inhib:  { respawn: 300 },
  elderBuff: 150
};
const GOLD_SAMPLE_EVERY = 15;
const LEGENDARY_PRICE = 2500;     // completed item threshold (live data reports each item's total price)
const LEVEL_MOMENTS = [6, 11, 16];
const STREAK_NAME = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 4: 'QUADRA KILL', 5: 'PENTAKILL' };

function rulesWith(over) {
  const r = JSON.parse(JSON.stringify(OBJECTIVE_RULES));
  if (over && typeof over === 'object') {
    for (const k of Object.keys(r)) {
      if (over[k] && typeof over[k] === 'object') {
        for (const f of Object.keys(r[k])) { const v = Number(over[k][f]); if (Number.isFinite(v) && v >= 0) r[k][f] = v; }
      } else if (typeof r[k] === 'number' && Number.isFinite(Number(over[k]))) r[k] = Number(over[k]);
    }
  }
  return r;
}
const sideOf = (team) => (team === 'CHAOS' ? 'red' : 'blue');
const truthy = (v) => v === true || String(v).toLowerCase() === 'true';
function laneOf(name) { const m = String(name || '').match(/_([LCR])\d/); return m ? ({ L: 'top', C: 'mid', R: 'bot' })[m[1]] : ''; }
// A turret/inhibitor name says whose structure it was: T1 = ORDER (blue), T2 = CHAOS (red).
function structureOwner(name) { return /_T1_/.test(name) ? 'blue' : /_T2_/.test(name) ? 'red' : ''; }

// ── Timers + buffs: a pure function of the event list and the clock ──────────────────────────────
function computeTimers(events, gameTime, teamOf, over) {
  const R = rulesWith(over);
  const t = Math.max(0, Number(gameTime) || 0);
  let lastDragon = null, lastBaron = null, lastElder = null, heraldTaken = false, grubs = 0;
  const dragonsBy = { blue: [], red: [] };
  let soulAt = null, soulSide = '';
  const inhibs = [], buffs = [];
  for (const ev of events || []) {
    const at = Number(ev.EventTime) || 0, n = ev.EventName;
    const side = teamOf(ev.KillerName);
    if (n === 'DragonKill') {
      if (ev.DragonType === 'Elder') {
        lastElder = at;
        if (side) buffs.push({ kind: 'elder', side, endsAt: at + R.elderBuff });
      } else {
        lastDragon = at;
        if (side) {
          dragonsBy[side].push(ev.DragonType || '');
          if (!soulAt && dragonsBy[side].length >= 4) { soulAt = at; soulSide = side; }
        }
      }
    } else if (n === 'BaronKill') {
      lastBaron = at;
      if (side) buffs.push({ kind: 'baron', side, endsAt: at + R.baron.buff });
    } else if (n === 'HeraldKill') heraldTaken = true;
    else if (n === 'HordeKill' || n === 'VoidgrubKill') grubs++;
    else if (n === 'InhibKilled') {
      const owner = structureOwner(ev.InhibKilled || '');
      const lane = laneOf(ev.InhibKilled);
      // A lane's inhibitor can fall again later: keep only its latest fall.
      for (let i = inhibs.length - 1; i >= 0; i--) if (inhibs[i].owner === owner && inhibs[i].lane === lane) inhibs.splice(i, 1);
      inhibs.push({ owner, lane, respawnAt: at + R.inhib.respawn });
    }
  }
  const out = [];
  // Dragon until a soul is claimed, then the Elder Dragon takes its place.
  if (!soulAt) {
    const at = lastDragon == null ? R.dragon.first : lastDragon + R.dragon.respawn;
    out.push({ key: 'dragon', label: 'Dragon', state: t >= at ? 'alive' : 'respawn', at });
  } else {
    const at = lastElder != null && lastElder > soulAt ? lastElder + R.elder.respawn : soulAt + R.elder.afterSoul;
    out.push({ key: 'elder', label: 'Elder', state: t >= at ? 'alive' : 'respawn', at, soul: soulSide });
  }
  {
    const at = lastBaron == null ? R.baron.first : lastBaron + R.baron.respawn;
    out.push({ key: 'baron', label: 'Baron', state: t >= at ? 'alive' : 'respawn', at });
  }
  if (!heraldTaken && t < R.herald.despawn) out.push({ key: 'herald', label: 'Herald', state: t >= R.herald.first ? 'alive' : 'respawn', at: R.herald.first });
  if (grubs < R.grubs.count && t < R.grubs.despawn) out.push({ key: 'grubs', label: 'Void Grubs', state: t >= R.grubs.first ? 'alive' : 'respawn', at: R.grubs.first });
  return {
    timers: out,
    inhibs: inhibs.filter((i) => i.respawnAt > t),
    buffs: buffs.filter((b) => b.endsAt > t)
  };
}

// ── Stateful tracker: moments (each reported once), kill feed, gold history ──────────────────────
class LolTracker {
  constructor() { this.reset(); }
  reset() {
    this.lastEventId = -1;
    this.lastGameTime = 0;
    this.items = {};        // player name -> Set of completed item ids already seen
    this.levels = {};       // player name -> last level seen
    this.primed = false;    // first poll of a game: remember the state, announce nothing
    this.goldHistory = [];
    this.lastSampleAt = -GOLD_SAMPLE_EVERY;
  }
  // raw = the allgamedata payload; norm = normalizeGameData(raw); goldDiff = the diff in use (OCR or est).
  update(raw, norm, goldDiff, over) {
    const events = (raw && raw.events && raw.events.Events) || [];
    const gameTime = Number(norm.gameTime) || 0;
    // A new game: the clock went backwards a lot, or the event list restarted below what we've seen.
    const lastId = events.length ? Number(events[events.length - 1].EventID) : -1;
    if (gameTime + 30 < this.lastGameTime || (this.lastEventId >= 0 && events.length && lastId < this.lastEventId)) this.reset();
    this.lastGameTime = gameTime;

    const players = norm.players || [];
    const byName = {};
    players.forEach((p) => { byName[p.name] = p; });
    const teamOf = (name) => (byName[name] ? sideOf(byName[name].team) : '');
    const champ = (name) => (byName[name] ? byName[name].champion : '') || String(name || '').replace(/^(Turret|Minion|SRU_|Barracks).*$/i, '');

    // Moments from new events.
    const moments = [];
    for (const ev of events) {
      const id = Number(ev.EventID);
      if (!(id > this.lastEventId)) continue;
      this.lastEventId = id;
      if (!this.primed) continue;   // joining mid-game: the backlog is not news
      const at = Math.floor(Number(ev.EventTime) || 0), n = ev.EventName;
      const side = teamOf(ev.KillerName);
      if (n === 'FirstBlood') { const who = ev.Recipient || ev.KillerName; moments.push({ kind: 'firstblood', at, side: teamOf(who), player: who, champion: champ(who) }); }
      else if (n === 'Multikill' && Number(ev.KillStreak) >= 2) moments.push({ kind: 'multikill', at, side, player: ev.KillerName, champion: champ(ev.KillerName), streak: Number(ev.KillStreak), label: STREAK_NAME[Math.min(5, Number(ev.KillStreak))] });
      else if (n === 'Ace') moments.push({ kind: 'ace', at, side: sideOf(ev.AcingTeam), player: ev.Acer || '' });
      else if (n === 'DragonKill') moments.push({ kind: ev.DragonType === 'Elder' ? 'elder' : 'dragon', at, side, dragon: ev.DragonType || '', stolen: truthy(ev.Stolen), player: ev.KillerName });
      else if (n === 'BaronKill') moments.push({ kind: 'baron', at, side, stolen: truthy(ev.Stolen), player: ev.KillerName });
      else if (n === 'HeraldKill') moments.push({ kind: 'herald', at, side, stolen: truthy(ev.Stolen), player: ev.KillerName });
      else if (n === 'FirstBrick') moments.push({ kind: 'firsttower', at, side, player: ev.KillerName });
      else if (n === 'InhibKilled') { const owner = structureOwner(ev.InhibKilled || ''); moments.push({ kind: 'inhib', at, side: owner === 'blue' ? 'red' : owner === 'red' ? 'blue' : side, lane: laneOf(ev.InhibKilled) }); }
    }

    // Completed items and level milestones, from the scoreboard (no event exists for either).
    for (const p of players) {
      const done = new Set((p.items || []).filter((it) => it && it.id && (it.price || 0) >= LEGENDARY_PRICE).map((it) => it.id));
      const seen = this.items[p.name];
      if (this.primed && seen) {
        for (const it of p.items || []) {
          if (it && done.has(it.id) && !seen.has(it.id)) moments.push({ kind: 'item', at: gameTime, side: sideOf(p.team), player: p.name, champion: p.champion, itemId: it.id, item: it.name || '' });
        }
        const before = this.levels[p.name] || 0;
        for (const lv of LEVEL_MOMENTS) if (before < lv && p.level >= lv) moments.push({ kind: 'level', at: gameTime, side: sideOf(p.team), player: p.name, champion: p.champion, level: lv });
      }
      this.items[p.name] = done;
      this.levels[p.name] = p.level || 0;
    }
    this.primed = true;

    // Kill feed: the last 5 champion kills.
    const killfeed = events.filter((e) => e.EventName === 'ChampionKill').slice(-5).map((e) => ({
      at: Math.floor(Number(e.EventTime) || 0), side: teamOf(e.KillerName) || (teamOf(e.VictimName) === 'blue' ? 'red' : 'blue'),
      killer: e.KillerName || '', killerChamp: champ(e.KillerName), victim: e.VictimName || '', victimChamp: champ(e.VictimName),
      assists: (e.Assisters || []).length
    }));

    // Gold history.
    if (gameTime - this.lastSampleAt >= GOLD_SAMPLE_EVERY) {
      this.goldHistory.push([gameTime, Math.round(Number(goldDiff) || 0)]);
      if (this.goldHistory.length > 400) this.goldHistory.shift();
      this.lastSampleAt = gameTime;
    }

    const tm = computeTimers(events, gameTime, teamOf, over);
    return { moments, killfeed, goldHistory: this.goldHistory.slice(), timers: tm.timers, inhibs: tm.inhibs, buffs: tm.buffs };
  }
}

module.exports = { OBJECTIVE_RULES, rulesWith, computeTimers, LolTracker, STREAK_NAME, LEGENDARY_PRICE };
