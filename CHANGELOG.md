# Changelog

## 0.9.0 (unreleased)

**NE Broadcast Suite is now Broadcast Studio.** Updating keeps your install, shortcuts and settings.

**Before you update:** this version needs **Windows 10 or 11** (Windows 7 and 8 are no longer supported). Your shows, teams, brand kits and settings carry over.

### New
- **Modern layout** with a Setup guide that walks a new show from game and brand kit to OBS, Twitch and Go live.
- **One-click OBS setup:** *Add scoreboard + graphics* or *Build show scenes* from the Overlays page; *Add to OBS* on every built-in overlay. Streamlabs Desktop and vMix are supported too.
- **OBS Studio Mode:** scene buttons stage Preview, and a Take button puts it on air.
- **Rocket League:** *Turn on Stats API* sets the game up for you. The post-game scoreboard now clears reliably between games and series.
- **New live data:**
  - League of Legends: draft, in-game HUD, objective timers, kill feed and gold graph
  - Dota 2 (game state integration)
  - Valorant, Overwatch 2, Marvel Rivals and Rainbow Six Siege, through the new NE Overwolf relay
  - Apex LiveAPI
- **More games:** FGC scoreboards (Tekken 8, SF6, Guilty Gear Strive, 2XKO, Marvel Tokon), Smash placements, Mobile Legends and Honor of Kings drafts.
- **Stream Deck 1.1:** Studio Mode, Twitch Prediction and Chat Mode keys.
- **Problem bars:** the app tells you when OBS, a game feed, Twitch or start.gg stops working, and offers the fix.

### Better and safer
- **Hide all** takes everything off air, wherever you press it. The on-air list now includes every graphic, including Pick / Ban and Series Stats.
- **Brand kits:** switching a kit or package while live asks first, and can be undone for 30 seconds.
- **Twitch:** chat, alerts and stream stats come back on their own after a sign-in refresh. Locked predictions can still be resolved.
- **Typing:** typing a team name no longer puts a half-typed team on air, and the break countdown no longer restarts when you update its text.
- **Ticker and Team Spotlight:** both obey their on/off switch on air.
- **start.gg:** loading an event without a token takes you to the token field and loads the event once it is saved.
- **Desk:** typing a new name into a desk seat offers to add them as crew.
- **Performance:** the app's server now runs in its own process, so a heavy moment in the panel can't stall your overlays. Built on a current Electron (44).

### Fixed
- **Graphics:** a graphic could not be taken off air, and the previous series could leak into the next one.
- **Sponsor counts:** brand kits with packages no longer show "0 sponsors".
- **Messages and links:** many messages pointed to screens that no longer exist.

**First launch after updating:** sign in with your Discord account as before.

## 0.8.1 (2026-10-05)

Map Pool scene redesign, hero bans cleared on series reset, Clear all maps.
