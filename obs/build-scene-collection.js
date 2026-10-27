/**
 * Broadcast Studio — OBS Scene Collection Generator v5
 *
 * v5: the scenes come from obs/show-suite.js, the same definition "Build show scenes" builds live
 * (backend/obs-show-suite.js), with camera holes measured from the overlays. The notes below
 * describe the v4 layout this replaced and are kept for history.
 *
 * Generates the downloadable OBS scene collection that mirrors the suite's overlay set. A
 * plug-and-play starter template — a brand-new user imports this and everything the app can
 * push (break screens, standings, bracket, veto, draft, winner, intros, ticker…) already works
 * with zero manual "add a browser source for X" setup.
 *
 *   • [GFX] Live Graphics (Push Live) — ONE dedicated source for gfx.html, the control panel's
 *     Graphics ▸ Push Live target. It already contains break/countdown, winner, team intro,
 *     ticker, series score, matchup, map veto, champion draft, spotlight, standings, schedule
 *     and bracket internally and switches between them live — so it's layered onto every scene
 *     below instead of each of those needing its own OBS scene. This is the fix for the #1
 *     onboarding gap: previously NONE of that system was wired into the template at all.
 *   • Pre-game / break — Intermission (the old Away/Standby + Break/Countdown, which pointed at
 *     the same file, merged into one), Matchup, Desk Show
 *   • Live — In Game (Game Capture + per-game HUD stack: RL / CS2 / Valorant / Overwatch /
 *     Marvel Rivals) + ticker/sponsor rail, In Game — Cam PIP, In Game — Talent Bar, Replay
 *   • Desk / casters — SingleCam, DuoCam Row, TrioCam Row, Quad Desk, Analyst Desk,
 *     Duo SingleCam, Spotlight Desk, Interview Desk, VS / Head-to-Head
 *   • Utility — => Host/Caster 1/2/4/Player Cam framing scenes (one VDO.ninja feed each)
 *   • Draggable add-ons (sources only) — Ticker, Sponsor Rail, Sponsor Banner, Countdown Clock
 *     Only (just the digits, no title/message — for a custom scene), Listen-In Captions,
 *     Interviewee Cam
 *
 * CAMERA MODEL (the "holes" in the desk overlays):
 *   combined  (DEFAULT) — each desk overlay embeds the caster cams itself from the
 *     control-panel cam URLs. Pixel-perfect, no per-scene setup, one audio fader.
 *   separated — desk overlays run frames-only (?cams=off) and the => Cam scenes are
 *     framed in behind each hole for a per-caster OBS audio fader.
 *
 * CLI:  node obs/build-scene-collection.js [--audio-mode=combined|separated]
 *                 [--host-url=URL] [--caster1-url=URL] [--caster2-url=URL] [--caster4-url=URL]
 *                 [--bg-path=FILE] [--stinger=FILE]
 * API:  const { generateSceneCollection } = require('./obs/build-scene-collection')
 */

'use strict';

const fs   = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

// ─── Constants ────────────────────────────────────────────────────────────────
const OVERLAY_HOST  = 'http://localhost:3000';
const MAIN_CANVAS   = '6c69626f-6273-4c00-9d88-c5136d61696e'; // OBS main canvas UUID (fixed)
const COLLECTION_NAME = 'NE Broadcast Suite';

// Scene-list label colors (ARGB uint32, A=0xBF semi-transparent — matches OBS preset tints).
// These appear as colored left-stripes in OBS's Scenes panel for quick category scanning.
const SCENE_COLORS = {
  none:     0,           // no label
  pregame:  3208970239,  // 0xBF44FFFF  cyan   — pre-game / break
  gameplay: 3221202995,  // 0xBFFFA833  orange — live gameplay
  desk:     3208970052,  // 0xBF44FF44  green  — caster desk
  postgame: 3221225267,  // 0xBFFFFF33  yellow — post-game / winner
  utility:  3214975136,  // 0xBFA0A0A0  gray   — utility cam framing scenes
};

// ─── Low-level source builders ────────────────────────────────────────────────
const AUDIO_BASE = {
  mixers: 255, sync: 0, flags: 0, volume: 1.0, balance: 0.5,
  enabled: true, muted: false,
  'push-to-mute': false, 'push-to-mute-delay': 0,
  'push-to-talk': false, 'push-to-talk-delay': 0,
  hotkeys: {}, deinterlace_mode: 0, deinterlace_field_order: 0,
  monitoring_type: 0, private_settings: {},
};

const BROWSER_HK = {
  'libobs.mute': [], 'libobs.unmute': [],
  'libobs.push-to-mute': [], 'libobs.push-to-talk': [],
  'ObsBrowser.Refresh': [],
};

function makeBrowser(name, url, { restart = false, shutdown = false, w = 1920, h = 1080, rerouteAudio = false } = {}) {
  return {
    prev_ver: 536936450, name, uuid: randomUUID(),
    id: 'browser_source', versioned_id: 'browser_source',
    settings: {
      url: url.startsWith('http') ? url : OVERLAY_HOST + url,
      width: w, height: h,
      restart_when_active: restart,
      shutdown,
      // reroute_audio = OBS captures the page's audio as its OWN source with its own fader/track —
      // used for the per-caster cam feeds so each caster keeps a separate audio track.
      ...(rerouteAudio ? { reroute_audio: true } : {}),
      css: 'body { background: rgba(0,0,0,0); margin: 0; overflow: hidden; }',
    },
    // Rerouted (caster cam) sources MUST be on the output tracks or their voices never reach
    // the stream/recording (mixers is a track bitmask; 255 = all tracks, OBS's default).
    ...AUDIO_BASE, mixers: rerouteAudio ? 255 : 0, hotkeys: BROWSER_HK,
  };
}

function makeGameCapture(name, window_) {
  return {
    prev_ver: 536936450, name, uuid: randomUUID(),
    id: 'game_capture', versioned_id: 'game_capture',
    settings: { window: window_ || '', capture_mode: 'window', capture_cursor: false },
    ...AUDIO_BASE, mixers: 0,
    hotkeys: {
      'libobs.mute': [], 'libobs.unmute': [],
      'libobs.push-to-mute': [], 'libobs.push-to-talk': [],
      'hotkey_start': [], 'hotkey_stop': [],
    },
  };
}

function makeMediaLoop(name, file) {
  return {
    prev_ver: 536936450, name, uuid: randomUUID(),
    id: 'ffmpeg_source', versioned_id: 'ffmpeg_source',
    settings: {
      local_file: file || '',
      looping: true,
      close_when_inactive: true,
      clear_on_media_end: false,
      restart_on_activate: false,
    },
    ...AUDIO_BASE, muted: true, mixers: 255,
    hotkeys: {
      'libobs.mute': [], 'libobs.unmute': [],
      'libobs.push-to-mute': [], 'libobs.push-to-talk': [],
      'MediaSource.Restart': [], 'MediaSource.Play': [],
      'MediaSource.Pause': [], 'MediaSource.Stop': [],
    },
    private_settings: { mixer_hidden: true },
  };
}

// ─── Scene item builder ───────────────────────────────────────────────────────
// Returns a builder scoped to one scene; IDs are sequential within that scene.
function itemList() {
  let nextId = 1;
  const items = [];

  function add(name, sourceUuid, {
    visible = true,
    locked  = true,
    pos     = { x: 0.0, y: 0.0 },
    scale   = { x: 1.0, y: 1.0 },
    bounds  = { x: 0.0, y: 0.0 },
    boundsType  = 0,          // OBS enum: 0=none 1=stretch 2=scale-inner(fit) 3=scale-outer(cover/fill)
    boundsCrop  = false,      // crop to the bounds box (a camera cover-fitted into a desk hole)
    crop        = [0, 0, 0, 0], // [left, top, right, bottom]
    colorPreset = 0,
    showMs = 0, hideMs = 0,
  } = {}) {
    const id = nextId++;
    items.push({
      name, source_uuid: sourceUuid,
      visible, locked, rot: 0.0,
      scale_ref: { x: 1920.0, y: 1080.0 },
      align: 5, bounds_type: boundsType, bounds_align: 0, bounds_crop: boundsCrop,
      crop_left: crop[0], crop_top: crop[1], crop_right: crop[2], crop_bottom: crop[3],
      id, group_item_backup: false,
      pos, scale, bounds,
      scale_filter: 'disable', blend_method: 'default', blend_type: 'normal',
      show_transition: { duration: showMs },
      hide_transition: { duration: hideMs },
      private_settings: colorPreset ? { color: '', 'color-preset': colorPreset } : {},
    });
  }

  return { add, get: () => items };
}

// Shorthand layout presets for item positioning
const FULL         = { pos: { x: 0, y: 0 }, scale: { x: 1.0, y: 1.0 }, bounds: { x: 0.0, y: 0.0 }, boundsType: 0 };
const FULL_STRETCH = { pos: { x: 0, y: 0 }, scale: { x: 1.0, y: 1.0 }, bounds: { x: 1920.0, y: 1080.0 }, boundsType: 2 };
const FULL_INNER   = { pos: { x: 0, y: 0 }, scale: { x: 1.0, y: 1.0 }, bounds: { x: 1920.0, y: 1080.0 }, boundsType: 3 };

// ─── Scene builder ────────────────────────────────────────────────────────────
function makeScene(name, items, {
  canvasUuid      = MAIN_CANVAS,
  showInMultiview = true,
  transitionMs    = 300,
  color           = 0,   // SCENE_COLORS.* — shows as a colored stripe in OBS Scenes panel
} = {}) {
  const hotkeys = { 'OBSBasic.SelectScene': [] };
  items.forEach(it => {
    hotkeys[`libobs.show_scene_item.${it.id}`] = [];
    hotkeys[`libobs.hide_scene_item.${it.id}`] = [];
  });
  return {
    prev_ver: 536936450, name, uuid: randomUUID(),
    id: 'scene', versioned_id: 'scene',
    settings: { custom_size: false, id_counter: items.length + 1, items },
    ...AUDIO_BASE, mixers: 0, hotkeys,
    canvas_uuid: canvasUuid,
    color,
    private_settings: { show_in_multiview: showInMultiview, transition_duration: transitionMs },
  };
}

// ─── Main generator ───────────────────────────────────────────────────────────
// The scenes come from obs/show-suite.js, the same definition "Build show scenes" builds live,
// so the downloadable collection and the in-app builder can never drift apart again. Desk
// overlays run frames-only (?cams=off) and the => Desk Cam scenes are cover-fitted into each
// measured hole and cropped to it. Swap the browser source in any => scene for a webcam, NDI or
// Discord capture and every desk that uses it follows.
const SUITE = require('./show-suite');
const COLOR_OF = { pre: SCENE_COLORS.pregame, game: SCENE_COLORS.gameplay, desk: SCENE_COLORS.desk, util: SCENE_COLORS.utility };

function generateSceneCollection({
  name           = COLLECTION_NAME,
  stingerPath    = '',    // local .webm stinger path (optional)
} = {}) {
  // ── Inputs from the suite, plus add-ons a producer drags onto their own scenes ─────────────
  const inputs = {};
  Object.keys(SUITE.SOURCES).forEach((k) => {
    const d = SUITE.SOURCES[k];
    inputs[k] = d.kind === 'game' ? makeGameCapture(d.name, '') : makeBrowser(d.name, d.url, { rerouteAudio: !!d.audio });
  });
  inputs.game.settings.capture_mode = 'any_fullscreen';
  const addons = [
    makeBrowser('[GFX] Sponsor Banner', '/sponsor-banner.html'),
    makeBrowser('[GFX] Countdown Clock Only', '/countdown.html?timer=1', { restart: true, shutdown: true }),
    makeBrowser('[GFX] Listen-In Captions', '/listen-in.html'),
    makeBrowser('[GFX] Interviewee Cam', '/int-cam.html'),
    makeBrowser('[GFX] Grid Wall 2-Up', '/grid.html?tiles=2'),
    makeBrowser('[GFX] Grid Wall 4-Up', '/grid.html?tiles=4'),
  ];

  // ── Scenes: create every scene object first so nested scenes resolve by uuid ────────────────
  const sceneUuid = {};
  SUITE.SCENES.forEach((sc) => { sceneUuid[sc.divider || sc.name] = randomUUID(); });
  const scenes = SUITE.SCENES.map((sc) => {
    const il = itemList();
    (sc.layers || []).forEach((l) => {
      const nested = /^=>/.test(l.src);
      const srcName = nested ? l.src : inputs[l.src].name;
      const uuid = nested ? sceneUuid[l.src] : inputs[l.src].uuid;
      const opts = { visible: !l.hidden, locked: !!(l.lock || l.frame) };
      if (l.frame) {
        const [x, y, w, h] = l.frame;
        Object.assign(opts, { pos: { x, y }, scale: { x: 1, y: 1 }, bounds: { x: w, y: h }, boundsType: 3, boundsCrop: true, colorPreset: 4 });
      } else Object.assign(opts, l.fit ? FULL_INNER : FULL);
      il.add(srcName, uuid, opts);
    });
    const s = makeScene(sc.divider || sc.name, il.get(), {
      showInMultiview: !sc.divider && !sc.util,
      transitionMs: sc.util ? 0 : 300,
      color: COLOR_OF[sc.cat] || 0,
    });
    s.uuid = sceneUuid[sc.divider || sc.name];
    return s;
  });

  // ── Audio capture stubs ───────────────────────────────────────────────────
  function audioCap(capName, id_) {
    return {
      prev_ver: 536936450, name: capName, uuid: randomUUID(),
      id: id_, versioned_id: id_,
      settings: { device_id: 'default' },
      ...AUDIO_BASE,
      hotkeys: { 'libobs.mute': [], 'libobs.unmute': [], 'libobs.push-to-mute': [], 'libobs.push-to-talk': [] },
    };
  }

  return {
    name,
    DesktopAudioDevice1: audioCap('Desktop Audio', 'wasapi_output_capture'),
    AuxAudioDevice1:     audioCap('Mic/Aux',        'wasapi_input_capture'),
    groups: [],
    scene_order: scenes.map((s) => ({ name: s.name })),
    current_scene:         'Starting Soon',
    current_program_scene: 'Starting Soon',
    current_transition:    'Fade',
    transition_duration:   300,
    transitions: [
      { name: 'NE Stinger',  id: 'obs_stinger_transition', settings: { transition_point: 1500, path: stingerPath || '' } },
      { name: 'Luma Wipe',   id: 'wipe_transition',        settings: { luma_image: 'cloud.png', luma_softness: 0, luma_invert: true } },
    ],
    quick_transitions: [],
    saved_projectors:  [],
    preview_locked:    false,
    scaling_enabled:   false, scaling_level: 0, scaling_off_x: 0.0, scaling_off_y: 0.0,
    modules: {},
    resolution: { x: 1920, y: 1080 },
    version: 2,
    sources: [...Object.values(inputs), ...addons, ...scenes],
  };
}

// ─── CLI usage ────────────────────────────────────────────────────────────────
if (require.main === module) {
  const args = Object.fromEntries(
    process.argv.slice(2)
      .filter(a => a.startsWith('--'))
      .map(a => {
        const [k, ...v] = a.slice(2).split('=');
        return [k, v.join('=')];
      })
  );

  const collection = generateSceneCollection({
    backgroundPath: args['bg-path'] || '',
    stingerPath:    args['stinger'] || '',
  });

  const outPath = path.join(__dirname, 'NE-Broadcast-Suite.json');
  fs.writeFileSync(outPath, JSON.stringify(collection, null, 2));
  console.log(`Wrote ${outPath} — ${collection.scene_order.length} scenes, ${collection.sources.length} sources.`);
  console.log('Import in OBS: Scene Collection → Import → select the .json file.');
  console.log('');
  console.log('Each desk scene has the => Caster N Cam utility scenes placed behind the overlay holes.');
  console.log('By default each cam scene shows the caster assigned in the control panel (castercam.html?slot=N).');
  console.log('To use Discord/NDI/webcam instead: open the => Caster N Cam scene in OBS and swap the source.');
}

module.exports = { generateSceneCollection };
