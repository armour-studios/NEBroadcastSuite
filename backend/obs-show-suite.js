'use strict';
// "Build show scenes": creates the production suite (obs/show-suite.js) live in the producer's
// CURRENT scene collection over obs-websocket v5. Only scenes, inputs and scene items are touched,
// never profiles, scene collections or settings (hard rule).
//
// Re-running is safe: a scene the suite built before (it holds Live Graphics or a [CAM] feed) only
// gets the layers it is missing, in the right place, and the producer's own additions stay. A scene
// with a suite name that the producer made themselves is left alone and reported as skipped.
// `obs` is anything with `call(requestType, data)` (obs-websocket-js, or the Streamlabs translator).
const SUITE = require('../obs/show-suite');

function layerName(l) { return /^=>/.test(l.src) ? l.src : SUITE.SOURCES[l.src].name; }

async function buildShowSuite(obs, base, currentMapping) {
  const out = { created: [], updated: [], skipped: [], failed: [], mapping: {} };
  const have = new Set(((await obs.call('GetSceneList')).scenes || []).map((s) => s.sceneName));
  const inputs = new Set(((await obs.call('GetInputList')).inputs || []).map((i) => i.inputName));
  let cw = 1920, ch = 1080;
  try { const vs = await obs.call('GetVideoSettings'); if (vs.baseWidth && vs.baseHeight) { cw = vs.baseWidth; ch = vs.baseHeight; } } catch (e) {}
  const sx = cw / SUITE.CANVAS.w, sy = ch / SUITE.CANVAS.h;
  const fail = (scene, layer, e) => out.failed.push({ scene, layer, error: (e && e.message) || String(e) });

  // Lay one item out: a camera framed into a desk hole (cover-fit, cropped to the hole), or a
  // full-canvas layer (fitted when the canvas is not 1920x1080).
  async function place(scene, id, l) {
    const t = { positionX: 0, positionY: 0, alignment: 5, rotation: 0 };
    if (l.frame) {
      const [x, y, w, h] = l.frame;
      const bw = w * sx, bh = h * sy, cover = Math.max(bw / SUITE.CANVAS.w, bh / SUITE.CANVAS.h);
      Object.assign(t, { positionX: x * sx, positionY: y * sy, boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsAlignment: 0,
        boundsWidth: bw, boundsHeight: bh, cropToBounds: true, scaleX: cover, scaleY: cover });
    } else if (cw !== SUITE.CANVAS.w || ch !== SUITE.CANVAS.h || l.fit) {
      Object.assign(t, { boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0, boundsWidth: cw, boundsHeight: ch });
    } else return;
    await obs.call('SetSceneItemTransform', { sceneName: scene, sceneItemId: id, sceneItemTransform: t });
  }

  // Add one layer to a scene: the shared input is created the first time it is used, then reused.
  async function addLayer(scene, l) {
    const name = layerName(l);
    let id;
    if (/^=>/.test(l.src)) {
      id = (await obs.call('CreateSceneItem', { sceneName: scene, sourceName: name, sceneItemEnabled: !l.hidden })).sceneItemId;
    } else if (inputs.has(name)) {
      id = (await obs.call('CreateSceneItem', { sceneName: scene, sourceName: name, sceneItemEnabled: !l.hidden })).sceneItemId;
    } else {
      const def = SUITE.SOURCES[l.src];
      const kind = def.kind === 'game' ? 'game_capture' : 'browser_source';
      const settings = def.kind === 'game' ? { capture_mode: 'any_fullscreen', capture_cursor: false }
        : { url: base + def.url, width: SUITE.CANVAS.w, height: SUITE.CANVAS.h, reroute_audio: !!def.audio, shutdown: false, restart_when_active: false };
      id = (await obs.call('CreateInput', { sceneName: scene, inputName: name, inputKind: kind, inputSettings: settings, sceneItemEnabled: !l.hidden })).sceneItemId;
      inputs.add(name);
    }
    if (l.hidden) { try { await obs.call('SetSceneItemEnabled', { sceneName: scene, sceneItemId: id, sceneItemEnabled: false }); } catch (e) {} }
    await place(scene, id, l);
    if (l.lock || l.frame) { try { await obs.call('SetSceneItemLocked', { sceneName: scene, sceneItemId: id, sceneItemLocked: true }); } catch (e) {} }
    return id;
  }

  // A suite input already in OBS (an earlier build): point it at this app's address again.
  const refreshed = new Set();
  async function refreshInput(key) {
    const def = SUITE.SOURCES[key];
    if (!def || def.kind !== 'browser' || refreshed.has(def.name) || !inputs.has(def.name)) return;
    refreshed.add(def.name);
    try { await obs.call('SetInputSettings', { inputName: def.name, inputSettings: { url: base + def.url } }); } catch (e) {}
  }

  // Items bottom to top (index 0 = bottom).
  const itemsOf = async (scene) => (((await obs.call('GetSceneItemList', { sceneName: scene })).sceneItems) || [])
    .slice().sort((a, b) => (a.sceneItemIndex == null || b.sceneItemIndex == null) ? 0 : a.sceneItemIndex - b.sceneItemIndex);

  // Pass 1: create every missing scene in list order (OBS appends new scenes to the end of the
  // list, so this keeps PRE-SHOW at the top and the => source scenes at the bottom). Nested
  // scenes exist before any show scene points at them.
  const fresh = new Set();
  for (const sc of SUITE.SCENES) {
    const name = sc.divider || sc.name;
    if (have.has(name)) continue;
    try { await obs.call('CreateScene', { sceneName: name }); have.add(name); if (!sc.divider) { fresh.add(name); out.created.push(name); } }
    catch (e) { fail(name, '', e); }
  }

  // Pass 2: fill them. Nested "=>" scenes first, then the show scenes.
  for (const sc of SUITE.buildOrder()) {
    if (sc.divider || !have.has(sc.name)) continue;
    const layers = sc.layers || [];
    try {
      if (fresh.has(sc.name)) {
        for (const l of layers) { try { await addLayer(sc.name, l); } catch (e) { fail(sc.name, layerName(l), e); } }
      } else {
        const items = (await itemsOf(sc.name)).map((i) => i.sourceName);
        const want = layers.map(layerName);
        const owned = items.some((n) => SUITE.OWNED_MARKERS.includes(n)) || (sc.util && (!want.length || items.some((n) => want.includes(n))));
        if (!owned) { out.skipped.push(sc.name); continue; }
        out.updated.push(sc.name);
        for (const l of layers) if (!/^=>/.test(l.src)) await refreshInput(l.src);
        // Add only what is missing, just above the nearest suite layer that sits below it.
        for (let i = 0; i < layers.length; i++) {
          const name = want[i];
          if ((await itemsOf(sc.name)).some((x) => x.sourceName === name)) continue;
          try {
            const id = await addLayer(sc.name, layers[i]);
            const after = await itemsOf(sc.name), below = want.slice(0, i);
            let idx = -1;
            after.forEach((x, k) => { if (below.includes(x.sourceName)) idx = Math.max(idx, k); });
            await obs.call('SetSceneItemIndex', { sceneName: sc.name, sceneItemId: id, sceneItemIndex: idx + 1 });
          } catch (e) { fail(sc.name, name, e); }
        }
      }
      if (sc.key) {
        const cur = (currentMapping || {})[sc.key];
        if (!cur || !have.has(cur)) out.mapping[sc.key] = sc.name;
      }
    } catch (e) { fail(sc.name, '', e); }
  }
  return out;
}

// ── Auto-framing ─────────────────────────────────────────────────────────────────────────────
// A frames-only desk overlay reports where its camera holes are right now ({ page, holes: { id:
// [x, y, w, h] }, vw, vh }, overlay/scene-base.js). Desk layouts move: Duo Row re-centres to one
// big camera when only one seat is filled, a Presented-by sponsor or a tagline pushes the cameras
// up. Every suite scene using that overlay gets its camera items moved onto the holes, and a
// camera whose hole is gone is hidden until it comes back.
// Only LOCKED items are moved: the builder locks them, so unlocking a camera in OBS to place it by
// hand opts that one out. Never touches anything else.
const _hiddenByUs = new Set();   // "scene|source" items this hid because their hole went away
const pathOf = (url) => String(url || '').split('?')[0].toLowerCase();

async function reframeFromHoles(obs, report) {
  const out = { moved: [], hidden: [], shown: [] };
  const page = pathOf(report && report.page);
  const holes = (report && report.holes) || {};
  if (!page) return out;
  const scenes = SUITE.SCENES.filter((sc) => (sc.layers || []).some((l) => l.frame)
    && (sc.layers || []).some((l) => SUITE.SOURCES[l.src] && pathOf(SUITE.SOURCES[l.src].url) === page));
  if (!scenes.length) return out;
  const have = new Set(((await obs.call('GetSceneList')).scenes || []).map((x) => x.sceneName));
  let cw = 1920, ch = 1080;
  try { const vs = await obs.call('GetVideoSettings'); if (vs.baseWidth && vs.baseHeight) { cw = vs.baseWidth; ch = vs.baseHeight; } } catch (e) {}
  const sx = cw / (Number(report.vw) || SUITE.CANVAS.w), sy = ch / (Number(report.vh) || SUITE.CANVAS.h);
  for (const sc of scenes) {
    if (!have.has(sc.name)) continue;
    const items = (await obs.call('GetSceneItemList', { sceneName: sc.name })).sceneItems || [];
    for (const l of sc.layers.filter((x) => x.frame && x.hole)) {
      const it = items.find((x) => x.sourceName === layerName(l));
      if (!it) continue;
      let locked = false;
      try { locked = !!(await obs.call('GetSceneItemLocked', { sceneName: sc.name, sceneItemId: it.sceneItemId })).sceneItemLocked; } catch (e) { continue; }
      if (!locked) continue;
      const key = sc.name + '|' + it.sourceName;
      const rect = holes[l.hole];
      if (!rect) {
        if (it.sceneItemEnabled !== false) {
          await obs.call('SetSceneItemEnabled', { sceneName: sc.name, sceneItemId: it.sceneItemId, sceneItemEnabled: false });
          _hiddenByUs.add(key); out.hidden.push(key);
        }
        continue;
      }
      if (_hiddenByUs.has(key)) {
        await obs.call('SetSceneItemEnabled', { sceneName: sc.name, sceneItemId: it.sceneItemId, sceneItemEnabled: true });
        _hiddenByUs.delete(key); out.shown.push(key);
      }
      const [x, y, w, h] = rect.map(Number);
      const want = { positionX: x * sx, positionY: y * sy, boundsWidth: w * sx, boundsHeight: h * sy };
      let cur = null;
      try { cur = (await obs.call('GetSceneItemTransform', { sceneName: sc.name, sceneItemId: it.sceneItemId })).sceneItemTransform; } catch (e) {}
      const off = !cur || Object.keys(want).some((k) => Math.abs((Number(cur[k]) || 0) - want[k]) > 1);
      if (!off) continue;
      const cover = Math.max(want.boundsWidth / SUITE.CANVAS.w, want.boundsHeight / SUITE.CANVAS.h);
      await obs.call('SetSceneItemTransform', { sceneName: sc.name, sceneItemId: it.sceneItemId, sceneItemTransform: Object.assign(want, {
        alignment: 5, rotation: 0, boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsAlignment: 0, cropToBounds: true, scaleX: cover, scaleY: cover }) });
      out.moved.push(key);
    }
  }
  return out;
}

module.exports = { buildShowSuite, reframeFromHoles };
