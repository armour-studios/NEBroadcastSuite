'use strict';
// Whatever a producer pastes for a Challonge tournament -> the id Challonge's API takes.
//   https://challonge.com/abc123              -> abc123
//   https://challonge.com/fr/abc123/standings -> abc123   (locale prefix and sub-pages dropped)
//   https://leaguetrolli.challonge.com/LTPG2  -> leaguetrolli-LTPG2   (community / organisation
//   leaguetrolli.challonge.com/LTPG2             tournaments are "<subdomain>-<url>" in the API;
//   leaguetrolli/LTPG2                           the bare url alone is a 404)
//   leaguetrolli-LTPG2, abc123, 12345678      -> unchanged
const SUBPAGES = new Set(['standings', 'module', 'participants', 'stations', 'log', 'matches', 'settings', 'edit', 'predictions', 'groups', 'final_stage', 'announcements']);

function normalizeChallongeId(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  const looksUrl = /^https?:\/\//i.test(s) || /^([a-z0-9-]+\.)?challonge\.com\//i.test(s);
  if (looksUrl) {
    let u;
    try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch (e) { return s; }
    const host = u.hostname.toLowerCase();
    if (host !== 'challonge.com' && !host.endsWith('.challonge.com')) return s;
    const sub = host.endsWith('.challonge.com') ? host.slice(0, -'.challonge.com'.length).replace(/^www$/, '') : '';
    const parts = u.pathname.split('/').filter(Boolean);
    // Drop a leading locale ("/fr/", "/pt_BR/") and stop at the first sub-page.
    if (parts.length > 1 && /^[a-z]{2}(_[A-Z]{2})?$/.test(parts[0])) parts.shift();
    const slug = (parts.find((p) => !SUBPAGES.has(p.toLowerCase())) || '').replace(/\.(json|svg)$/i, '');
    if (!slug) return '';
    return sub && sub !== 'api' ? sub + '-' + slug : slug;
  }
  // "subdomain/url" typed by hand.
  const m = s.match(/^([a-z0-9][a-z0-9-]*)\/([A-Za-z0-9_]+)$/);
  if (m) return m[1].toLowerCase() + '-' + m[2];
  return s;
}

// A bare 404 ("Not found: /tournaments/x.json") reads like a bug: say what to check.
function challongeNotFound(id) {
  return 'Challonge could not find "' + id + '" with your API key. Check the link. A community tournament (name.challonge.com/...) is looked up as "name-url"'
    + (/-/.test(id) ? ' (done here)' : '') + ', and a private tournament is only visible to a key from an account that can see it on Challonge.';
}

module.exports = { normalizeChallongeId, challongeNotFound };
