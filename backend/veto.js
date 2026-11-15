// backend/veto.js — multi-game map-veto data + sequence engine.
// Pure helpers; server.js owns the live state and broadcasting.
//
// Per game we need three things the recon flagged as missing:
//   1) a MAP POOL (names + images),
//   2) a competitive VETO FORMAT per best-of (the ban/pick order + who acts),
//   3) a way to resolve "team index 0/1" → the concrete side ('a'/'b') that starts.

const series = require('./series');

// ── Map pools ───────────────────────────────────────────────────────────────
// CS2 ships with radar PNGs we already host; other games carry names (drop images
// into /assets/<game>/maps/ later and fill the `image` field to light them up).
const MAP_POOLS = {
  // Every CS2 map we have radar art for. `tier` works exactly like Smash's (see below): a default
  // ruleset hint that seeds the guided veto's "Ban from" picker — the veto bans from the 7-map
  // Active Duty pool unless the producer picks Reserve or all maps. The Map Pool / Series editors
  // always list the whole set, so an event running Cache or Overpass can still put it on the board.
  csgo: [
    { id: 'mirage',   name: 'Mirage',   tier: 'Active Duty', image: '/assets/csgo/maps/de_mirage.png' },
    { id: 'inferno',  name: 'Inferno',  tier: 'Active Duty', image: '/assets/csgo/maps/de_inferno.png' },
    { id: 'nuke',     name: 'Nuke',     tier: 'Active Duty', image: '/assets/csgo/maps/de_nuke.png' },
    { id: 'ancient',  name: 'Ancient',  tier: 'Active Duty', image: '/assets/csgo/maps/de_ancient.png' },
    { id: 'anubis',   name: 'Anubis',   tier: 'Active Duty', image: '/assets/csgo/maps/de_anubis.png' },
    { id: 'dust2',    name: 'Dust II',  tier: 'Active Duty', image: '/assets/csgo/maps/de_dust2.png' },
    { id: 'train',    name: 'Train',    tier: 'Active Duty', image: '/assets/csgo/maps/de_train.png' },
    { id: 'overpass', name: 'Overpass', tier: 'Reserve',     image: '/assets/csgo/maps/de_overpass.png' },
    { id: 'vertigo',  name: 'Vertigo',  tier: 'Reserve',     image: '/assets/csgo/maps/de_vertigo.png' },
    { id: 'cache',    name: 'Cache',    tier: 'Reserve',     image: '/assets/csgo/maps/de_cache.png' },
    { id: 'office',   name: 'Office',   tier: 'Reserve',     image: '/assets/csgo/maps/cs_office.png' },
    { id: 'italy',    name: 'Italy',    tier: 'Reserve',     image: '/assets/csgo/maps/cs_italy.png' },
    { id: 'basalt',   name: 'Basalt',   tier: 'Reserve',     image: '/assets/csgo/maps/de_basalt.png' },
    { id: 'edin',     name: 'Edin',     tier: 'Reserve',     image: '/assets/csgo/maps/de_edin.png' },
    { id: 'palais',   name: 'Palais',   tier: 'Reserve',     image: '/assets/csgo/maps/de_palais.png' },
    { id: 'whistle',  name: 'Whistle',  tier: 'Reserve',     image: '/assets/csgo/maps/de_whistle.png' }
  ],
  // Valorant — `tier` works like CS2's: the guided veto bans from the 7-map Active Pool by default
  // (STD7 is authored for 7), the producer can pick Reserve or all maps; Map Pool / Series list all.
  // Map art: valorant-api.com splash images at 1000x563. A map with no image falls back to the
  // generated /assets/valorant/maps/<id>.svg placeholder.
  valorant: [
    { id: 'ascent',   name: 'Ascent',   tier: 'Active Pool', image: '/assets/valorant/maps/ascent.webp' },
    { id: 'bind',     name: 'Bind',     tier: 'Active Pool', image: '/assets/valorant/maps/bind.webp' },
    { id: 'haven',    name: 'Haven',    tier: 'Active Pool', image: '/assets/valorant/maps/haven.webp' },
    { id: 'lotus',    name: 'Lotus',    tier: 'Active Pool', image: '/assets/valorant/maps/lotus.webp' },
    { id: 'split',    name: 'Split',    tier: 'Active Pool', image: '/assets/valorant/maps/split.webp' },
    { id: 'sunset',   name: 'Sunset',   tier: 'Active Pool', image: '/assets/valorant/maps/sunset.webp' },
    { id: 'abyss',    name: 'Abyss',    tier: 'Active Pool', image: '/assets/valorant/maps/abyss.webp' },
    { id: 'breeze',   name: 'Breeze',   tier: 'Reserve',     image: '/assets/valorant/maps/breeze.webp' },
    { id: 'corrode',  name: 'Corrode',  tier: 'Reserve',     image: '/assets/valorant/maps/corrode.webp' },
    { id: 'fracture', name: 'Fracture', tier: 'Reserve',     image: '/assets/valorant/maps/fracture.webp' },
    { id: 'icebox',   name: 'Icebox',   tier: 'Reserve',     image: '/assets/valorant/maps/icebox.webp' },
    { id: 'pearl',    name: 'Pearl',    tier: 'Reserve',     image: '/assets/valorant/maps/pearl.webp' },
    { id: 'summit',   name: 'Summit',   tier: 'Reserve',     image: '/assets/valorant/maps/summit.webp' }
  ],
  // Rainbow Six Siege — `tier` like Valorant's: the guided veto bans from the 9-map Active Pool (the
  // pro pool, 2025-26) with the R6 9-map orders below; the producer can pick Reserve or all maps.
  // Map art: Liquipedia Commons (scripts/download-r6-maps.js), 1000x563.
  rainbow6: [
    { id: 'bank',       name: 'Bank',             tier: 'Active Pool', image: '/assets/rainbow6/maps/bank.jpg' },
    { id: 'border',     name: 'Border',           tier: 'Active Pool', image: '/assets/rainbow6/maps/border.jpg' },
    { id: 'chalet',     name: 'Chalet',           tier: 'Active Pool', image: '/assets/rainbow6/maps/chalet.jpg' },
    { id: 'clubhouse',  name: 'Clubhouse',        tier: 'Active Pool', image: '/assets/rainbow6/maps/clubhouse.jpg' },
    { id: 'consulate',  name: 'Consulate',        tier: 'Active Pool', image: '/assets/rainbow6/maps/consulate.jpg' },
    { id: 'kafe',       name: 'Kafe Dostoyevsky', tier: 'Active Pool', image: '/assets/rainbow6/maps/kafe.jpg' },
    { id: 'lair',       name: 'Lair',             tier: 'Active Pool', image: '/assets/rainbow6/maps/lair.jpg' },
    { id: 'labs',       name: 'Nighthaven Labs',  tier: 'Active Pool', image: '/assets/rainbow6/maps/labs.jpg' },
    { id: 'skyscraper', name: 'Skyscraper',       tier: 'Active Pool', image: '/assets/rainbow6/maps/skyscraper.jpg' },
    { id: 'oregon',     name: 'Oregon',           tier: 'Reserve',     image: '/assets/rainbow6/maps/oregon.jpg' },
    { id: 'villa',      name: 'Villa',            tier: 'Reserve',     image: '/assets/rainbow6/maps/villa.jpg' },
    { id: 'coastline',  name: 'Coastline',        tier: 'Reserve',     image: '/assets/rainbow6/maps/coastline.jpg' },
    { id: 'outback',    name: 'Outback',          tier: 'Reserve',     image: '/assets/rainbow6/maps/outback.jpg' },
    { id: 'themepark',  name: 'Theme Park',       tier: 'Reserve',     image: '/assets/rainbow6/maps/themepark.jpg' },
    { id: 'fortress',   name: 'Fortress',         tier: 'Reserve',     image: '/assets/rainbow6/maps/fortress.jpg' },
    { id: 'kanal',      name: 'Kanal',            tier: 'Reserve',     image: '/assets/rainbow6/maps/kanal.jpg' },
    { id: 'favela',     name: 'Favela',           tier: 'Reserve',     image: '/assets/rainbow6/maps/favela.jpg' },
    { id: 'hereford',   name: 'Hereford Base',    tier: 'Reserve',     image: '/assets/rainbow6/maps/hereford.jpg' },
    { id: 'house',      name: 'House',            tier: 'Reserve',     image: '/assets/rainbow6/maps/house.jpg' },
    { id: 'yacht',      name: 'Yacht',            tier: 'Reserve',     image: '/assets/rainbow6/maps/yacht.jpg' }
  ],
  // Super Smash Bros. Ultimate — the legal stage list most modern rulesets run.
  //
  // `tier` is a DEFAULT ruleset hint, not a property of the stage: every event is different, and
  // plenty run no strike phase at all. It seeds the guided veto's "Strike from" picker (which the
  // producer can override, or ignore entirely by never starting a veto) and nothing else.
  // Deliberately NOT `type` — that field is intrinsic map data (Overwatch's Control/Hybrid, always
  // true of the map) and the Series editor auto-labels the graphic from it. Tagging stages with
  // `type:'Starter'` stamped a ruleset onto every card of every Smash event.
  // Stage art is fetched by assets/fetch-smash-stages.js.
  smash: [
    { id: 'battlefield',        name: 'Battlefield',          tier: 'Starter',     image: '/assets/smash/maps/battlefield.png' },
    { id: 'final-destination',  name: 'Final Destination',    tier: 'Starter',     image: '/assets/smash/maps/final-destination.png' },
    { id: 'small-battlefield',  name: 'Small Battlefield',    tier: 'Starter',     image: '/assets/smash/maps/small-battlefield.png' },
    { id: 'pokemon-stadium-2',  name: 'Pokémon Stadium 2',    tier: 'Starter',     image: '/assets/smash/maps/pokemon-stadium-2.png' },
    { id: 'smashville',         name: 'Smashville',           tier: 'Starter',     image: '/assets/smash/maps/smashville.png' },
    { id: 'hollow-bastion',     name: 'Hollow Bastion',       tier: 'Counterpick', image: '/assets/smash/maps/hollow-bastion.png' },
    { id: 'town-and-city',      name: 'Town and City',        tier: 'Counterpick', image: '/assets/smash/maps/town-and-city.png' },
    { id: 'kalos-pokemon-league', name: 'Kalos Pokémon League', tier: 'Counterpick', image: '/assets/smash/maps/kalos-pokemon-league.png' },
    { id: 'yoshis-story',       name: "Yoshi's Story",        tier: 'Counterpick', image: '/assets/smash/maps/yoshis-story.png' }
  ],
  // Overwatch — full standard-mode map list (synced via scripts/download-ow-heroes.js). type field drives the center display in overwatch.html.
  // Map images sourced from Liquipedia (liquipedia.net/overwatch/Maps) and hosted locally.
  overwatch: [
    // Control
    { id: 'ilios',               name: 'Ilios',                type: 'Control',   image: '/assets/overwatch/maps/ilios.jpg' },
    { id: 'lijiang',             name: 'Lijiang Tower',        type: 'Control',   image: '/assets/overwatch/maps/lijiang.jpg' },
    { id: 'oasis',               name: 'Oasis',                type: 'Control',   image: '/assets/overwatch/maps/oasis.jpg' },
    { id: 'nepal',               name: 'Nepal',                type: 'Control',   image: '/assets/overwatch/maps/nepal.jpg' },
    { id: 'samoa',               name: 'Samoa',                type: 'Control',   image: '/assets/overwatch/maps/samoa.jpg' },
    { id: 'antarctic-peninsula', name: 'Antarctic Peninsula',  type: 'Control',   image: '/assets/overwatch/maps/antarctic-peninsula.jpg' },
    { id: 'busan', name: "Busan", type: 'Control', image: '/assets/overwatch/maps/busan.jpg' },
    { id: 'gogadoro', name: "Gogadoro", type: 'Control', image: '/assets/overwatch/maps/gogadoro.jpg' },
    { id: 'wuxing-university', name: "Wuxing University", type: 'Control', image: '/assets/overwatch/maps/wuxing-university.jpg' },
    { id: 'arena-victoriae', name: "Arena Victoriae", type: 'Control', image: '/assets/overwatch/maps/arena-victoriae.jpg' },
    // Hybrid
    { id: 'kings-row',           name: "King's Row",           type: 'Hybrid',    image: '/assets/overwatch/maps/kings-row.jpg' },
    { id: 'numbani',             name: 'Numbani',              type: 'Hybrid',    image: '/assets/overwatch/maps/numbani.jpg' },
    { id: 'midtown',             name: 'Midtown',              type: 'Hybrid',    image: '/assets/overwatch/maps/midtown.jpg' },
    { id: 'paraiso',             name: 'Paraíso',              type: 'Hybrid',    image: '/assets/overwatch/maps/paraiso.png' },
    { id: 'blizzard-world',      name: 'Blizzard World',       type: 'Hybrid',    image: '/assets/overwatch/maps/blizzard-world.jpg' },
    { id: 'eichenwalde', name: "Eichenwalde", type: 'Hybrid', image: '/assets/overwatch/maps/eichenwalde.jpg' },
    { id: 'hollywood', name: "Hollywood", type: 'Hybrid', image: '/assets/overwatch/maps/hollywood.jpg' },
    { id: 'neon-junction', name: "Neon Junction", type: 'Hybrid', image: '/assets/overwatch/maps/neon-junction.png' },
    // Escort
    { id: 'dorado',              name: 'Dorado',               type: 'Escort',    image: '/assets/overwatch/maps/dorado.jpg' },
    { id: 'circuit-royal',       name: 'Circuit Royal',        type: 'Escort',    image: '/assets/overwatch/maps/circuit-royal.png' },
    { id: 'havana',              name: 'Havana',               type: 'Escort',    image: '/assets/overwatch/maps/havana.jpg' },
    { id: 'junkertown',          name: 'Junkertown',           type: 'Escort',    image: '/assets/overwatch/maps/junkertown.jpg' },
    { id: 'rialto', name: "Rialto", type: 'Escort', image: '/assets/overwatch/maps/rialto.jpg' },
    { id: 'route-66', name: "Route 66", type: 'Escort', image: '/assets/overwatch/maps/route-66.jpg' },
    { id: 'shambali-monastery', name: "Shambali Monastery", type: 'Escort', image: '/assets/overwatch/maps/shambali-monastery.jpg' },
    { id: 'watchpoint-gibraltar', name: "Watchpoint: Gibraltar", type: 'Escort', image: '/assets/overwatch/maps/watchpoint-gibraltar.jpg' },
    { id: 'watchpoint-grimsvotn', name: "Watchpoint: Grimsvotn", type: 'Escort', image: '/assets/overwatch/maps/watchpoint-grimsvotn.webp' },
    // Push
    { id: 'new-queen-street',    name: 'New Queen Street',     type: 'Push',      image: '/assets/overwatch/maps/new-queen-street.jpg' },
    { id: 'esperanca',           name: 'Esperança',            type: 'Push',      image: '/assets/overwatch/maps/esperanca.jpg' },
    { id: 'colosseo',            name: 'Colosseo',             type: 'Push',      image: '/assets/overwatch/maps/colosseo.jpg' },
    { id: 'runasapi',            name: 'Runasapi',             type: 'Push',      image: '/assets/overwatch/maps/runasapi.jpg' },
    { id: 'place-lacroix', name: "Place Lacroix", type: 'Push', image: '/assets/overwatch/maps/place-lacroix.jpg' },
    { id: 'redwood-dam', name: "Redwood Dam", type: 'Push', image: '/assets/overwatch/maps/redwood-dam.jpg' },
    // Flashpoint
    { id: 'suravasa',            name: 'Suravasa',             type: 'Flashpoint', image: '/assets/overwatch/maps/suravasa.jpg' },
    { id: 'new-junk-city',       name: 'New Junk City',        type: 'Flashpoint', image: '/assets/overwatch/maps/new-junk-city.jpg' },
    { id: 'aatlis', name: "Aatlis", type: 'Flashpoint', image: '/assets/overwatch/maps/aatlis.jpg' },
    // Clash
    { id: 'hanaoka', name: "Hanaoka", type: 'Clash', image: '/assets/overwatch/maps/hanaoka.jpg' },
    { id: 'throne-of-anubis', name: "Throne of Anubis", type: 'Clash', image: '/assets/overwatch/maps/throne-of-anubis.jpg' },
    // Assault (legacy 2CP — still played in custom/scrim pools)
    { id: 'anubis', name: "Temple of Anubis", type: 'Assault', image: '/assets/overwatch/maps/anubis.jpg' },
    { id: 'hanamura', name: "Hanamura", type: 'Assault', image: '/assets/overwatch/maps/hanamura.jpg' },
    { id: 'horizon', name: "Horizon Lunar Colony", type: 'Assault', image: '/assets/overwatch/maps/horizon.jpg' },
    { id: 'paris', name: "Paris", type: 'Assault', image: '/assets/overwatch/maps/paris.jpg' },
    { id: 'volskaya', name: "Volskaya Industries", type: 'Assault', image: '/assets/overwatch/maps/volskaya.jpg' }
  ],
  // Call of Duty — the Black Ops 7 CDL 2026 maps (launch pool plus the Stage III additions). A CoD map
  // is played in a MODE picked per series slot (MODE_OPTIONS.cod), so no map carries a fixed type.
  // Update the list when the League changes its pool; producers can also type any map in the editor.
  cod: [
    { id: 'blackheart', name: 'Blackheart' }, { id: 'cliff-town', name: 'Cliff Town' }, { id: 'colossus', name: 'Colossus' },
    { id: 'den', name: 'Den' }, { id: 'exposure', name: 'Exposure' }, { id: 'fringe', name: 'Fringe' },
    { id: 'gridlock', name: 'Gridlock' }, { id: 'plaza', name: 'Plaza' }, { id: 'raid', name: 'Raid' },
    { id: 'sake', name: 'Sake' }, { id: 'scar', name: 'Scar' }
  ],
  // Marvel Rivals — verified Ignite 2026 / MRC S7 competitive pool (14 maps, syncs with the
  // in-game Competitive pool each season — see docs/marvel-rivals-production.md). Map 1 of a
  // series is always Domination. Images best-effort from assets/maps/marvel-rivals/.
  'marvel-rivals': [
    { id: 'birnin-tchalla',    name: "Birnin T'Challa",        type: 'Domination',  image: '/assets/maps/marvel-rivals/birnin-tchaka.png' },
    { id: 'hells-heaven',      name: "Hell's Heaven",          type: 'Domination',  image: '/assets/maps/marvel-rivals/hydra-charteris-base.png' },
    { id: 'krakoa',            name: 'Krakoa',                 type: 'Domination',  image: '/assets/maps/marvel-rivals/krakoa-grove.png' },
    { id: 'celestial-husk',    name: 'Celestial Husk',         type: 'Domination',  image: '' },
    { id: 'yggdrasill-path',   name: 'Yggdrasill Path',        type: 'Convoy',      image: '/assets/maps/marvel-rivals/yggsgard.png' },
    { id: 'spider-islands',    name: 'Spider-Islands',         type: 'Convoy',      image: '/assets/maps/marvel-rivals/klyntar-spider-islands.png' },
    { id: 'midtown',           name: 'Midtown',                type: 'Convoy',      image: '/assets/maps/marvel-rivals/midtown.png' },
    { id: 'arakko',            name: 'Arakko',                 type: 'Convoy',      image: '/assets/maps/marvel-rivals/hellfire-gala-arakko.png' },
    { id: 'museum-of-contemplation', name: 'Museum of Contemplation', type: 'Convoy', image: '' },
    { id: 'hall-of-djalia',    name: 'Hall of Djalia',         type: 'Convergence', image: '/assets/maps/marvel-rivals/hall-of-djalia.png' },
    { id: 'symbiotic-surface', name: 'Symbiotic Surface',      type: 'Convergence', image: '' },
    { id: 'central-park',      name: 'Central Park',           type: 'Convergence', image: '/assets/maps/marvel-rivals/central-park.png' },
    { id: 'heart-of-heaven',   name: 'Heart of Heaven',        type: 'Convergence', image: '' },
    { id: 'shin-shibuya',      name: 'Shin-Shibuya',           type: 'Convergence', image: '/assets/maps/marvel-rivals/shin-shibuya.png' }
  ],
  // Rocket League — arenas are cosmetic (no real competitive veto); included so the app can
  // show/select an arena on the board if a tournament chooses to. type is the GAME MODE played
  // on it: every arena ships as Standard (the competitive playlist name producers and casters
  // use; the game files call the same mode "Soccar") and the producer can switch any row to
  // Hoops/Dropshot/Snow Day/Rumble/Heatseeker (see MODE_OPTIONS) — RL mode is chosen per game,
  // not baked into the arena. Only arenas with real art in assets/rocket-league/maps are listed.
  'rocket-league': [
    { id: 'dfh-stadium', name: 'DFH Stadium', type: 'Standard', image: '/assets/rocket-league/maps/dfh-stadium.jpg' },
    { id: 'mannfield', name: 'Mannfield', type: 'Standard', image: '/assets/rocket-league/maps/mannfield.jpg' },
    { id: 'champions-field', name: 'Champions Field', type: 'Standard', image: '/assets/rocket-league/maps/champions-field.jpg' },
    { id: 'neo-tokyo', name: 'Neo Tokyo', type: 'Standard', image: '/assets/rocket-league/maps/neo-tokyo.jpg' },
    { id: 'beckwith-park', name: 'Beckwith Park', type: 'Standard', image: '/assets/rocket-league/maps/beckwith-park.jpg' },
    { id: 'urban-central', name: 'Urban Central', type: 'Standard', image: '/assets/rocket-league/maps/urban-central.jpg' },
    { id: 'utopia-coliseum', name: 'Utopia Coliseum', type: 'Standard', image: '/assets/rocket-league/maps/utopia-coliseum.jpg' },
    { id: 'salty-shores', name: 'Salty Shores', type: 'Standard', image: '/assets/rocket-league/maps/salty-shores.jpg' },
    { id: 'aquadome', name: 'AquaDome', type: 'Standard', image: '/assets/rocket-league/maps/aquadome.jpg' },
    { id: 'wasteland', name: 'Wasteland', type: 'Standard', image: '/assets/rocket-league/maps/wasteland.jpg' },
    { id: 'farmstead', name: 'Farmstead', type: 'Standard', image: '/assets/rocket-league/maps/farmstead.jpg' },
    { id: 'forbidden-temple', name: 'Forbidden Temple', type: 'Standard', image: '/assets/rocket-league/maps/forbidden-temple.jpg' },
    { id: 'neon-fields', name: 'Neon Fields', type: 'Standard', image: '/assets/rocket-league/maps/neon-fields.jpg' },
    { id: 'starbase-arc', name: 'Starbase ARC', type: 'Standard', image: '/assets/rocket-league/maps/starbase-arc.jpg' },
    { id: 'deadeye-canyon', name: 'Deadeye Canyon', type: 'Standard', image: '/assets/rocket-league/maps/deadeye-canyon.jpg' },
    { id: 'drift-woods', name: 'Drift Woods', type: 'Standard', image: '/assets/rocket-league/maps/drift-woods.jpg' },
    { id: 'estadio-vida', name: 'Estadio Vida', type: 'Standard', image: '/assets/rocket-league/maps/estadio-vida.jpg' },
    { id: 'futura-garden', name: 'Futura Garden', type: 'Standard', image: '/assets/rocket-league/maps/futura-garden.jpg' },
    { id: 'parc-de-paris', name: 'Parc de Paris', type: 'Standard', image: '/assets/rocket-league/maps/parc-de-paris.jpg' },
    { id: 'rivals-arena', name: 'Rivals Arena', type: 'Standard', image: '/assets/rocket-league/maps/rivals-arena.jpg' },
    { id: 'sovereign-heights', name: 'Sovereign Heights', type: 'Standard', image: '/assets/rocket-league/maps/sovereign-heights.jpg' },
    { id: 'boostfield-mall', name: 'Boostfield Mall', type: 'Standard', image: '/assets/rocket-league/maps/boostfield-mall.jpg' }
  ]
};

// Game modes selectable per map row (VETO_META.modes, broadcast to the control panel). A game
// absent here just gets no mode dropdown. Icons for these live at /assets/<game>/modes/ and are
// resolved by slug in the overlay + panel (mapscreen.html MODE_IMG).
const MODE_OPTIONS = {
  overwatch:       ['Control', 'Hybrid', 'Escort', 'Push', 'Flashpoint', 'Clash', 'Assault'],
  'marvel-rivals': ['Domination', 'Convoy', 'Convergence'],
  'rocket-league': ['Standard', 'Hoops', 'Dropshot', 'Snow Day', 'Rumble', 'Heatseeker', 'Spike Rush'],
  // CDL modes: Hardpoint / Search & Destroy / Overload (Black Ops 7); Control for the older titles.
  cod:             ['Hardpoint', 'Search & Destroy', 'Overload', 'Control']
};

// Per-game terminology so the UI/board read correctly per selection type.
const VETO_META = {
  csgo:            { kind: 'map',   banWord: 'Ban',    unit: 'map', strikeFrom: 'Active Duty' },
  valorant:        { kind: 'map',   banWord: 'Ban',    unit: 'map', strikeFrom: 'Active Pool' },
  rainbow6:        { kind: 'map',   banWord: 'Ban',    unit: 'map', strikeFrom: 'Active Pool' },
  cod:             { kind: 'map',   banWord: 'Ban',    unit: 'map', modes: MODE_OPTIONS.cod },
  overwatch:       { kind: 'map',   banWord: 'Ban',    unit: 'map', hasBans: true, modes: MODE_OPTIONS.overwatch },
  'marvel-rivals': { kind: 'map',   banWord: 'Ban',    unit: 'map', modes: MODE_OPTIONS['marvel-rivals'] },
  'rocket-league': { kind: 'arena', banWord: 'Ban',    unit: 'arena', modes: MODE_OPTIONS['rocket-league'] },
  // strikeFrom = the DEFAULT stage tier the guided veto strikes from; the producer can pick any
  // tier (or all stages) per event, and an event with no ban phase simply never starts a veto.
  smash:           { kind: 'stage', banWord: 'Strike', unit: 'stage', strikeFrom: 'Starter' }
};
function getMeta(game) { return VETO_META[game] || { kind: 'map', banWord: 'Ban', unit: 'map' }; }

// ── Veto formats ─────────────────────────────────────────────────────────────
// Each step is [action, teamIdx]; teamIdx 0 = the side that bans first, 1 = the other.
// Deciders are implicit (the maps left after every ban/pick), so formats list only
// the manual ban/pick steps. STD7 = the standard CS2/Valorant 7-map orders.
const STD7 = {
  1: [['ban', 0], ['ban', 1], ['ban', 0], ['ban', 1], ['ban', 0], ['ban', 1]],          // → 1 decider
  3: [['ban', 0], ['ban', 1], ['pick', 0], ['pick', 1], ['ban', 0], ['ban', 1]],          // → 3 maps
  5: [['ban', 0], ['ban', 1], ['pick', 0], ['pick', 1], ['pick', 0], ['pick', 1]]          // → 5 maps
};
// Smash Ultimate game-1 stage striking: alternating 1-2-2-…-1 until ONE stage remains.
// Built from the starter count rather than hardcoded, so a ruleset running 3, 7 or 9 starters
// still resolves to exactly one stage — a fixed 4-strike list silently left 5 stages standing
// the moment the pool grew past five.
function smashStrikeOrder(starters) {
  const n = Number(starters) || 0;
  // Nothing to strike: one stage (or none) is already the decider. Clamping up to 2 instead
  // generated a strike that would have removed the only stage in the pool.
  if (n < 2) return [];
  const seq = [];
  let team = 0;
  // first and last turns strike one; every turn in between strikes two
  seq.push(['ban', team]);
  let struck = 1;
  while (n - struck > 1) {
    team = team ? 0 : 1;
    const take = (n - struck > 2) ? 2 : 1;
    for (let i = 0; i < take; i++) seq.push(['ban', team]);
    struck += take;
  }
  return seq;
}

// OWCS map veto: FT3 → each team strikes 3, then alternately picks until 5 maps remain.
// FT2: ban 2 (1 each), pick 2 (1 each), 1 decider. FT3: ban 2, pick 2, ban 2, 1 decider (→5 total).
// Simplified to the standard alternate-ban generic fallback since OWCS is not fully standardized.
const OWCS_VETO = {
  2: [['ban',0],['ban',1],['pick',0],['pick',1]],                          // → 2 maps + 1 decider
  3: [['ban',0],['ban',1],['pick',0],['pick',1],['ban',0],['ban',1]],      // → 3 maps + 1 decider (but played as FT3 so stop at winner)
  5: [['ban',0],['ban',1],['pick',0],['pick',1],['pick',0],['pick',1]]     // → 5 maps
};
// Rainbow Six: the 9-map pro pool. Bo1 bans down to one map; Bo3 / Bo5 pick, then ban the rest down to a decider.
const R6_9 = {
  1: [['ban', 0], ['ban', 1], ['ban', 0], ['ban', 1], ['ban', 0], ['ban', 1], ['ban', 0], ['ban', 1]],                // → 1 decider
  3: [['ban', 0], ['ban', 1], ['pick', 0], ['pick', 1], ['ban', 0], ['ban', 1], ['ban', 0], ['ban', 1]],              // → 3 maps
  5: [['ban', 0], ['ban', 1], ['pick', 0], ['pick', 1], ['pick', 0], ['pick', 1], ['ban', 0], ['ban', 1]]             // → 5 maps
};
const VETO_FORMATS = { csgo: STD7, valorant: STD7, rainbow6: R6_9, overwatch: OWCS_VETO };

// Each map carries an image; when none is set we fall back to a generated placeholder
// at /assets/<game>/maps/<id>.svg (see assets/build-map-placeholders.js).
function mapPool(game) {
  return (MAP_POOLS[game] || []).map(m => ({
    ...m,
    image: m.image || `/assets/${game}/maps/${m.id}.svg`
  }));
}
function hasVeto(game) { return (MAP_POOLS[game] || []).length > 0; }
function vetoGames() { return Object.keys(MAP_POOLS); }

// Merge each game's built-in map pool with its active Game Config's maps (state.gameConfigs,
// keyed by gameId), by id — new ids append after the built-ins, matching ids override that one
// entry. A game with a config but no built-in pool at all (e.g. dota2) is still included, so
// importing a config can enable veto for a game that previously had none.
function mergedMapPools(gameConfigs) {
  const cfgs = gameConfigs || {};
  const gameIds = new Set([...Object.keys(MAP_POOLS), ...Object.keys(cfgs)]);
  const out = {};
  gameIds.forEach((game) => {
    const built = mapPool(game);
    const custom = (cfgs[game] && Array.isArray(cfgs[game].maps)) ? cfgs[game].maps : [];
    if (!custom.length) { out[game] = built; return; }
    const byId = {};
    built.forEach((m) => { byId[m.id] = m; });
    custom.forEach((m) => { if (m && m.id) byId[m.id] = byId[m.id] ? { ...byId[m.id], ...m } : { ...m, custom: true }; });
    out[game] = Object.values(byId);
  });
  return out;
}

// Resolve the manual ban/pick steps for a game + best-of, sized to the pool.
// Falls back to a generic "alternate bans down to N maps" order for any game/size.
// Any Best of 1-25 works: one with no authored order (Bo2, Bo7, Bo10) takes the fallback, and a
// series longer than the pool bans nothing (every map is played; the board leaves the extra games
// as open slots, see rebuildVetoBoard in server.js).
function buildSequence(game, bestOf, poolSize) {
  const bo = series.clampBestOf(bestOf, 1);
  // Smash strikes down to one stage for game 1 regardless of how many starters the pool holds.
  if (game === 'smash') return smashStrikeOrder(poolSize).map(s => ({ action: s[0], teamIdx: s[1] }));
  const fmt = VETO_FORMATS[game] && VETO_FORMATS[game][bo];
  if (fmt) {
    const steps = fmt.map(s => ({ action: s[0], teamIdx: s[1] }));
    // STD7 is authored for a 7-map pool, R6_9 for 9 (their steps + 1 decider). A bigger pool — CS2 vetoing from
    // "All maps" — would leave every extra map standing as a decider, so open with alternating
    // bans until 7 remain, flipping the authored order when needed so turns stay alternating.
    // Every authored format (OWCS's too: the Overwatch pool is ~45 maps, and its 6-step order left
    // ~39 of them as deciders) is written for a pool of its steps + 1.
    const extra = Math.max(0, (Number(poolSize) || 0) - (fmt.length + 1));
    if (!extra) return steps;
    const lead = Array.from({ length: extra }, (_, i) => ({ action: 'ban', teamIdx: i % 2 }));
    return lead.concat(steps.map(s => ({ action: s.action, teamIdx: extra % 2 ? 1 - s.teamIdx : s.teamIdx })));
  }
  // Generic fallback for games without an authored format: alternate bans until
  // `bo` maps remain (the remainder become deciders).
  const bans = Math.max(0, (Number(poolSize) || 0) - bo);
  const seq = [];
  for (let i = 0; i < bans; i++) seq.push({ action: 'ban', teamIdx: i % 2 });
  return seq;
}

// teamIdx (0|1) → concrete side ('a'|'b') given which side starts.
function resolveSide(teamIdx, teamStart) {
  const other = teamStart === 'a' ? 'b' : 'a';
  return teamIdx === 0 ? (teamStart || 'a') : other;
}

module.exports = { MAP_POOLS, MODE_OPTIONS, VETO_FORMATS, VETO_META, getMeta, mapPool, smashStrikeOrder, mergedMapPools, hasVeto, vetoGames, buildSequence, resolveSide };
