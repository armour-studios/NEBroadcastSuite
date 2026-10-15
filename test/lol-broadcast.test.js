// node test/lol-broadcast.test.js
// League broadcast layer (backend/lol-broadcast.js) and the Replay API body (backend/lol-replay.js),
// driven with Live Client Data payloads shaped as Riot documents them (liveclientdata_events.json).
'use strict';
const assert = require('assert');
const { computeTimers, LolTracker, OBJECTIVE_RULES, rulesWith } = require('../backend/lol-broadcast');
const { normalizeGameData } = require('../backend/lol-live');
const replay = require('../backend/lol-replay');

let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };

const P = (summonerName, team, championName, level, items, k = 0) => ({ summonerName, team, championName, level, items, scores: { kills: k, deaths: 0, assists: 0, creepScore: 100 }, summonerSpells: {} });
function game(t, events, players) {
  return {
    gameData: { gameTime: t, mapNumber: 11, gameMode: 'CLASSIC' },
    events: { Events: events },
    allPlayers: players || [
      P('Faker', 'ORDER', 'Azir', 9, [{ itemID: 3020, price: 1100, slot: 0 }]),
      P('Oner', 'ORDER', 'Viego', 9, []),
      P('Chovy', 'CHAOS', 'Akali', 9, []),
      P('Canyon', 'CHAOS', 'Kindred', 9, [])
    ]
  };
}
const teamOf = (n) => ({ Faker: 'blue', Oner: 'blue', Chovy: 'red', Canyon: 'red' })[n] || '';
const E = (id, t, name, extra) => Object.assign({ EventID: id, EventTime: t, EventName: name }, extra || {});

// ── Timers ──
{
  let r = computeTimers([], 120, teamOf);
  const tm = (k) => r.timers.find((x) => x.key === k);
  ok(tm('dragon').state === 'respawn' && tm('dragon').at === OBJECTIVE_RULES.dragon.first, 'dragon waits for its first spawn');
  ok(tm('baron').at === OBJECTIVE_RULES.baron.first && tm('grubs') && tm('herald'), 'baron / grubs / herald listed early');
  r = computeTimers([E(1, 400, 'DragonKill', { DragonType: 'Fire', Stolen: 'False', KillerName: 'Oner' })], 500, teamOf);
  ok(tm('dragon').state === 'respawn' && tm('dragon').at === 400 + OBJECTIVE_RULES.dragon.respawn, 'dragon respawns 5:00 after the kill');
  const four = [1, 2, 3, 4].map((i) => E(i, 300 * i + 60, 'DragonKill', { DragonType: 'Water', KillerName: 'Chovy' }));
  r = computeTimers(four, 1400, teamOf);
  ok(!tm('dragon') && tm('elder') && tm('elder').soul === 'red' && tm('elder').at === 1260 + OBJECTIVE_RULES.elder.afterSoul, 'a soul swaps the dragon timer for the elder');
  r = computeTimers([E(1, 1600, 'BaronKill', { KillerName: 'Faker', Stolen: 'True' })], 1650, teamOf);
  ok(tm('baron').at === 1600 + 360 && r.buffs.length === 1 && r.buffs[0].side === 'blue' && r.buffs[0].endsAt === 1780, 'baron respawn and the blue buff');
  r = computeTimers([E(1, 1600, 'BaronKill', { KillerName: 'Faker' })], 1790, teamOf);
  ok(r.buffs.length === 0, 'the buff runs out');
  r = computeTimers([E(1, 700, 'HeraldKill', { KillerName: 'Canyon' })], 1000, teamOf);
  ok(!tm('herald'), 'herald taken is gone');
  r = computeTimers([1, 2, 3].map((i) => E(i, 500 + i, 'HordeKill', { KillerName: 'Oner' })), 600, teamOf);
  ok(!tm('grubs'), 'all three grubs taken');
  r = computeTimers([E(1, 1800, 'InhibKilled', { InhibKilled: 'Barracks_T2_C1', KillerName: 'Faker' })], 1900, teamOf);
  ok(r.inhibs.length === 1 && r.inhibs[0].owner === 'red' && r.inhibs[0].lane === 'mid' && r.inhibs[0].respawnAt === 2100, 'red mid inhibitor down, respawns in 5:00');
  r = computeTimers([E(1, 1800, 'InhibKilled', { InhibKilled: 'Barracks_T2_C1' })], 2101, teamOf);
  ok(r.inhibs.length === 0, 'inhibitor back up');
  r = computeTimers([], 120, teamOf, { baron: { first: 1200 } });
  ok(tm('baron').at === 1200 && rulesWith({ baron: { first: 1200 } }).baron.respawn === 360, 'producer override of a first spawn');
}

// ── Moments, kill feed, gold history ──
{
  const tr = new LolTracker();
  const ev0 = [E(0, 0, 'GameStart'), E(1, 65, 'MinionsSpawning')];
  let raw = game(100, ev0);
  let r = tr.update(raw, normalizeGameData(raw), 0);
  ok(r.moments.length === 0, 'first poll announces nothing (no backlog)');

  const ev1 = ev0.concat([
    E(2, 190, 'ChampionKill', { VictimName: 'Chovy', KillerName: 'Faker', Assisters: ['Oner'] }),
    E(3, 190, 'FirstBlood', { Recipient: 'Faker' }),
    E(4, 400, 'DragonKill', { DragonType: 'Fire', Stolen: 'True', KillerName: 'Canyon' }),
    E(5, 420, 'ChampionKill', { VictimName: 'Faker', KillerName: 'Chovy', Assisters: [] }),
    E(6, 421, 'ChampionKill', { VictimName: 'Oner', KillerName: 'Chovy', Assisters: [] }),
    E(7, 421, 'Multikill', { KillerName: 'Chovy', KillStreak: 2 }),
    E(8, 600, 'FirstBrick', { KillerName: 'Oner' })
  ]);
  raw = game(605, ev1, [
    P('Faker', 'ORDER', 'Azir', 11, [{ itemID: 3020, price: 1100, slot: 0 }, { itemID: 6655, price: 2900, slot: 1, displayName: "Luden's Companion" }]),
    P('Oner', 'ORDER', 'Viego', 10, []),
    P('Chovy', 'CHAOS', 'Akali', 11, []),
    P('Canyon', 'CHAOS', 'Kindred', 9, [])
  ]);
  r = tr.update(raw, normalizeGameData(raw), 1500);
  const kinds = r.moments.map((m) => m.kind);
  ok(kinds.includes('firstblood') && r.moments.find((m) => m.kind === 'firstblood').side === 'blue' && r.moments.find((m) => m.kind === 'firstblood').champion === 'Azir', 'first blood: blue, Azir');
  const drg = r.moments.find((m) => m.kind === 'dragon');
  ok(drg && drg.side === 'red' && drg.stolen === true && drg.dragon === 'Fire', 'stolen infernal by red');
  const mk = r.moments.find((m) => m.kind === 'multikill');
  ok(mk && mk.label === 'DOUBLE KILL' && mk.side === 'red', 'double kill');
  ok(kinds.includes('firsttower') && r.moments.find((m) => m.kind === 'firsttower').side === 'blue', 'first tower by blue');
  const item = r.moments.find((m) => m.kind === 'item');
  ok(item && item.itemId === 6655 && item.champion === 'Azir' && !r.moments.some((m) => m.kind === 'item' && m.itemId === 3020), 'completed legendary item, boots ignored');
  const lv = r.moments.filter((m) => m.kind === 'level').map((m) => m.champion + m.level).sort();
  ok(lv.join() === 'Akali11,Azir11', 'level 11 milestones (9 -> 11); 9 -> 10 is not one: ' + lv.join());
  ok(r.killfeed.length === 3 && r.killfeed[2].killerChamp === 'Akali' && r.killfeed[2].victimChamp === 'Viego' && r.killfeed[0].assists === 1, 'kill feed, champion to champion');
  ok(r.goldHistory.length === 2 && r.goldHistory[1][0] === 605 && r.goldHistory[1][1] === 1500, 'gold history sampled');

  r = tr.update(raw, normalizeGameData(raw), 1500);
  ok(r.moments.length === 0, 'the same poll again: nothing new');
  raw = game(10, [E(0, 0, 'GameStart')]);
  r = tr.update(raw, normalizeGameData(raw), 0);
  ok(r.moments.length === 0 && r.goldHistory.length === 1, 'a new game resets (clock went back)');
}

// ── Replay API body ──
{
  const on = replay.renderBody(true, { scoreboard: true, timeline: true, minimap: false });
  ok(on.interfaceScoreboard === false && on.interfaceTimeline === false && on.interfaceMinimap === true, 'hidden pieces off, the rest shown');
  const off = replay.renderBody(false, { scoreboard: true });
  ok(Object.values(off).every((v) => v === true), 'turning it off shows everything again');
  ok(Object.values(replay.PIECES).every((p) => /^interface[A-Z]/.test(p)), 'League Director property names');
}

console.log('lol-broadcast: all ' + pass + ' checks passed');
