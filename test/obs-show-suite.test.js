'use strict';
// node test/obs-show-suite.test.js
// "Build show scenes" (backend/obs-show-suite.js) builds the production suite (obs/show-suite.js)
// in the producer's current scene collection, against a fake obs-websocket that models scenes,
// inputs, nested scenes, item order (index 0 = bottom) and the canvas size. The desk camera
// rectangles are measured from the overlays (scripts/measure-desk-holes.js re-checks them).
const assert = require('assert');
const SUITE = require('../obs/show-suite');
const { buildShowSuite, reframeFromHoles } = require('../backend/obs-show-suite');

function fakeObs(opts = {}) {
  const scenes = new Map();   // name -> [{id, source, enabled, locked, transform}]
  const inputs = new Map();   // name -> { kind, settings }
  let nextId = 1;
  (opts.scenes || ['Scene']).forEach((s) => scenes.set(s, []));
  const calls = [];
  const obs = {
    calls, scenes, inputs,
    async call(type, d = {}) {
      calls.push(type);
      const items = (n) => { if (!scenes.has(n)) throw new Error('no scene ' + n); return scenes.get(n); };
      switch (type) {
        case 'GetSceneList': return { scenes: [...scenes.keys()].map((sceneName) => ({ sceneName })) };
        case 'GetInputList': return { inputs: [...inputs.keys()].map((inputName) => ({ inputName })) };
        case 'GetVideoSettings': return { baseWidth: opts.cw || 1920, baseHeight: opts.ch || 1080 };
        case 'CreateScene': if (scenes.has(d.sceneName)) throw new Error('exists'); scenes.set(d.sceneName, []); return {};
        case 'CreateInput': {
          if (inputs.has(d.inputName) || scenes.has(d.inputName)) throw new Error('name taken');
          if (opts.noGameCapture && d.inputKind === 'game_capture') throw new Error('kind not available');
          inputs.set(d.inputName, { kind: d.inputKind, settings: { ...d.inputSettings } });
          const it = { id: nextId++, source: d.inputName, enabled: d.sceneItemEnabled !== false };
          items(d.sceneName).push(it);
          return { sceneItemId: it.id };
        }
        case 'CreateSceneItem': {
          if (!inputs.has(d.sourceName) && !scenes.has(d.sourceName)) throw new Error('no source ' + d.sourceName);
          const it = { id: nextId++, source: d.sourceName, enabled: d.sceneItemEnabled !== false };
          items(d.sceneName).push(it);
          return { sceneItemId: it.id };
        }
        case 'SetInputSettings': Object.assign(inputs.get(d.inputName).settings, d.inputSettings); return {};
        case 'GetSceneItemList': return { sceneItems: items(d.sceneName).map((x, i) => ({ sceneItemId: x.id, sourceName: x.source, sceneItemIndex: i, sceneItemEnabled: x.enabled })) };
        case 'GetSceneItemLocked': return { sceneItemLocked: !!items(d.sceneName).find((x) => x.id === d.sceneItemId).locked };
        case 'GetSceneItemTransform': return { sceneItemTransform: items(d.sceneName).find((x) => x.id === d.sceneItemId).transform || {} };
        case 'SetSceneItemIndex': {
          const arr = items(d.sceneName);
          const [it] = arr.splice(arr.findIndex((x) => x.id === d.sceneItemId), 1);
          arr.splice(d.sceneItemIndex, 0, it);
          return {};
        }
        case 'SetSceneItemEnabled': items(d.sceneName).find((x) => x.id === d.sceneItemId).enabled = d.sceneItemEnabled; return {};
        case 'SetSceneItemLocked': items(d.sceneName).find((x) => x.id === d.sceneItemId).locked = d.sceneItemLocked; return {};
        case 'SetSceneItemTransform': items(d.sceneName).find((x) => x.id === d.sceneItemId).transform = d.sceneItemTransform; return {};
        default: throw new Error('unexpected ' + type);
      }
    }
  };
  return obs;
}
const order = (obs, s) => obs.scenes.get(s).map((x) => x.source);
const item = (obs, s, src) => obs.scenes.get(s).find((x) => x.source === src);
const BASE = 'http://localhost:3000';
const GFX = SUITE.SOURCES.gfx.name;
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };

(async () => {
  // The definition itself: every layer points at a known source or a suite scene; frames fit the canvas.
  const names = new Set(SUITE.SCENES.filter((s) => s.name).map((s) => s.name));
  SUITE.SCENES.forEach((sc) => (sc.layers || []).forEach((l) => {
    ok(/^=>/.test(l.src) ? names.has(l.src) : !!SUITE.SOURCES[l.src], sc.name + ': layer ' + l.src + ' exists');
    if (l.frame) { const [x, y, w, h] = l.frame; ok(x >= 0 && y >= 0 && x + w <= 1920 && y + h <= 1080 && w > 0 && h > 0, sc.name + ' frame inside the canvas'); }
  }));
  // gfx.html already draws these: a separate source next to it would show them twice.
  const GFX_LAYERS = ['/countdown.html', '/winner.html', '/intro.html', '/bracket.html', '/standings.html', '/mapscreen.html', '/ticker.html', '/watchlist.html'];
  Object.values(SUITE.SOURCES).forEach((s) => ok(!s.url || !GFX_LAYERS.includes(s.url.split('?')[0]), 'no gfx.html layer as its own source: ' + s.url));

  // Fresh build next to the producer's own scene.
  let obs = fakeObs({ scenes: ['My Scene'] });
  let r = await buildShowSuite(obs, BASE, { inGame: 'My Scene' });
  ok(r.failed.length === 0, 'nothing failed: ' + JSON.stringify(r.failed));
  ok(r.created.length === names.size, 'every suite scene created');
  ok(JSON.stringify([...obs.scenes.keys()].slice(1)) === JSON.stringify(SUITE.SCENES.map((s) => s.divider || s.name)), 'scene list in suite order, after the producer scene');
  ok(order(obs, 'My Scene').length === 0, 'the producer scene is untouched');
  SUITE.SCENES.filter((s) => s.name && !s.util).forEach((s) => ok(order(obs, s.name).slice(-1)[0] === GFX, s.name + ' has Live Graphics on top'));
  ok(order(obs, 'In Game')[0] === 'Game Capture', 'game capture at the bottom of In Game');
  ok(obs.inputs.get('Game Capture').kind === 'game_capture', 'a real game capture');
  ok(obs.inputs.get(GFX).settings.url === BASE + '/gfx.html', 'Live Graphics points at this app');
  ok(obs.inputs.get('[CAM] Desk 1').settings.reroute_audio === true, 'each camera has its own audio fader');
  ok(obs.inputs.get(GFX).settings.reroute_audio === false, 'graphics carry no audio');
  // One input per source, shared.
  const used = new Set(); SUITE.SCENES.forEach((s) => (s.layers || []).forEach((l) => { if (!/^=>/.test(l.src)) used.add(SUITE.SOURCES[l.src].name); }));
  ok(obs.inputs.size === used.size, 'one shared input per source (' + obs.inputs.size + ')');
  // Cameras framed into the measured desk holes, cover-fit and cropped, locked.
  const d1 = item(obs, 'DuoCam Row', '=> Desk Cam 2');
  ok(d1.transform.boundsType === 'OBS_BOUNDS_SCALE_OUTER' && d1.transform.cropToBounds === true && d1.locked === true, 'desk camera cover-fit, cropped, locked');
  ok(d1.transform.positionX === 968 && d1.transform.positionY === 242 && d1.transform.boundsWidth === 928 && d1.transform.boundsHeight === 522, 'DuoCam Row cam 2 in its hole');
  ok(order(obs, 'Quad Desk').indexOf('=> Desk Cam 4') < order(obs, 'Quad Desk').indexOf('[DESK] Quad Desk'), 'cameras sit under the desk overlay');
  ok(item(obs, 'Starting Soon', '[GFX] Countdown Bar').enabled === false && item(obs, 'Starting Soon', '[GFX] Intermission').enabled === true, 'optional layers start hidden');
  ok(order(obs, '=> Music').length === 0 && order(obs, 'Starting Soon').includes('=> Music'), 'music is one nested scene for the producer to fill');
  ok(!r.mapping.inGame && r.mapping.casters === 'DuoCam Row' && r.mapping.break === 'Starting Soon' && r.mapping.replay === 'Replay', 'empty moments mapped, the producer\'s kept');

  // Second run: nothing duplicated; a producer layer stays; a deleted suite layer comes back in place.
  const inputCount = obs.inputs.size;
  obs.scenes.get('In Game').push({ id: 999, source: 'My Webcam', enabled: true });
  obs.inputs.set('My Webcam', { kind: 'dshow_input', settings: {} });
  const gi = obs.scenes.get('Analyst Desk');
  gi.splice(gi.findIndex((x) => x.source === '=> Desk Cam 3'), 1);
  r = await buildShowSuite(obs, BASE, Object.assign({ inGame: 'My Scene' }, r.mapping));
  ok(r.created.length === 0 && r.updated.length === names.size && r.skipped.length === 0, 'second run only refreshes');
  ok(obs.inputs.size === inputCount + 1, 'no duplicate inputs');
  ok(order(obs, 'In Game').includes('My Webcam'), 'the producer layer stays');
  const ad = order(obs, 'Analyst Desk');
  ok(ad.includes('=> Desk Cam 3') && ad.indexOf('=> Desk Cam 3') === ad.indexOf('=> Desk Cam 2') + 1, 'a removed camera comes back just above the one below it');
  ok(Object.keys(r.mapping).length === 0, 'nothing remapped');

  // A scene the producer made with a suite name is left alone, and its moment is not mapped to it.
  obs = fakeObs({ scenes: ['In Game'] });
  obs.scenes.get('In Game').push({ id: 500, source: 'Their Capture', enabled: true });
  obs.inputs.set('Their Capture', { kind: 'game_capture', settings: {} });
  r = await buildShowSuite(obs, BASE, {});
  ok(r.skipped.includes('In Game') && JSON.stringify(order(obs, 'In Game')) === '["Their Capture"]', 'the producer\'s own "In Game" is untouched');
  ok(!r.mapping.inGame, 'and not claimed as the In Game moment');

  // 1440p canvas: frames scale with it; full layers are fitted.
  obs = fakeObs({ scenes: ['Scene'], cw: 2560, ch: 1440 });
  await buildShowSuite(obs, BASE, {});
  const q = item(obs, 'SingleCam', '=> Desk Cam 1').transform;
  ok(Math.round(q.positionX) === Math.round(371 * 4 / 3) && Math.round(q.boundsHeight) === Math.round(663 * 4 / 3), 'frames scale to the canvas');
  ok(item(obs, 'SingleCam', '[BG] Background').transform.boundsType === 'OBS_BOUNDS_SCALE_INNER', 'full layers fitted to the canvas');

  // No game capture on this platform (macOS / Linux): the rest still builds, the gap is reported.
  obs = fakeObs({ scenes: ['Scene'], noGameCapture: true });
  r = await buildShowSuite(obs, BASE, {});
  ok(r.failed.length && r.failed.every((f) => f.layer === 'Game Capture') && order(obs, 'In Game').slice(-1)[0] === GFX, 'missing game capture reported, scene still built');

  // Auto-framing: the overlay reports where its holes are now; locked cameras follow.
  obs = fakeObs({ scenes: ['Scene'] });
  await buildShowSuite(obs, BASE, {});
  // Duo Row with one seat filled re-centres to one wide camera; camera 2's hole is gone.
  let fr = await reframeFromHoles(obs, { page: '/duorow.html', holes: { hole1: [300, 200, 1320, 742] }, vw: 1920, vh: 1080 });
  const c1 = item(obs, 'DuoCam Row', '=> Desk Cam 1'), c2 = item(obs, 'DuoCam Row', '=> Desk Cam 2');
  ok(c1.transform.positionX === 300 && c1.transform.boundsWidth === 1320 && c1.transform.cropToBounds === true, 'camera 1 moved onto the re-centred hole');
  ok(c2.enabled === false && fr.hidden.length === 1, 'camera 2 hidden while its hole is gone');
  fr = await reframeFromHoles(obs, { page: '/duorow.html', holes: { hole1: [24, 242, 928, 522], hole2: [968, 242, 928, 522] }, vw: 1920, vh: 1080 });
  ok(c2.enabled === true && c2.transform.positionX === 968 && fr.shown.length === 1, 'camera 2 back when its hole returns');
  fr = await reframeFromHoles(obs, { page: '/duorow.html', holes: { hole1: [24, 242, 928, 522], hole2: [968, 242, 928, 522] }, vw: 1920, vh: 1080 });
  ok(fr.moved.length === 0, 'nothing moves when nothing changed');
  // A camera the producer unlocked to place by hand is left alone; a producer-hidden one stays hidden.
  c1.locked = false;
  await reframeFromHoles(obs, { page: '/duorow.html', holes: { hole1: [10, 10, 640, 360], hole2: [968, 242, 928, 522] }, vw: 1920, vh: 1080 });
  ok(c1.transform.positionX === 24, 'an unlocked camera keeps the producer placement');
  // The same overlay feeds every scene that uses it; ids map holes to cameras.
  await reframeFromHoles(obs, { page: '/spotlightdesk.html', holes: { ahole1: [27, 90, 498, 280], 'player-hole': [547, 90, 1346, 757] }, vw: 1920, vh: 1080 });
  ok(item(obs, 'Spotlight Desk', '=> Player Cam').transform.positionY === 90, 'player camera follows player-hole');
  ok((await reframeFromHoles(obs, { page: '/unknown.html', holes: {} })).moved.length === 0, 'an overlay the suite does not frame changes nothing');
  // 1440p canvas: hole pixels scale to the canvas.
  obs = fakeObs({ scenes: ['Scene'], cw: 2560, ch: 1440 });
  await buildShowSuite(obs, BASE, {});
  await reframeFromHoles(obs, { page: '/singlecam.html', holes: { hole1: [371, 240, 1178, 663] }, vw: 1920, vh: 1080 });
  ok(Math.round(item(obs, 'SingleCam', '=> Desk Cam 1').transform.positionY) === 320, 'auto-framing scales to the canvas');

  // Never touches profiles, collections or settings.
  ok(!obs.calls.some((c) => /Profile|SceneCollection|SetVideoSettings|SetStreamServiceSettings/.test(c)), 'no profile / collection / settings calls');
  console.log('obs-show-suite: all ' + pass + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
