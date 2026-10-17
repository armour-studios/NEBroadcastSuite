// backend/vdo/cam-link.js — a caster's own camera link, read so the app's features keep working.
//
// A producer can give a desk caster any camera link instead of the auto-made desk room: their own
// VDO.Ninja room (vdo.ninja, obs.ninja or a self-hosted copy), or any other video page. VDO.Ninja
// links are read for their room, password and stream id, so the desk overlay views the right feed,
// Copy camera link hands the caster the matching join link, Watch opens the view, and the live
// monitor watches that room (camera-connected dot). A link that is not VDO.Ninja is shown as-is on
// the desk overlay; there is nothing to join or monitor for it.
'use strict';

// '' -> null; VDO.Ninja -> { url, vdo: { base, room, password, streamId } }; anything else -> { url, vdo: null }
function parseCamLink(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  let u;
  try { u = new URL(s); } catch (e) { return { url: s, vdo: null }; }
  if (!/^https?:$/.test(u.protocol)) return { url: s, vdo: null };
  const host = u.hostname.toLowerCase();
  const q = u.searchParams;
  const frag = new URLSearchParams(u.hash.replace(/^#/, ''));
  const first = (v) => String(v || '').split(',')[0].trim();
  const streamId = first(q.get('view') || q.get('v') || q.get('push') || q.get('id') || q.get('permaid'));
  const looksVdo = /(^|\.)(vdo|obs)\.ninja$/.test(host) || ((q.has('view') || q.has('push')) && !!streamId);
  if (!looksVdo || !streamId) return { url: s, vdo: null };
  return {
    url: s,
    vdo: {
      base: (u.origin + u.pathname).replace(/\/+$/, ''),
      room: first(q.get('room') || q.get('r') || q.get('roomid')),
      password: q.get('password') || q.get('pw') || q.get('pass') || frag.get('p') || frag.get('password') || '',
      streamId,
      // The pasted link was a viewer link: keep it exactly as given for the overlay.
      isView: q.has('view') || q.has('v'),
    },
  };
}

const enc = encodeURIComponent;
function pw(v) { return v.password ? '&password=' + enc(v.password) : ''; }

// What the desk overlay shows. A pasted view link is used as given; a pasted push / join link is
// turned into the view of that stream (showing the publisher page on air would be wrong).
function camViewUrl(link, viewParams) {
  if (!link) return '';
  if (!link.vdo) return link.url;
  if (link.vdo.isView) return link.url;
  const v = link.vdo;
  return v.base + '/?' + (v.room ? 'room=' + enc(v.room) + '&' : '') + 'view=' + enc(v.streamId) + '&solo' + (viewParams ? '&' + viewParams : '') + pw(v);
}
// What the caster opens to send their camera into that stream.
function camJoinUrl(link, opts) {
  if (!link || !link.vdo) return '';
  const v = link.vdo, o = opts || {};
  return v.base + '/?' + (v.room ? 'room=' + enc(v.room) + '&' : '') + 'push=' + enc(v.streamId) + '&webcam'
    + (o.lang ? '&transcribe=' + enc(o.lang) : '') + (o.extra ? '&' + String(o.extra).replace(/^&+/, '') : '') + pw(v);
}
// A presence-only director console for that room (live monitor, connected dot). Needs a room.
function camDirectorUrl(link, apiKey) {
  if (!link || !link.vdo || !link.vdo.room) return '';
  const v = link.vdo;
  return v.base + '/?director=' + enc(v.room) + '&cleanoutput&novideo&noaudio' + (apiKey ? '&api=' + enc(apiKey) : '') + pw(v);
}

module.exports = { parseCamLink, camViewUrl, camJoinUrl, camDirectorUrl };
