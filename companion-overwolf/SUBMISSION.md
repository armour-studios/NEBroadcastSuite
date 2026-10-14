# Overwolf Dev Console Submission — copy-paste pack (v0.3.0)

Package: `node scripts/pack-overwolf.js` → `companion-overwolf/dist/NE-Broadcast-Suite-Relay-<version>.opk`
Icons: `node_modules/electron/dist/electron scripts/make-overwolf-icons.js` (from assets/app-icon.png)

## App name
NE Broadcast Suite Relay

## Tagline / short description (under ~120 chars)
Sends live match data from Overwatch 2, Marvel Rivals, Valorant and Rainbow Six to NE Broadcast Suite.

## Full description
NE Broadcast Suite Relay is a small companion for broadcast producers running NE Broadcast Suite
(a desktop esports production application). While a supported game is running on the observer or
player PC, the relay reads the live game data that Overwolf's Game Events Provider exposes and
forwards it to the producer's NE Broadcast Suite: on the same PC, or on the producer's PC over the
local network after pairing with a code shown in the suite.

The suite uses this data to drive tournament broadcast overlays: rosters and agent/hero/operator
picks, live scoreboards (kills, deaths, assists, credits, ultimate charge where the game shares it),
round and map scores, the kill feed, spike/defuser events, and scene automation cues on round and
match boundaries.

The relay has one small desktop window (where to send the data, a connection test and live status).
It never draws over the game, collects nothing beyond the Overwolf game events of the current
session, sends data only to the address the producer enters (this PC or their local network), and
stores only that address, the pairing code and a name for the PC.

## Category
Utilities / Broadcasting (or closest available: Esports Tools)

## Games
- Overwatch 2 (class id 10844)
- Marvel Rivals (class id 24890)
- Valorant (class id 21640)
- Rainbow Six Siege (class id 10826)

## Game events used, per game (all from Overwolf's documentation)
- Overwatch 2: gep_internal, game_info, match_info, kill, death, assist, roster
- Marvel Rivals: gep_internal, match_info, game_info
- Valorant: gep_internal, me, game_info, match_info, kill, death
- Rainbow Six Siege: gep_internal, game_info, match_info, match, roster, defuser

## Permissions used and why
- GameInfo: reading the games' Game Events Provider data, the entire purpose of the app.
- Extensions: opening the settings window when the app is launched from the Overwolf dock.
- No hotkeys, no in-game overlay, no ads, no external services.

## Monetization
None. Free companion for NE Broadcast Suite users.

## Support contact
armourstudiosllc@gmail.com

## Distribution
Overwolf app store. Producers and observer-PC operators install it from the store listing.

## Notes for reviewer
A data relay for tournament broadcast production. It starts minimised with the supported games
(background page), subscribes to the documented GEP features above and POSTs JSON either to
http://127.0.0.1:3000 (NE Broadcast Suite on the same PC) or to the address and port the producer
enters, with a pairing code the suite generates. The only window is a desktop settings/status
window opened from the dock. It has no interaction with gameplay.
