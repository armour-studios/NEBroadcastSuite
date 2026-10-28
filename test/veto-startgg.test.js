// node test/veto-startgg.test.js
// Map Pool > Fill from start.gg: a set's reported games (map + score) onto the map pick board.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { gamesFromSet, mergeIntoBoard } = require('../backend/veto-startgg');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };

const set = { slots: [{ entrant: { id: 11 } }, { entrant: { id: 22 } }], games: [
  { orderNum: 2, stage: { name: 'Lotus' }, winnerId: 22, entrant1Score: 9, entrant2Score: 13 },
  { orderNum: 1, stage: { name: 'Bind' }, winnerId: 11, entrant1Score: 13, entrant2Score: 7 },
  { orderNum: 3, stage: null, winnerId: null } ] };

let g = gamesFromSet(set, '');
ok(g.length === 2 && g[0].name === 'Bind' && g[1].name === 'Lotus', 'games in play order, unreported map skipped');
ok(g[0].score.a === 13 && g[0].score.b === 7 && g[0].winner === 'a', 'slot 1 is blue by default');
g = gamesFromSet(set, '22');
ok(g[0].score.a === 7 && g[0].winner === 'b' && g[1].winner === 'a', 'blue entrant on slot 2 swaps the scores and winner');
ok(gamesFromSet({ slots: [], games: [{ orderNum: 1, stage: { name: 'Ascent' }, entrant1Score: 2, entrant2Score: 13 }] }, '')[0].winner === 'b', 'no winnerId: the higher score wins');

const pool = [{ name: 'Bind', image: '/assets/valorant/maps/bind.webp' }];
let r = mergeIntoBoard([{ name: 'Lotus', action: 'pick', by: 'b', atk: 'a' }, { name: 'Sunset', action: 'decider', atk: 'b' }], gamesFromSet(set, ''), pool, false);
ok(r.maps.map((m) => m.name).join() === 'Bind,Lotus,Sunset', 'played maps first in play order, then the maps still to come');
ok(r.maps[0].image === '/assets/valorant/maps/bind.webp' && r.maps[0].action === 'pick', 'a new map takes the pool art');
ok(r.maps[1].by === 'b' && r.maps[1].atk === 'a' && r.maps[1].winner === 'b', 'an existing map keeps its pick and side, takes the result');
ok(r.maps[2].atk === 'b' && r.maps[2].winner === undefined, 'an unplayed map is untouched');
ok(r.matched === 1 && r.added === 1, 'counts');

r = mergeIntoBoard([{ _id: 'bind', name: 'Bind', action: 'ban' }, { _id: 'lotus', name: 'Lotus', action: 'pick', by: 'b' }, { _id: 'haven', name: 'Haven', action: '' }], gamesFromSet(set, ''), pool, true);
ok(r.maps.length === 3 && r.maps[1].winner === 'b', 'guided board: results only, nothing added or moved');
ok(r.missing.join() === 'Bind' && r.maps[0].winner === undefined, 'guided board: a banned map never takes a result');

const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
ok(/async veto_from_startgg\(msg, ws\)/.test(server) && /stage \{ name \}/.test(server), 'handler asks start.gg for each game\'s map');
console.log('veto-startgg: all ' + pass + ' checks passed');
