'use strict';
// Putting overlays into the producer's OBS: one card's "Add to OBS", and "Build show scenes".
// Only sources and scene items are touched, never profiles, scene collections or settings.
// `obs` is anything with obs-websocket v5's `call(requestType, data)`.

// The scene a producer is working on: the preview scene in Studio Mode, else program.
async function workingScene(obs) {
  try {
    const sm = await obs.call('GetStudioModeEnabled');
    if (sm && sm.studioModeEnabled) {
      const p = (await obs.call('GetCurrentPreviewScene')).currentPreviewSceneName;
      if (p) return p;
    }
  } catch (e) {}
  return (await obs.call('GetCurrentProgramScene')).currentProgramSceneName;
}

// Put a browser-source overlay into `sceneName` as its TOP visible layer. One OBS input per name:
// an existing one gets its URL refreshed and is added to this scene if it only lives elsewhere.
// Overlays are designed at their native size (1920x1080, or 1080x1920 for vertical ones); on any
// other canvas the item is fitted inside it. Returns 'added' | 'moved'.
async function placeOverlay(obs, sceneName, name, url, nw, nh, inputNames) {
  const exists = inputNames ? inputNames.has(name)
    : ((await obs.call('GetInputList')).inputs || []).some((i) => i.inputName === name);
  let itemId = null, how = 'added';
  if (exists) {
    await obs.call('SetInputSettings', { inputName: name, inputSettings: { url, width: nw, height: nh } });
    try { itemId = (await obs.call('GetSceneItemId', { sceneName, sourceName: name })).sceneItemId; } catch (e) { itemId = null; }
    if (itemId == null) itemId = (await obs.call('CreateSceneItem', { sceneName, sourceName: name, sceneItemEnabled: true })).sceneItemId;
    else how = 'moved';
  } else {
    itemId = (await obs.call('CreateInput', {
      sceneName, inputName: name, inputKind: 'browser_source', sceneItemEnabled: true,
      inputSettings: { url, width: nw, height: nh, reroute_audio: false }
    })).sceneItemId;
    if (inputNames) inputNames.add(name);
  }
  const items = (await obs.call('GetSceneItemList', { sceneName })).sceneItems || [];
  await obs.call('SetSceneItemIndex', { sceneName, sceneItemId: itemId, sceneItemIndex: Math.max(0, items.length - 1) });
  await obs.call('SetSceneItemEnabled', { sceneName, sceneItemId: itemId, sceneItemEnabled: true });
  try {
    const vs = await obs.call('GetVideoSettings');
    const cw = vs.baseWidth, ch = vs.baseHeight;
    // Fit when the canvas differs from the overlay's size, and also when it is unknown: Streamlabs'
    // API reports no canvas size (0x0), and there SCALE_INNER becomes its own fit-to-screen.
    if (!cw || !ch || cw !== nw || ch !== nh) {
      await obs.call('SetSceneItemTransform', { sceneName, sceneItemId: itemId, sceneItemTransform: {
        positionX: 0, positionY: 0, alignment: 5, rotation: 0,
        boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0, boundsWidth: cw || nw, boundsHeight: ch || nh
      } });
    }
  } catch (e) {}
  return how;
}

// "Build show scenes" builds the whole production suite (obs/show-suite.js): see
// backend/obs-show-suite.js. Kept here under its old name for the callers.
const { buildShowSuite } = require('./obs-show-suite');
async function buildShowScenes(obs, base, currentMapping) { return buildShowSuite(obs, base, currentMapping); }

module.exports = { workingScene, placeOverlay, buildShowScenes };
