# NE Broadcast Suite

**Professional esports broadcast overlay suite for Windows**, built by [Armour Studios](https://github.com/armour-studios) and brought to you by [Nameless Esports](https://www.namelessesports.com).

[![License: CC BY-NC-ND 4.0](https://img.shields.io/badge/License-CC%20BY--NC--ND%204.0-lightgrey.svg)](https://creativecommons.org/licenses/by-nc-nd/4.0/)
[![Latest Release](https://img.shields.io/github/v/release/armour-studios/NEBroadcastSuite)](https://github.com/armour-studios/NEBroadcastSuite/releases/latest)

A desktop control room for live esports production. Run the app, put its overlays into OBS (one click), and you get a complete broadcast package from one producer cockpit:
- live game HUDs
- brackets and standings
- replays
- sponsor branding
- talent cameras
- an AI director

---

## Download

**[Latest Release →](https://github.com/armour-studios/NEBroadcastSuite/releases/latest)**

**Requirements:**
- Windows 10 or 11 (64-bit)
- OBS Studio 28 or later (obs-websocket 5 is built in), Streamlabs Desktop, or vMix
- A Discord account, approved for NE Broadcast Suite access (see below)

**Install:** run `NE-Broadcast-Suite-Setup-<version>.exe`. It installs for your Windows account (no admin prompt) and opens the app. Updates download and install from inside the app.

> Windows SmartScreen may say the installer is from an unknown publisher. Choose **More info**, then **Run anyway**.

### Sign in

The app asks you to **sign in with Discord** on first launch. Access is managed by Nameless Esports:
- After your first sign-in, your account is reviewed.
- Once it is approved, you sign the licence agreement on namelessesports.com.
- After that, the app opens.

If you also have an email login for namelessesports.com, you can use it under **Settings > Profile**.

---

## First show in five minutes

1. **Sign in** with Discord.
2. Open the **Setup guide** (left rail) and pick your game and brand kit.
3. **Connect OBS:** in OBS, open *Tools > WebSocket Server Settings*, tick *Enable*, and copy the password into the app. Streamlabs Desktop and vMix are under the same *Streaming software* settings.
4. **Put the overlays in OBS:** on the **Overlays** page, press **Add scoreboard + graphics**. Or press **Build show scenes** for a full set of scenes (starting soon, in game, break, casters, replay) with everything wired up.
5. **Connect your game** (below), load your event, and go live.

Every built-in overlay is on the **Overlays** page with **Add to OBS**, **Copy OBS link** and **Preview**. If you add sources by hand, use 1920 × 1080 Browser Sources. The two that most shows need:

| Source | URL |
|--------|-----|
| Scoreboard / game HUD (follows the active game) | `http://localhost:3000/live.html` |
| Graphics layer (break screen, line-ups, bracket, standings, winner, credits...) | `http://localhost:3000/gfx.html` |

---

## Supported games

| Game | Live data | Notes |
|------|-----------|-------|
| Rocket League | Official Stats API (port 49123) | **One click:** Settings > Games > Rocket League > *Turn on Stats API*, then restart the game |
| CS2 | Game State Integration | **One click:** *Set up CS2* in the CS2 settings writes the config and launches CS2 with the observer port |
| Dota 2 | Game State Integration | One-click setup in the Dota 2 settings |
| League of Legends | Riot Live Client Data API (port 2999, local) | Draft, in-game HUD, timers; runs while spectating or in game |
| Valorant, Overwatch 2, Marvel Rivals, Rainbow Six Siege | NE Overwolf relay (companion app on the game PC) | The relay pairs over your local network |
| Apex Legends | LiveAPI | Observer HUD |
| Minecraft Bedwars | Server plugin | |
| Fortnite and other battle royales | Manual scoring | Leaderboard, standings rail, match results |
| Smash, Tekken 8, Street Fighter 6, Guilty Gear Strive, 2XKO, Brawlhalla, Marvel Tokon | Producer-driven | FGC scoreboards, placements, fighter art |
| Call of Duty, The Finals, EA Sports FC, Mobile Legends, Honor of Kings | Producer-driven | Scoreboards, drafts, team branding |

---

## Features

- **Producer cockpit:** teams, scores, series, timers, scene cuts (OBS Studio Mode Preview and Take), and a live dock, in a Modern or Classic layout.
- **Overlays:** game HUDs, scoreboards, tickers, lower thirds, break screens, brackets, standings, schedules, map veto, player and team spotlights, stream credits. A custom overlay builder is included.
- **Streaming software:** OBS Studio, Streamlabs Desktop and vMix. One-click overlay setup and full show scenes. The app never changes your OBS profile or scene collection.
- **Events:** start.gg (brackets, stream queue, auto-follow), Challonge, FACEIT, NXGEN, Challengermode, Google Sheets, and Nameless leagues.
- **Replays:** replay-buffer capture, clip editor, playlists, montages, replay transitions.
- **AI director:** finds key moments, cuts scenes and clips automatically, with an instant pause.
- **Brand and sponsor kits:** per-game themes, team colours, and sponsor tiers. Placements cover every overlay. Switching kits mid-show can be undone for 30 seconds.
- **Talent:** desk lineup, VDO.Ninja rooms for remote casters and player cams, live monitor.
- **Twitch:** stream title, ads (only ever when you press the button), chat, predictions, polls, alerts.
- **Stream Deck:** the official plugin is downloadable from Apps > Stream Deck.
- **Problem bars:** the app tells you when OBS, a game feed, Twitch or start.gg stops working, and offers the fix.

---

## Ports and firewall

| Port | Used for | Reachable from |
|------|----------|----------------|
| 3000 | Overlays (OBS browser sources) and the app's API | This PC only |
| 3001 | The control panel's live connection | This PC only |
| 49123 | Rocket League Stats API (the app connects to the game) | This PC |
| 2999 | League of Legends Live Client Data (the app connects to the game) | This PC |
| 3005 / 3006 | LAN seat agent and Overwolf relay pairing | Your local network, **only when you turn them on**. Windows asks once to allow them. |

---

## Troubleshooting

- **Overlays are blank in OBS:** check the app is running and the source URL starts with `http://localhost:3000`. Right-click the source, then *Refresh cache of current page*.
- **"Port 3000 is in use":** another program (often a second copy of the app) is using it. Close it and restart the app.
- **Replays don't save:** turn on *Replay Buffer* in OBS (*Settings > Output > Replay Buffer*). The app never changes OBS settings for you.
- **Rocket League shows no data:** use *Turn on Stats API* (above), then restart Rocket League. Data flows only while a match is live.
- **Logs for a bug report:** `%APPDATA%\ne-broadcast-suite\logs` (and `crash.log` there if the app closed unexpectedly). Or use **Report a bug** inside the app, which attaches them.

---

## Trademarks

Game titles, logos and artwork are trademarks and copyrights of their respective owners: Riot Games, Valve, Psyonix / Epic Games, Ubisoft, Electronic Arts, Blizzard, NetEase / Marvel, Nintendo, Bandai Namco, Capcom, Arc System Works, Moonton, Tencent, and others. NE Broadcast Suite is not endorsed by or affiliated with any of them.

NE Broadcast Suite isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

---

## Development (Armour Studios)

The source lives in the private repository `armour-studios/NEBroadcastSuiteDevelop`. This public repository holds releases only.

```bash
npm install
cp .env.example .env.local   # local Twitch / Discord app credentials for the auth flows
npm run dev
```

**Requirements:** Node.js 18 or later, Windows 10 or 11.

End-user builds ship **no secrets**. Sign-in runs through the Nameless backend, so the installer carries only public client IDs (`scripts/gen-prod-env.js`). Tests: `node test/<name>.test.js`; end-to-end: `node_modules/electron/dist/electron.exe scripts/e2e-server.js`.

```bash
npm run build          # installer to dist/
npm run release        # build and publish to GitHub Releases (needs GH_TOKEN in .env.local)
```

---

## License

© 2026 Armour Studios. Licensed under [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/).
