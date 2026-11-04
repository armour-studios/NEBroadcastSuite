# Branding audit: one branded event, start to finish (2026-11-02)

Prompt: "not a clean way to make complete branded themed events; a lot of the features for logos is confusing to select what does what."

Three read-only passes (the branding workflow, every logo input, every overlay's use of the brand), spot-checked in the real panel and real renders. Paths are repo-relative; panel line numbers are for `control-panel/app/*.js` parts.

## Bottom line

1. **Loading an event and branding the show are two separate systems that never meet.** Loading an event sets the name and the game, nothing else. The look comes from a brand kit the producer picks by hand, and the event's own logo was shown nowhere on air.
2. **One brand kit, five names, four pickers.** "Brand" (nav), "Profiles" (editor heading), "Brand Kit", "Client", "Active Brand (sponsor logos)". The kit is picked on the Setup guide, the Brand page bar, the Dashboard desk card, and the Overlays page.
3. **"Where does this logo show?" has no honest answer in the app.** Placement descriptions are wrong in places, several slots have two inputs that overwrite each other, and the brand logo silently fills in for team / sponsor / replay logos.
4. **About half the overlays don't follow the kit** (colour, font, logo or sponsors). Two shared bugs caused much of it; both are fixed below.

## Fixed in this pass (commit after 2d917ae)

| # | What was wrong | Fix |
|---|---|---|
| 1 | Editing a kit wiped its packages' "Capture setup" snapshot, Desk Show topics and "Presented by" label (`11-brand-games.js` `loadBrandIntoForm` rebuilt packages from a fixed field list; `sanitizePackage` reset the rest). Verified in the real panel: capture, edit, save kept the capture. | packages carry every field through |
| 2 | Saving a kit nulled its font every time (editor has no font field; `brand.js` stored `k.font || null`) | a save without a font keeps the kit's |
| 3 | 13 scenes listed the bundled Rajdhani before the brand font, so the brand / Settings font never rendered (CDL frame, draft, map screen, scorebar, countdown, Dota HUD, Valorant frame, R6 frame, lobby cams, listen-in, replay, transitions) | `var(--main-font), 'Rajdhani'` (29 rules) |
| 4 | A scene style preset that set only one field removed the others: a font-only preset wiped the kit colours on that scene, a colour-only preset wiped the font (`scene-base.js applySceneConfig`) | presets only set what they have |
| 5 | The event logo pulled from start.gg / a website event (`activeEvent.logo`) reached no overlay; Pulse and the grid wall read an `eventLogo` nothing wrote | `eventLogo` on the live payload (link only) |
| 6 | Bracket and race-result boards showed no event name when their own title was blank | fall back to `eventName` |
| 7 | Event-day checklist "Branding" link opened the media library (the Assets "profiles" tab no longer exists) | opens Settings > Brand kits |

Checks: 139 unit, 124 e2e, 112-overlay sweep clean, even capitals on every touched overlay.

## Fixed on 2026-11-03 (second pass)

| # | What | Commits |
|---|---|---|
| 8 | One name for the kit ("Brand kits") in the nav, editor heading, kit list, Dashboard picker; sponsor spot descriptions say where each spot really shows | 2c7288a |
| 9 | Dashboard desk sponsors: the "what airs" preview shows the merged set the boards air; the "override" is "Extra logos for this show" (added on top, not replacing) | ab809f2 |
| 10 | CDL frame takes the brand colour (was a fixed teal); Settings RL sponsor slots say the kit's tags win | 180b83c |
| 11 | Setup guide: the look step needs a kit choice, not just a game | 90fabb3 |
| 12 | An event remembers its brand kit (`state.eventKits`, platform:slug): loading it again brings the kit back; e2e covered | 0902c32 |
| 13 | Brand kit guide: a scene-by-spot table (`SPONSOR_SCENE_SPOTS`) of where sponsors actually show | 53ca326 |
| 14 | One owner for the scorecard background (kit wins via applyBrandSlots); "Brand" colour mode is "Brand kit on both sides" | 080efff |
| 15 | A teamless crest shows the game mark, not the organizer's logo; feed / sheet events set the on-air name; kit saves drop the removed OBS fields | 6b87a39 |
| 16 | A show template carries its brand kit and colour mode; the schedule board inherits the event name | 4371734 |
| 17 | The brand font renders on 32 more scenes that hardcoded Rajdhani (desks, line-up, matchup, series, winner, standings, schedule, bracket, BR boards, Smash / Tokon / Brawlhalla, Valorant, OW HUD, rail, banner, break screens, talent bar) | 26d3761 |
| 18 | Brand kit Font field; the kit's font wins while the kit is live (blank = the app font) | 69ad0f3 |
| 19 | Profile import puts its kit live properly; cloud sync keeps one profile per producer | d7fb0f2 |
| 20 | Overwatch / Marvel Rivals / LoL / series card / Apex observer / winner carry the brand colour; Apex observer takes the font | 0f7b3b3, 55bc27e, 7164cce, 87f34ec |
| 21 | Desk Show "Presented by" = the kit's Title sponsor (matrix updated) | dc91568, 864ada9 |
| 22 | A show template is the whole look (series wording, titles, styles, matchup look, scene presets) | f2c8bbf |
| 23 | Mario Kart team wars (result.placements) | a1dd9b8 |
| 24 | scripts/sweep-overlays.js in the repo; patrol runs unit, e2e, overlays, caps | 9bf0d10 |

Still open from the list below: A (the "Use kit X?" offer is now automatic, done), B (one Event template: partly, templates carry the kit), C (kit owns the look: font done; layouts / accent / colour mode still set in several places), D (overlays reading the declared table: the table is shown, overlays still have their own rules), G (winner, Smash/Tokon, FGC/SNK, LoL, Marvel Rivals, Overwatch, cs2-pro, apex-observer, series, rl-player still ignore the brand colour).

## What a producer sees today (the path)

Setup guide (4 steps: look, event, teams, OBS) > Event page (load a tournament: sets name + game only) > Brand page (pick a kit; editor for colours, logo, per-game overlay design, packages of sponsors with tiers and placements, banner, replay skin, scoreboard background) > Overlays page (HUD style and colour mode, again) > Graphics (each board's title typed separately) > Settings (font, theme, global accent, profile export) > "Save as template".

## Needs building (ranked)

### A. Event <-> brand kit binding (big)
Nothing links an event to a kit. `adoptEventName` sets `eventName` only; no loader touches `activeBrandKitId`, colours or font. Build: remember `event slug -> kit + package`; on load, offer "Use kit X for this event?"; the Setup guide "look" step requires an explicit kit choice (today it counts as done the moment a game is picked, `ui-style.js:1644`).

### B. One "Event template" (big)
Three save features each capture a different slice and overwrite each other: Template/preset (`capturePreset`: game, theme, name, best-of, banner, ticker, casters; no kit), Package "Capture setup" (`capturePackageSnapshot`: name, ticker, lineup, titles, scene presets, OBS scenes; no theme/font), Producer profile (libraries + settings). Build: one template = kit + package + snapshot + theme + font; `save_preset` stores the kit id.

### C. The kit owns the look (medium)
`set_theme` is sent from Settings, Dashboard, games hub and the Overlays page (twice); the kit's own per-game designs apply only with "link styles" on; the Settings accent applies only with no kit; colour mode has five toggles. Build: a "Look" section on the kit (layout per game, font picker, accent); Settings / Overlays / Dashboard show "controlled by kit X" while one is live.

### D. A truthful "where sponsors show" matrix (medium)
Each overlay has its own fallback rule (standings uses desk sponsors; matchup uses rail first; intro / countdown-bar show every sponsor when none is tagged; FGC rail ignores tags). The placement descriptions (`11-brand-games.js:212-221`) say the Title spot reaches "desk show, schedule, standings, matchup": none of those read it. "Caster desk" sponsors never appear on the caster desks (the desk columns were removed, `duorow.html:96`). Build: one declared table overlay -> placement, rendered on the Brand page, and overlays read that table.

### E. Logo slots with two inputs (small each)
- Overtime / Goal replay / After the replay / Post-game scorecard pickers (Settings > RL) vs the kit's tagged sponsors (`applyBrandSlots` overwrites them on every kit activation; the labels differ: "Goal replay" vs "Replay", "Post-game scorecard" vs "Scoreboard").
- "Scorecard background" (Settings) silently beats the kit's "Scoreboard Background".
- "Presented by" text (Settings) vs the kit's label vs the lower-third text box.
- Dashboard "Footer logos" override: doesn't override (overlays merge it with the kit's), the "what airs" preview shows only the override, and the desk scenes it names ignore it.
- Two banner editors (kit "Sponsor Banner", "Default banner") share one Visibility switch.
Fix: fold the Settings inputs into the kit (one owner per slot) or label them "used when no kit is active".

### F. The brand logo stands in for things it isn't (small)
It fills a missing team logo (`rl-hud.html:1891`), a missing replay sponsor (`:2325`), the replay-transition logo and the watchlist logo, while scene-base uses the game logo for a missing team logo. Pick one rule (game logo for teams; nothing for sponsors).

### G. Overlays that ignore the kit (per overlay, small to medium each)
Worst on-air offenders: winner (brand colour replaced by the winner's, font fixed, no logo/sponsors), smash / smash-team / tokon and the FGC + SNK templates (team or per-game palettes only, fixed fonts), cod-frame (`--accent` hardcoded `#36c9d1`), lol-hud (never sets `--accent`), marvel-rivals / overwatch (no brand colour or logo), cs2-pro, apex-observer (colour from the blue team), series (nothing branded), rl-player. Desk scenes read `fontFamily` but not the kit font. About 45 overlays never apply the brand or Settings font; about 35 wire no sponsors (rule: every overlay wires all sponsor placements).

### H. Naming (small)
One kit, five names; "Brand" colour mode paints both team sides in the kit's two colours (rename "Both sides in brand colours"); the kit editor's heading still says "Profiles".

### I. Dead or orphaned (small)
`#input-replay-skin` and `#tm-logo-file` handlers with no element; `ticker.sponsor` and `background.imageUrl` accepted by the server but never sent; the Replay Studio transition logo never persisted; kit OBS collection/profile fields still sent for a removed feature; no caster/crew photo input anywhere (no overlay reads one); kit has no icon / wordmark / secondary logo variant.

## Suggested order
1. E + F + H (an evening): one owner per slot, honest labels, one name.
2. D (a few days): the placement table, then make overlays read it.
3. G worst offenders (a few days): winner, cod-frame, lol-hud, marvel-rivals, overwatch, desks.
4. A + C (a week): event <-> kit binding and the kit owning the look.
5. B (a week): one Event template.
