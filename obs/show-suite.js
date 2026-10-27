'use strict';
// The production suite, defined once. Two builders read it:
//   - "Build show scenes" (backend/obs-show-suite.js) creates it live in the producer's current
//     OBS scene collection over obs-websocket.
//   - "Full scene collection" (obs/build-scene-collection.js) writes it as an importable .json.
//
// Modelled on a real producer's working collection, cleaned up: one shared Background, one
// Live Graphics layer (gfx.html carries every pushed graphic AND the ticker, so there is no
// separate ticker source: it would show twice) on every scene, nested "=>" scenes
// for each camera and for music so a source is set up once and used everywhere, and desk overlays
// running frames-only (?cams=off) with the camera scenes framed into their holes.
//
// Hole rectangles are MEASURED from the overlays at 1920x1080 with ?cams=off and no show data
// (scripts/measure-desk-holes.js re-checks them). They are only the starting point: desk layouts
// move with the show (a Presented-by sponsor, a tagline, how many seats are filled), so each
// overlay reports its live holes and the app keeps the cameras on them (auto-framing,
// backend/obs-show-suite.js reframeFromHoles).

// ── Sources (one OBS input each, shared by every scene that uses it) ──────────────────────────
// kind: browser (url, audio = route the page's sound to its own fader), game, scene (a nested scene).
const SOURCES = {
  bg:          { name: '[BG] Background',              kind: 'browser', url: '/background.html' },
  gfx:         { name: '[GFX] Live Graphics',          kind: 'browser', url: '/gfx.html' },
  hud:         { name: '[GFX] Game HUD',               kind: 'browser', url: '/live.html' },
  sponsorRail: { name: '[GFX] Sponsor Rail',           kind: 'browser', url: '/sponsor-rail.html' },
  intermission:{ name: '[GFX] Intermission',           kind: 'browser', url: '/intermission.html' },
  countdownBar:{ name: '[GFX] Countdown Bar',          kind: 'browser', url: '/countdown-bar.html' },
  matchup:     { name: '[GFX] Matchup',                kind: 'browser', url: '/matchup.html' },
  replayDesk:  { name: '[GFX] Replay Desk',            kind: 'browser', url: '/replay-desk.html?rail=auto&cams=off' },
  player:      { name: '[GFX] Replay Player',          kind: 'browser', url: '/replay-player.html', audio: true },
  predictions: { name: '[GFX] Twitch Predictions',     kind: 'browser', url: '/twitch-predictions.html' },
  chat:        { name: '[GFX] Chat Highlight',         kind: 'browser', url: '/chat-highlight.html' },
  campip:      { name: '[GFX] Cam PIP',                kind: 'browser', url: '/campip.html' },
  talentbar:   { name: '[GFX] Talent Bar',             kind: 'browser', url: '/talentbar.html' },
  pulse:       { name: '[GFX] Pulse Multiview',        kind: 'browser', url: '/pulse.html' },
  game:        { name: 'Game Capture',                 kind: 'game' },
  // Desk overlays, frames-only: their camera holes are transparent and the camera scenes show through.
  deskShow:    { name: '[DESK] Desk Show',             kind: 'browser', url: '/preshow.html?cams=off' },
  single:      { name: '[DESK] SingleCam',             kind: 'browser', url: '/singlecam.html?cams=off' },
  duo:         { name: '[DESK] Duo Row',               kind: 'browser', url: '/duorow.html?cams=off' },
  duoSingle:   { name: '[DESK] Duo SingleCam',         kind: 'browser', url: '/duosinglecam.html?cams=off' },
  trio:        { name: '[DESK] Trio Row',              kind: 'browser', url: '/triorow.html?cams=off' },
  quad:        { name: '[DESK] Quad Desk',             kind: 'browser', url: '/quaddesk.html?cams=off' },
  analyst:     { name: '[DESK] Analyst Desk',          kind: 'browser', url: '/analystspecial.html?cams=off' },
  spotlight:   { name: '[DESK] Spotlight Desk',        kind: 'browser', url: '/spotlightdesk.html?cams=off&casters=1' },
  interviewDesk:{ name: '[DESK] Interview Desk',       kind: 'browser', url: '/interview-desk.html?cams=off' },
  versus:      { name: '[DESK] Head-to-Head',          kind: 'browser', url: '/interview.html?cams=off' },
  // Camera feeds: castercam.html?slot=N follows whoever sits in desk seat N on Talent > Tonight,
  // so the OBS source never changes. Audio on its own fader per caster.
  cam1:        { name: '[CAM] Desk 1',                 kind: 'browser', url: '/castercam.html?slot=1', audio: true },
  cam2:        { name: '[CAM] Desk 2',                 kind: 'browser', url: '/castercam.html?slot=2', audio: true },
  cam3:        { name: '[CAM] Desk 3',                 kind: 'browser', url: '/castercam.html?slot=3', audio: true },
  cam4:        { name: '[CAM] Desk 4',                 kind: 'browser', url: '/castercam.html?slot=4', audio: true },
  cam5:        { name: '[CAM] Player',                 kind: 'browser', url: '/castercam.html?slot=5', audio: true },
};

// Scene-list colours (OBS 30 colour presets 1-8; shown as a stripe in the Scenes dock).
const COLOR = { pre: 6, game: 3, desk: 5, util: 8 };

// ── Scenes, in list order. layers are bottom to top. ──────────────────────────────────────────
// { src } a source key or a scene name ('=> ...'); frame: [x, y, w, h] = cover-fit into that
// rectangle and crop to it (a camera in a desk hole); hole: the overlay element id of that hole,
// which the overlay reports live so the app keeps the frame on it (backend/obs-show-suite.js
// reframeFromHoles); hidden: start switched off; lock: locked.
// key = the app's broadcast moment (Apps > Streaming software > Scene for each moment).
const G = { src: 'gfx' };   // Live Graphics, top of every show scene
const camScene = (name, src) => ({ name, cat: 'util', util: true, layers: [{ src, fit: true, lock: true }] });
const SCENES = [
  { divider: '═══  PRE-SHOW  ═══', cat: 'pre' },
  { name: 'Starting Soon', cat: 'pre', key: 'break', layers: [
    { src: 'bg' }, { src: '=> Music' }, { src: 'intermission' }, { src: 'countdownBar', hidden: true },
    { src: 'sponsorRail', hidden: true }, G] },
  { name: 'Matchup', cat: 'pre', layers: [{ src: 'bg' }, { src: '=> Music' }, { src: 'matchup' }, G] },
  { name: 'Full-screen Graphics', cat: 'pre', key: 'bracket', layers: [{ src: 'bg' }, { src: '=> Music' }, G] },
  { name: 'Commercial', cat: 'pre', key: 'commercial', layers: [{ src: '=> Music', hidden: true }, { src: 'player' }, G] },

  { divider: '═══  GAMEPLAY  ═══', cat: 'game' },
  { name: 'In Game', cat: 'game', key: 'inGame', layers: [
    { src: 'game' }, { src: 'hud' }, { src: 'predictions', hidden: true }, { src: 'chat', hidden: true }, G] },
  { name: 'In Game — Cam PIP', cat: 'game', layers: [{ src: 'game' }, { src: 'hud' }, { src: 'campip' }, G] },
  { name: 'In Game — Talent Bar', cat: 'game', layers: [{ src: 'game' }, { src: 'hud' }, { src: 'talentbar' }, G] },
  { name: 'Replay', cat: 'game', key: 'replay', layers: [
    { src: 'bg' }, { src: 'player', frame: [124, 106, 1332, 749], hole: 'media-hole' }, { src: 'replayDesk' }, G] },
  { name: 'Post-Game', cat: 'game', key: 'postGame', layers: [{ src: 'bg' }, { src: 'hud' }, G] },
  { name: 'Pulse Multiview', cat: 'game', layers: [{ src: 'pulse' }, G] },

  { divider: '═══  DESK  ═══', cat: 'desk' },
  { name: 'Desk Show', cat: 'desk', layers: [{ src: 'bg' }, { src: '=> Music', hidden: true },
    { src: '=> Desk Cam 1', frame: [25, 21, 767, 870], hole: 'hole1' }, { src: '=> Desk Cam 2', frame: [808, 21, 767, 870], hole: 'hole2' }, { src: 'deskShow' }, G] },
  { name: 'SingleCam', cat: 'desk', layers: [{ src: 'bg' },
    { src: '=> Desk Cam 1', frame: [371, 240, 1178, 663], hole: 'hole1' }, { src: 'single' }, G] },
  { name: 'DuoCam Row', cat: 'desk', key: 'casters', layers: [{ src: 'bg' },
    { src: '=> Desk Cam 1', frame: [24, 242, 928, 522], hole: 'hole1' }, { src: '=> Desk Cam 2', frame: [968, 242, 928, 522], hole: 'hole2' }, { src: 'duo' }, G] },
  { name: 'Duo SingleCam', cat: 'desk', layers: [{ src: 'bg' },
    { src: '=> Desk Cam 1', frame: [361, 234, 1198, 674], hole: 'hole1' }, { src: 'duoSingle' }, G] },
  { name: 'TrioCam Row', cat: 'desk', layers: [{ src: 'bg' },
    { src: '=> Desk Cam 1', frame: [25, 430, 611, 344], hole: 'hole1' }, { src: '=> Desk Cam 2', frame: [654, 430, 611, 344], hole: 'hole2' },
    { src: '=> Desk Cam 3', frame: [1284, 430, 611, 344], hole: 'hole3' }, { src: 'trio' }, G] },
  { name: 'Quad Desk', cat: 'desk', layers: [{ src: 'bg' },
    { src: '=> Desk Cam 1', frame: [321, 175, 630, 354], hole: 'hole1' }, { src: '=> Desk Cam 2', frame: [969, 175, 630, 354], hole: 'hole2' },
    { src: '=> Desk Cam 3', frame: [321, 593, 630, 354], hole: 'hole3' }, { src: '=> Desk Cam 4', frame: [969, 593, 630, 354], hole: 'hole4' }, { src: 'quad' }, G] },
  { name: 'Analyst Desk', cat: 'desk', layers: [{ src: 'bg' },
    { src: '=> Desk Cam 1', frame: [25, 140, 598, 336], hole: 'hole1' }, { src: '=> Desk Cam 2', frame: [25, 544, 598, 336], hole: 'hole2' },
    { src: '=> Desk Cam 3', frame: [641, 215, 1254, 705], hole: 'hole3' }, { src: 'analyst' }, G] },
  { name: 'Spotlight Desk', cat: 'desk', layers: [{ src: 'bg' },
    { src: '=> Desk Cam 1', frame: [27, 107, 498, 280], hole: 'ahole1' }, { src: '=> Player Cam', frame: [547, 107, 1346, 757], hole: 'player-hole' }, { src: 'spotlight' }, G] },
  { name: 'Interview Desk', cat: 'desk', layers: [{ src: 'bg' },
    { src: '=> Desk Cam 1', frame: [25, 338, 718, 404], hole: 'host-hole' }, { src: '=> Player Cam', frame: [763, 215, 1132, 637], hole: 'guest-hole' }, { src: 'interviewDesk' }, G] },
  { name: 'Head-to-Head', cat: 'desk', layers: [{ src: 'bg' },
    { src: '=> Desk Cam 1', frame: [29, 271, 917, 516], hole: 'hole1' }, { src: '=> Desk Cam 2', frame: [974, 271, 917, 516], hole: 'hole2' }, { src: 'versus' }, G] },

  { divider: '═══  SOURCES  ═══', cat: 'util' },
  camScene('=> Desk Cam 1', 'cam1'),
  camScene('=> Desk Cam 2', 'cam2'),
  camScene('=> Desk Cam 3', 'cam3'),
  camScene('=> Desk Cam 4', 'cam4'),
  camScene('=> Player Cam', 'cam5'),
  // Music: an empty scene on purpose. Drop your playlist (VLC / Media Source) in once and every
  // pre-show scene plays it; mute or hide it here to silence them all.
  { name: '=> Music', cat: 'util', util: true, layers: [] },
];

// Every scene in build order: nested "=>" scenes first so the show scenes can reference them.
function buildOrder() {
  const util = SCENES.filter((s) => s.util), rest = SCENES.filter((s) => !s.util);
  return util.concat(rest);
}
// The marker that says a scene was built from this suite (re-running only adds what is missing).
const OWNED_MARKERS = [SOURCES.gfx.name].concat(['cam1', 'cam2', 'cam3', 'cam4', 'cam5'].map((k) => SOURCES[k].name));

module.exports = { SOURCES, SCENES, COLOR, buildOrder, OWNED_MARKERS, CANVAS: { w: 1920, h: 1080 } };
