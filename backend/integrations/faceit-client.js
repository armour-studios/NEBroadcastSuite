'use strict';

// FACEIT Data API v4 client — https://open.faceit.com/data/v4
//
// Auth is a SERVER-SIDE api key issued at developers.faceit.com (Apps ▸ your app ▸ API keys),
// sent as a plain bearer token. There is no OAuth handshake for read-only competition data, so
// this is a paste-a-key integration exactly like NXGEN and Challonge.
//
// Two competition kinds carry matches and both are supported, because organisers use them
// interchangeably: CHAMPIONSHIPS (a tournament with a bracket/stages) and HUBS (a rolling ladder).
// The endpoints differ only in their path prefix, so everything downstream shares one shape.

const https = require('https');

const FACEIT_BASE = 'https://open.faceit.com/data/v4';

function faceitGet(apiKey, path) {
  return new Promise((resolve, reject) => {
    if (!apiKey) return reject(new Error('No FACEIT API key. Add it in the FACEIT card under Apps.'));
    const url = new URL(FACEIT_BASE + path);
    const opts = {
      hostname: url.hostname,
      path: url.pathname + url.search,
      method: 'GET',
      headers: {
        'Authorization': 'Bearer ' + apiKey,
        'Accept': 'application/json',
        'User-Agent': 'BroadcastStudio/1.0'
      }
    };
    // Every failure carries the HTTP status, so a caller can tell "this championship does not
    // exist" (404 on the championship itself) from "it exists but has no matches yet" (404 on its
    // match list) instead of showing the same "Not found" for both.
    const fail = (status, text) => { const e = new Error(text); e.status = status; return e; };
    const req = https.request(opts, res => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        if (res.statusCode === 401 || res.statusCode === 403) {
          return reject(fail(res.statusCode, 'FACEIT rejected the API key. Check it in the FACEIT card under Apps (it must be a server-side key).'));
        }
        if (res.statusCode === 404) return reject(fail(404, 'Not found on FACEIT — check the championship/hub link.'));
        if (res.statusCode === 429) return reject(fail(429, 'FACEIT rate limit exceeded — retry in a moment.'));
        if (res.statusCode >= 400) {
          let msg = `HTTP ${res.statusCode}`;
          try {
            const j = JSON.parse(body);
            msg = j.message || (Array.isArray(j.errors) && j.errors[0] && j.errors[0].message) || j.error || msg;
          } catch {}
          return reject(fail(res.statusCode, 'FACEIT: ' + msg));
        }
        try { resolve(JSON.parse(body)); }
        catch { reject(new Error('Invalid JSON from FACEIT API')); }
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(new Error('FACEIT API request timed out')); });
    req.end();
  });
}

// Stable identity for a paged item, so a list that shifts under us mid-walk can't duplicate rows.
function faceitItemKey(it) {
  if (!it || typeof it !== 'object') return null;
  return it.match_id || it.subscription_id || it.championship_id || it.hub_id
      || (it.team && it.team.team_id) || it.team_id || it.user_id || it.player_id || null;
}

// Every list endpoint is offset/limit paged. Walk the WHOLE list — the bracket needs every round
// and the team import needs every entrant.
//
// The trap: FACEIT clamps `limit` per endpoint, and it does it SILENTLY. Ask a subscriptions or
// matches endpoint for 100 and it may hand back 20 with no error and no indication it capped you.
// That breaks the two obvious paging idioms in opposite directions:
//   • stopping when `batch.length < limit` quits after the FIRST page (20 of 128 teams imported),
//   • advancing the offset by the REQUESTED limit skips whole pages of results.
// So: advance by however many items actually came back, and stop only on an empty page.
async function faceitPaged(apiKey, path, { limit = 100, maxItems = 3000, maxRequests = 60 } = {}) {
  const items = [];
  const seen = new Set();
  const joiner = path.includes('?') ? '&' : '?';
  let offset = 0;
  for (let req = 0; req < maxRequests; req++) {
    const data = await faceitGet(apiKey, `${path}${joiner}offset=${offset}&limit=${limit}`);
    const batch = Array.isArray(data.items) ? data.items : [];
    if (!batch.length) break;
    let added = 0;
    for (const it of batch) {
      const key = faceitItemKey(it);
      if (key) { if (seen.has(key)) continue; seen.add(key); }
      items.push(it);
      added++;
    }
    offset += batch.length;
    if (items.length >= maxItems) break;
    // An endpoint that ignores `offset` would otherwise spin here re-reading page one forever.
    if (!added) break;
  }
  return items;
}

// FACEIT ships faceit_url with a literal "{lang}" placeholder — pasting that straight into an
// href gives the producer a dead link, so bake the language in.
function faceitUrl(u, lang = 'en') {
  return typeof u === 'string' ? u.replace('{lang}', lang) : '';
}

// A producer will paste the browser URL, not a bare UUID. Accept both, and report WHICH kind of
// page it is so the caller hits the right endpoint family. The id is the one right after the page
// kind in the link (an organizer page used to hand its ORGANIZER id over as a championship id, and
// FACEIT answered "Not found"):
//   https://www.faceit.com/en/championship/<uuid>/<name>/...       -> championship
//   https://www.faceit.com/en/ow2/championship/<uuid>/<name>       -> championship (game in the path)
//   https://www.faceit.com/en/ow2/tournament/<uuid>/...            -> championship (game tournament pages)
//   https://www.faceit.com/en/cs2/hub/<uuid>/<name>                -> hub
//   https://www.faceit.com/en/organizers/<uuid>/<name>/...         -> organizer (its championships)
//   https://www.faceit.com/en/organizers/<uuid>/x/championship/<uuid> -> that championship
//   https://www.faceit.com/en/cs2/room/1-<uuid>/...                -> room   (one match: not loadable here)
//   https://www.faceit.com/en/teams/<uuid>, /league/<name>/<uuid>  -> team / league (not loadable here)
// A bare UUID names no kind: it comes back as a championship with bare: true, and the caller's own
// type (the Championship / Hub dropdown) decides; fetchFaceitCompetition then tries the other kind
// if FACEIT has no such championship.
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function parseFaceitCompetition(input) {
  let raw = String(input || '').trim();
  if (!raw) return null;
  try { raw = decodeURIComponent(raw); } catch {}
  const after = (kind) => { const m = new RegExp('/' + kind + '/(?:[^/?#]+/)?(' + UUID_RE.source + ')', 'i').exec(raw); return m ? m[1].toLowerCase() : ''; };
  const right = (kind) => { const m = new RegExp('/' + kind + '/(?:1-)?(' + UUID_RE.source + ')', 'i').exec(raw); return m ? m[1].toLowerCase() : ''; };
  const champ = right('championships?') || right('tournaments?'), hub = right('hubs?'), org = right('organizers?');
  if (champ) return { id: champ, type: 'championship' };
  if (hub) return { id: hub, type: 'hub' };
  if (org) return { id: org, type: 'organizer' };
  const room = right('room'), team = right('teams?'), league = after('leagues?');
  if (room) return { id: room, type: 'room' };
  if (team) return { id: team, type: 'team' };
  if (league) return { id: league, type: 'league' };
  const id = (raw.match(UUID_RE) || [])[0] || '';
  if (!id) return null;
  return /^[0-9a-f-]{36}$/i.test(raw) ? { id: id.toLowerCase(), type: 'championship', bare: true } : { id: id.toLowerCase(), type: 'championship' };
}

// What to tell the producer when the pasted text cannot be loaded as a competition ('' = it can).
function faceitInputProblem(input) {
  const raw = String(input || '').trim();
  if (!raw) return 'Paste a FACEIT championship or hub link first.';
  const parsed = parseFaceitCompetition(raw);
  if (!parsed) {
    return /faceit\.com/i.test(raw)
      ? 'That FACEIT link has no championship, hub or organizer id. Open the championship page on faceit.com and copy the link from the address bar (faceit.com/en/championship/<id>/<name>).'
      : 'That is not a FACEIT link or ID. Paste the championship link from faceit.com (faceit.com/en/championship/<id>/<name>), or search for it by name on the Event page.';
  }
  if (parsed.type === 'room') return 'That is a FACEIT match room (one match), not a championship. Open the championship that match belongs to and paste its link.';
  if (parsed.type === 'team') return 'That is a FACEIT team page, not a championship. Open the championship the team plays in and paste its link.';
  if (parsed.type === 'league') return 'FACEIT league pages (such as ESEA) cannot be loaded here. Open the championship for your division and paste its link.';
  return '';
}

// One line for the panel after a load. A championship whose bracket FACEIT has not drawn yet has
// sign-ups but no matches; that is normal hours before the start, not an error.
function faceitLoadSummary({ name, type, teamsCount, matchesCount }) {
  const what = `"${name}"`;
  if (matchesCount) return `Loaded ${what}: ${teamsCount} teams, ${matchesCount} matches.`;
  const teams = teamsCount ? `${teamsCount} team${teamsCount === 1 ? '' : 's'} signed up. ` : '';
  return type === 'hub'
    ? `Loaded ${what}. ${teams}No matches in this hub yet: they appear here as players start them.`
    : `Loaded ${what}. ${teams}No matches scheduled yet: they fill in once FACEIT seeds the bracket. The app keeps checking, so there is nothing to do but wait.`;
}

// Is the key good? One plain authenticated read (the games list). The old check searched
// championships for "a", which FACEIT refuses as an invalid search query, so a good key read as broken.
async function testFaceitKey(apiKey) {
  return faceitGet(apiKey, '/games?offset=0&limit=1');
}

// ── Championships ────────────────────────────────────────────────────────────

// Search is for championship NAMES. FACEIT answers "invalid search query" to a pasted link, an ID
// or a one- or two-letter name (GitHub #7), so those never reach the endpoint: a link or an ID
// loads directly, and a name too short to search returns nothing yet.
const FACEIT_SEARCH_MIN_CHARS = 3;
async function searchFaceitChampionships(apiKey, { name = '', game = '', region = '', type = 'all', limit = 30 } = {}) {
  const q = String(name || '').trim();
  if (UUID_RE.test(q) || /faceit\.com|^https?:\/\//i.test(q)) {
    const e = new Error('That is a FACEIT link or ID, not a name. Paste it and press Load: it loads directly, no search needed.');
    e.status = 400;
    throw e;
  }
  if (q.length < FACEIT_SEARCH_MIN_CHARS) return [];
  const qs = new URLSearchParams();
  qs.set('name', q);
  if (game) qs.set('game', game);
  if (region) qs.set('region', region);
  if (type) qs.set('type', type);
  qs.set('offset', '0');
  qs.set('limit', String(Math.min(50, Math.max(1, limit))));
  let data;
  try { data = await faceitGet(apiKey, '/search/championships?' + qs.toString()); }
  catch (e) {
    if (e && e.status === 400) {
      const f = new Error(`FACEIT could not search for "${q}". Try a longer part of the championship name, or paste the championship link and press Load.`);
      f.status = 400;
      throw f;
    }
    throw e;
  }
  return Array.isArray(data.items) ? data.items : [];
}

async function getFaceitChampionship(apiKey, id) {
  return faceitGet(apiKey, `/championships/${encodeURIComponent(id)}?expanded=organizer,game`);
}

async function getFaceitChampionshipMatches(apiKey, id, type = 'all') {
  return faceitPaged(apiKey, `/championships/${encodeURIComponent(id)}/matches?type=${encodeURIComponent(type)}`);
}

// One team's full record — crest + members. Used to backfill entrants whose subscription and
// match rows both came back without an avatar or a roster.
async function getFaceitTeam(apiKey, teamId) {
  return faceitGet(apiKey, `/teams/${encodeURIComponent(teamId)}`);
}

async function getFaceitChampionshipSubscriptions(apiKey, id) {
  return faceitPaged(apiKey, `/championships/${encodeURIComponent(id)}/subscriptions`);
}

async function getFaceitChampionshipResults(apiKey, id) {
  // Only league/swiss-style championships expose results; a plain bracket 404s or returns empty.
  // Standings are a nice-to-have, never a reason to fail the whole import.
  try { return await faceitPaged(apiKey, `/championships/${encodeURIComponent(id)}/results`, { maxItems: 500 }); }
  catch { return []; }
}

// ── Hubs ─────────────────────────────────────────────────────────────────────

async function getFaceitHub(apiKey, id) {
  return faceitGet(apiKey, `/hubs/${encodeURIComponent(id)}?expanded=organizer,game`);
}

async function getFaceitHubMatches(apiKey, id, type = 'all') {
  return faceitPaged(apiKey, `/hubs/${encodeURIComponent(id)}/matches?type=${encodeURIComponent(type)}`);
}

// Hubs have members (players), not team subscriptions — team names come off the matches instead.
async function getFaceitHubMembers(apiKey, id) {
  try { return await faceitPaged(apiKey, `/hubs/${encodeURIComponent(id)}/members`, { maxItems: 500 }); }
  catch { return []; }
}

// ── Organizers (the "my events" analogue — an org's own championships/hubs) ───

async function getFaceitOrganizerByName(apiKey, name) {
  return faceitGet(apiKey, '/organizers?name=' + encodeURIComponent(name));
}

async function getFaceitOrganizer(apiKey, id) {
  return faceitGet(apiKey, `/organizers/${encodeURIComponent(id)}`);
}

async function getFaceitOrganizerChampionships(apiKey, id) {
  return faceitPaged(apiKey, `/organizers/${encodeURIComponent(id)}/championships`, { maxItems: 300 });
}

async function getFaceitOrganizerHubs(apiKey, id) {
  try { return await faceitPaged(apiKey, `/organizers/${encodeURIComponent(id)}/hubs`, { maxItems: 300 }); }
  catch { return []; }
}

// ── Matches ──────────────────────────────────────────────────────────────────

async function getFaceitMatch(apiKey, matchId) {
  return faceitGet(apiKey, `/matches/${encodeURIComponent(matchId)}`);
}

// ── One competition, everything a load or a live poll needs ──────────────────
//
// The championship (or hub) itself is read FIRST and on its own, because only a 404 there means
// the id is wrong. The lists come after it and a 404 on a list means "nothing there yet": a
// championship whose bracket FACEIT has not drawn (hours before the start) has no match list, and
// that used to fail the whole load with "Not found on FACEIT — check the championship/hub ID"
// while the championship was right there (GitHub #7).
//
// A 404 on the competition tries the OTHER kind once before giving up: the Championship / Hub
// dropdown defaults to Championship, so a pasted hub ID (or a bare championship ID with the
// dropdown on Hub) asked the wrong endpoint family.
//
// Any public championship or hub can be read with a server-side key; it does not have to be one
// the key's owner organises.
function faceitNotFound(id) {
  const e = new Error(`FACEIT has no public championship or hub with the ID ${id}. Copy the link from the championship's own page on faceit.com (not a match room or team page) and paste that.`);
  e.status = 404;
  return e;
}
async function fetchFaceitCompetition(apiKey, id, type) {
  const read = (kind) => (kind === 'hub' ? getFaceitHub(apiKey, id) : getFaceitChampionship(apiKey, id));
  let kind = type === 'hub' ? 'hub' : 'championship';
  let comp;
  try { comp = await read(kind); }
  catch (e) {
    if (!e || e.status !== 404) throw e;
    const other = kind === 'hub' ? 'championship' : 'hub';
    try { comp = await read(other); kind = other; }
    catch (e2) { if (e2 && e2.status === 404) throw faceitNotFound(id); throw e2; }
  }
  const noneYet = (p) => p.catch((e) => { if (e && e.status === 404) return []; throw e; });
  if (kind === 'hub') {
    const matches = await noneYet(getFaceitHubMatches(apiKey, id, 'all'));
    return { comp, type: kind, matches, subs: [], results: [] };
  }
  const [matches, subs, results] = await Promise.all([
    noneYet(getFaceitChampionshipMatches(apiKey, id, 'all')),
    noneYet(getFaceitChampionshipSubscriptions(apiKey, id)),
    getFaceitChampionshipResults(apiKey, id)
  ]);
  return { comp, type: kind, matches, subs, results };
}

module.exports = {
  testFaceitKey,
  faceitGet,
  faceitUrl,
  parseFaceitCompetition,
  faceitInputProblem,
  faceitLoadSummary,
  fetchFaceitCompetition,
  searchFaceitChampionships,
  getFaceitChampionship,
  getFaceitChampionshipMatches,
  getFaceitTeam,
  getFaceitChampionshipSubscriptions,
  getFaceitChampionshipResults,
  getFaceitHub,
  getFaceitHubMatches,
  getFaceitHubMembers,
  getFaceitOrganizerByName,
  getFaceitOrganizer,
  getFaceitOrganizerChampionships,
  getFaceitOrganizerHubs,
  getFaceitMatch
};
