# Changelog

## 0.10.0

Updating keeps your install, shortcuts, shows, teams, brand kits and settings.

### New
- **Match format, for every game.** Match ▸ Format picks how the match is scored:
  - **Best of / First to, any length.** 3, 5 and 7 stay as quick picks, and Custom takes any other length. An even length can end level as a draw.
  - **Points:** a points table per finishing place, added up over the races or matches. It works on any game, not just Fortnite and Mario Kart.
  - **Stocks:** each team splits a pool of stocks over its players. This covers Tekken 3v3 custom stock (first to 10), King of the Hill and Smash crew battles. The stock count drives the normal scoreboard, so every overlay shows it.
- **Mario Kart:** a slim race strip that stays clear of the game's HUD. Race lobbies and team wars run on the lobby board, and pasting the organizer's track list sets the race count. The Mario Kart World table is the real 24-place Grand Prix table.
- **Tekken 3v3 custom stock:** a Stock battle card on the Match page and a slim stock bar overlay (`/stock-battle.html`). The Tekken scoreboards are unchanged.
- **Rocket League player cams:**
  - Cameras match players whatever the spelling ("alpha 3", "Alpha3", "Soku(?)").
  - The Player cams page lists the live players during the match.
  - A camera can be previewed before the match.
  - The page warns when two players share a camera, or when a link would show the wrong picture.
  - The Worlds HUD now shows the spectated player's camera.
- **Brand kits:** a kit holds its own font. An event remembers its kit. A show template carries the whole look, and the brand colour reaches many more overlays.
- **Rainbow Six:** a frame overlay, real map art and the pro map pool. A new Lobby with cams scene works for any game.
- **Teams:** one saved team can hold a roster per game.
- **Control API:** set the match format and record stock results from your own app.

### Better
- **One loaded event at a time,** from any platform: start.gg, Challonge, FACEIT, NXGEN or Challengermode. Nothing from the last event or match carries into the next.
- **Brackets:** real brackets for any team count, with byes and no empty games. Clearing the bracket stays cleared.
- **Credits** roll the teams actually in the event.
- **FACEIT:** championship, hub and organizer links load in every common form.
- **Pick / Ban:** the shot clock runs on the Overwatch and Marvel Rivals ban board.
- **Post-game scoreboard:** a Hide button, and a Stream Deck key for it.
- **Long names** shrink to fit instead of being cut off.

### Fixed
- The X closes Broadcast Studio again.
- Pasting a start.gg link and pressing Enter runs one import, not two.
- Every Overwatch hero portrait shows, including D.Va, Lúcio and Torbjörn.
- Map Pool dropdowns stay open while you scroll them.
- The Interview tab is back under Talent.
- An update that didn't stick: the app finds and removes an old NE Broadcast Suite copy.

## 0.9.5 (2026-10-29)

- SNK fighting game overlays (King of Fighters XV, Fatal Fury, Samurai Shodown, Garou) and start.gg game art.

## 0.9.0 (2026-10-17)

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
