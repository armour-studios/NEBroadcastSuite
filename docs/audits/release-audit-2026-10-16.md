# Release audit: NE Broadcast Suite, next update (2026-10-16)

## Scope and verdict

- **What was audited:** branch `refactor/architecture` at `208c996`, which is 48 commits ahead of `master` (the v0.8.1 that shipped). 470 files changed (+101k / -29k).
- **How:** hands-on test runs, a real upgrade test, and four independent read-only reviews:
  - security and privacy
  - packaging and distribution
  - legal and third-party content
  - outside-in product readiness

  I re-checked the most serious claims from those reviews in the code myself. Each is marked confirmed.
- **Verdict: NOT READY TO RELEASE.** The code itself is in good shape. Every automated suite passes, a real 0.8.1 save upgrades with no data lost, and every overlay loads. The blockers are release mechanics, legal and onboarding:
  - the version number
  - the login requirement versus the README
  - commercial fonts and publisher art in the installer
  - no EULA or privacy policy
  - an installer-mode change that can duplicate installs
  - an untested first Electron 44 packaged build

## What was run (all green)

| Check | Result |
|---|---|
| Unit tests (`test/*.test.js`) | 66 of 66 files pass |
| `scripts/e2e-server.js` (in-process / server-process) | 72 of 72 / 80 of 80 |
| `scripts/e2e-workflows.js` | 24 of 24 |
| `scripts/sim-rl.js` (Rocket League gameplay simulator) | 11 of 11 scenarios (board shows and clears, replays, abandons, reconnects, series reset) |
| Overlay sweep (every `overlay/*.html` against a live server) | 100 pages, 0 errors |
| Click-everything sweep (Modern UI, every control, sanitised real data, offline) | 2,588 clicks, 0 script errors, 0 crashes. The 51 failed results are expected offline (no Twitch/start.gg tokens, no vMix, the over-the-game window and the GPU toggle are harness limits). The 21 "dead" controls are form selects read by another button. |
| **Upgrade test** | 0.8.1 (the `master` worktree) booted on sanitised real data and wrote its own save. This branch then booted on that save. Teams 22 to 22, brand kits 9 to 9, packages 9 to 9, crew 28 to 28, facecams 14 to 14, leagues 1 to 1, scene roles 4 to 4, event and teams identical, no `loadfail` files, 0 settings keys lost (119 to 141 keys; only new defaults added). Ticker `visible` false to true is the intended migration: 0.8.1 ignored that switch. |
| `npm audit --omit=dev` | 0 critical, 0 high, 5 moderate (one `uuid` advisory via googleapis/node-cron, not reachable) |
| Secrets in git / in the installer | none tracked; `.env.local` not packaged; `.env.production` = public IDs plus a Google desktop-client secret (non-confidential by Google's definition) |
| File completeness | the require graph from `main.js`, `server.js`, `backend/**` and every script/link/img in 101 HTML files all resolve inside `build.files`; no native modules (no ABI rebuild needed); nothing writes into the install folder |
| Ads | confirmed never auto-run: the only Twitch ad call refuses flow-originated requests, and the API has no ad route |

## BLOCKERS: must be fixed before publishing

| # | Blocker | Evidence | Fix |
|---|---|---|---|
| R1 | **Version not bumped.** `package.json` and the lockfile say 0.8.1, and GitHub's latest release is v0.8.1. electron-updater ignores a same-version feed; `npm run release` would publish over the existing 0.8.1. **No user would get this update.** | `package.json:3`; `dist/latest.yml` | `npm version 0.9.0 --no-git-tag-version`. A minor bump suits the Electron 18 to 44 change. |
| R2 | **The app cannot be used without a Discord sign-in plus a Nameless-approved account, but the README says "No account required to start."** The auth gate offers only Discord. The approval and licence e-sign step lives on namelessesports.com, and the email sign-in is only in Settings. | `control-panel/app/03-panels.js:495` `REQUIRE_DISCORD_LOGIN = true` (confirmed); `README.md:16` (confirmed); `backend/http/auth.js:386,493-505,591` | **Product decision.** Either ship a local "continue without an account" mode, or state the requirement on the README and download page. Add the email sign-in to the gate either way. |
| R3 | **Commercial fonts ship in the installer.** Shapiro (Tightype), Akko Pro (Monotype) and Skip Std B (Morisawa) are commercial; GGfont_STRIVE belongs to Arc System Works. They came in with the FGCasterOverlay port, whose MIT licence covers only its code. | `overlay/fgc/2xko/fonts/*` (confirmed), `overlay/fgc/{default,default-img,tekken8-blue,tekken8-red}/fonts/AKKOPRO-CONDENSED.otf` (confirmed), `overlay/fgc/ggstrive/fonts/*` (confirmed) | Replace with OFL fonts (for example Barlow Condensed, Oswald, Rajdhani) and delete the originals. |
| R4 | **No EULA, no privacy policy, no first-run data notice.** `LICENSE` is CC BY-NC-ND 4.0, which Creative Commons says not to use for software, and it conflicts with commercial use and paid plans. The installer shows no licence page. The app sends a device id, the PC hostname and the OS on cloud calls, plus latency telemetry when signed in, update checks, and bug-report logs. Twitch, Discord and Google all require a published privacy policy. | `LICENSE`; `package.json` nsis (no licence entry); `backend/cloud/cloud-client.js:35,148-152`; `server.js:7018` | A proper EULA (lawyer), with `nsis.license` set or shown at first run. Publish a privacy policy on namelessesports.com and link it from Settings, About and the sign-in screens. Add a one-time first-run notice. |
| R5 | **Installer mode changed from assisted to oneClick.** 0.8.1 users who chose "install for all users" (Program Files, HKLM) would get a second per-user copy on update, with duplicate shortcuts and Add/Remove entries. | master `nsis`: `oneClick:false, allowToChangeInstallationDirectory:true` (confirmed); this branch: `oneClick:true` (confirmed) | Restore master's `nsis` block (keep the new `artifactName` and icon keys), or test a per-machine 0.8.1 install followed by an update before shipping. |
| R6 | **The first Electron 44 packaged build has never been built or installed.** Electron 44 runs on the old electron-builder 24.13.3, and the server now forks from inside `app.asar` (`backend/server-host.js:106`). Everything above ran from source. | `node_modules/electron` 44.7.0; electron-builder 24.13.3 | **Needs your OK to build.** Run `npm run build`, install it over a real 0.8.1 install, then check:<br>- the server process starts (no "running the server in the main process" in `logs/crash.log`)<br>- sign-in<br>- saved secrets still decrypt<br>- OCR (`server.js:9518` passes a path inside the asar)<br>- the Stream Deck plugin download<br>- auto-update from 0.8.1 to the new version, using a test release |

## HIGH: fix before release or accept explicitly

| # | Issue | Evidence | Fix |
|---|---|---|---|
| H1 | **Publishers' art bundled in the installer.** Smash (Nintendo, scraped from ssbwiki), Marvel Rivals, Overwatch, Dota, League, Valorant (from unofficial valorant-api.com), MLBB (scraped from mlbbhub.com), Apex, Brawlhalla, RL, R6, CS2 radars, game logos. | `assets/smash` (189 files), `assets/heroes/*`, `assets/lol`, `assets/maps` (44 MB), `assets/games/*` | Lawyer call. Lowest-risk path: no art for Nintendo, Marvel/NetEase or Moonton; fetch on first use or have users supply it. Riot from Data Dragon at runtime. Add attribution and a "not affiliated" notice for the rest. |
| H2 | **Every permission is granted to every frame in the panel.** That includes third-party iframes (facecam URLs the user types, VDO.Ninja): camera, mic, screen capture, clipboard read, notifications, external protocol launch. | `main.js:420-422` `callback(true)` (confirmed); `main.js:426-428` | Allow-list per origin: media and display only for `vdo.ninja` and the app's own pages; deny the rest. |
| H3 | **Twitch login CSRF.** Any website can link the app to the attacker's Twitch account by opening the callback URL with its own token. The apply-token route checks no state, and the code callback lets any `temp-` state through. | `backend/http/auth.js:171-180` (confirmed), `auth.js:215` (confirmed) | Require a live `oauthSessions` state in apply-token (pass it through the callback page), drop the `temp-` bypass, and reject when no connect was started in the last few minutes. |
| H4 | **The app is unsigned** (the 0.8.1 installer is `NotSigned`). New users get SmartScreen "unknown publisher" warnings. Without `publisherName`, updates are checked only by sha512 over HTTPS. | `sign.js` skips without `AZURE_*`; none set | Set up Azure Trusted Signing (`scripts/setup-signing.ps1`) or accept it knowingly. Add `publisherName` only once every build is signed. |
| H5 | **This update drops Windows 7, 8 and 8.1** (Electron 23+ needs Windows 10). Auto-update would move those users onto a build that won't start. | Electron 18 to 44 | Say so in the release notes. If any users run old Windows, publish a notice before the release. |
| H6 | **No release notes and no CHANGELOG.** The in-app update panel shows `releaseNotes`, which would be blank; the v0.8.1 release body is empty too. | `main.js:624`; no CHANGELOG | Write the GitHub release body: Modern UI, Overwolf relay, Streamlabs / vMix, Dota / LoL / FGC, the UX audit fixes, Windows 10+, sign-in requirement. |
| H7 | **README is wrong in places.**<br>- CS2 tells users to paste `cs2-spectator.cfg` (the spectator HUD script) as the GSI file, which gives no data.<br>- The "Main overlay" URL `http://localhost:3000` is Rocket League-only (the game-following source is `/live.html`).<br>- RL `PacketSendRate=30` where the app writes 10, and no mention of the new one-click button.<br>- Lists 6 games.<br>- Missing: ports, firewall prompts, troubleshooting, minimum OBS version, the Modern UI, the Overwolf relay, Streamlabs, vMix. | `README.md`; `server.js:10808`; `server.js:15446` | Rewrite the setup sections around the in-app one-click flows. |
| H8 | **The "7-1 Brazil" easter egg plays on air with no setting.** It swipes a Brazil flag and recolours the RL HUD on any 7-1 goal, which can read as mocking the losing team. | `overlay/rl-hud.html:530-562` (confirmed) | Opt-in setting, off by default, or remove. |
| H9 | **Messages name Settings screens that no longer exist:** "Settings ▸ Integrations", "Settings → Social" (the feature was removed), "Settings ▸ Google Sheets", "Settings ▸ Background". | `server.js:9056`, `backend/integrations/faceit-client.js:19,36`, `liquipedia-client.js:103`, `backend/platforms/sheets.js:12,157`, `competition-sources.js:61`, `backend/http/stats-analytics.js:139`, `08-production.js:1611` | Fix the strings and add the patterns to the stale-location test in `test/ux-p1.test.js`. |
| H10 | **Riot.** The key-based Riot API lookups need a registered product and production key; the champion-select reader uses the League client's own unsupported API; Riot's required non-endorsement line is missing. | `backend/integrations/riot-client.js`, `backend/lol-champselect.js` | Register with Riot or remove the key lookups. Add the disclaimer. Disclose the client-API use. |
| H11 | **Google OAuth asks for sensitive scopes** (`youtube.upload`, `spreadsheets`). Unverified apps show a warning and are capped at 100 users. | Google OAuth config | Complete Google verification (needs the privacy policy) or hide the YouTube / Sheets features in the public build. |

## MEDIUM

| # | Issue | Fix |
|---|---|---|
| M1 | **Origin guard trusts `Origin: null` plus an Electron or OBS user agent.** A sandboxed iframe inside the panel, or an alert widget inside OBS, could drive the show over the API and WS. (`backend/origin-guard.js:57-64`) | Panel auth via a per-launch secret from the preload; always require the WS token. |
| M2 | **No `will-navigate` guard on privileged windows, and no Content-Security-Policy** on the panel or launcher. | Block navigation away from the app's own `file://` pages; add a basic CSP. |
| M3 | **Device id and hostname go to namelessesports.com on unauthenticated background polls** (promos every hour, site-home every 10 minutes), with no Settings opt-out. (`cloud-client.js:148-152`, `server.js:3902,3914`) | No device headers on anonymous calls; a toggle for the feeds; disclose in the privacy policy. |
| M4 | **Some tokens are stored in plaintext:** the cloud session (`cloud-session.json`), YouTube/Twitter tokens (`social-tokens.json`), and the VDO director API key in `state.json`. | Route them through `encryptSecret`, as the other secrets are. |
| M5 | **Developer setup text reaches users:** "add it to .env.local" in sign-in and bug-report errors. (`backend/http/auth.js:449,454`, `bug-report.js:28`) | Plain-language messages in packaged builds. |
| M6 | **"Coming soon" features shown:** start.gg / Challonge OAuth buttons, and a Plugins tab that is all "Coming soon". (`index.html:8312,8383,7510,9589`) | Hide them until they work. |
| M7 | **Emojis in user- and viewer-facing strings,** against the no-emoji rule: about 20 Twitch chat game messages (🎮 ⚡ 🏆 🎉, `server.js:13477-13538`), `📹 LIVE PREVIEW` (`styles.css:1033`), ⚙ ⚠ ⏱ ⚡ in panel labels. | Replace with words or the app's SVG icons. |
| M8 | **Upstream fork identity still shows:** the CS2 console line "[JotaOverlay]…", the demo caster "Jota", the window title "NE \| Broadcast Studio" versus the product name "NE Broadcast Suite". `appId` `es.jotasonder.rl-overlay` must **not** change in this release (it would break upgrades). | Rename the visible strings; leave the `appId`. |
| M9 | **Overwolf relay** setup tells users to "Load unpacked `companion-overwolf/`", a folder that isn't in the install, and the relay needs Overwolf store approval. (`index.html:9040`) | Link the store listing once approved; until then label the feature as needing the relay app. |
| M10 | **The default interface is Classic** (`ui-style.js:40`), so new users never see the Modern first-run Setup guide. | Decide which layout ships as the default. |
| M11 | **Git:** local `master` tracks the public `origin` (a bare `git push` from master would publish source); a stale `pnpm-lock.yaml` pins Electron 18. | `git branch -u develop/master master`; delete `pnpm-lock.yaml`. |
| M12 | **No third-party notices file.** 221 production deps: MIT, ISC, Apache, BSD and others, with no GPL/AGPL. Also FontAwesome CC BY attribution, the OFL text for bundled fonts, and the FGCasterOverlay / cs-hud / EsportsDashBoard credits (that last licence is unconfirmed). There is no About panel. | Generate `THIRD_PARTY_NOTICES.txt`, ship it, and add an About panel with version, copyright, notices and the trademark disclaimer. |
| M13 | **Accessibility:** no `role="dialog"` / `aria-modal` on panel modals; 51 images without `alt`; 274 inputs labelled only by placeholder; the Discord callback page text fails contrast. | Fix the modal roles and focus trapping first. |

## LOW

- Unused third-party brand images ship (`assets/images/Adobe Express - file (1).png` 4.6 MB, elgatosmall, esportian, trophiai, rocket_rush_*, initiative_league_hero). Delete them.
- Unused dependencies: `three`, `graphql`, `graphql-request`. Drop them to shrink the installer, which is estimated at 280-320 MB versus 0.8.1's 246 MB.
- Secrets reach overlays and WS clients in the live broadcast: VDO room passwords, the LAN-seat agent token, the relay pairing code. This only matters in LAN mode. Strip them like the Twitch keys.
- LAN relay (3006) and seat agent (3005) bind `0.0.0.0` when enabled. Bind to the chosen interface.
- `/data` serves `logs/*.jsonl` and `telemetry/*.jsonl` (with CORS `*`); the GSI token is optional; the `startsWith(overlayDir)` check has no separator; the utility-process `openExternal` has no scheme allow-list.
- `build` doesn't run `scripts/build-panel-app.js`, so a forgotten rebuild would ship a stale `app.js`. It is current today (`--check` passes). Add it to the build script.
- Demo data uses real pro team names (Sentinels, Cloud9, G2, NRG) and "Nameless" placeholders. Preview only.
- `overlay/valorant.html:1012` falls back to an unpinned jsDelivr GitHub repo.
- Console noise in hot paths (FGC `fitText`, RL `UpdateState` every 120 packets, every chat send).
- Seven FGC `template.html` files reference a missing `img/Image.png`.
- `streamdeck-plugin/package.json` says 0.1.0 against manifest 1.1.0.0.

## Checked and fine

- Windows: every BrowserWindow uses `contextIsolation`, no `nodeIntegration` and the sandbox; the preload exposes 10 functions, none of which runs a path or command; OAuth and overlay window URLs are checked.
- HTTP binds to loopback only; the DNS-rebinding and Origin guard blocks foreign web pages; the public control API needs a key (timing-safe compare).
- File routes are confined, with body caps of 2 MB, 40 MB for media and 12 MB for bug reports. Child processes use argument arrays, never a shell with user input.
- Saved secrets: Twitch, Discord, start.gg and OBS are encrypted at rest.
- Update wiring: same `appId` and productName as 0.8.1, same publish target, user data kept on uninstall, single-instance lock in place.
- The Stream Deck plugin package (manifest 1.1.0.0) is newer than every source change.
- External links: 132 public URLs checked; all user-facing ones resolve (403s are bot-blocking sites, and the 404s are URL prefixes that the code completes).

## Not covered yet (needs you or real hardware)

- `scripts/e2e-gameconfig.js` and `scripts/e2e-vmix.js` were not run. They drive the running app on :3000 and change (then restore) its real settings, so they need the app open and your OK. They last passed on 2026-10-13.

- A packaged build and install (R6).
- Code signing.
- Real-account checks: Twitch connect, refresh and predictions; start.gg queue; Discord sign-in on a fresh machine through the approval flow.
- Real OBS, Streamlabs and vMix, including Studio Mode Take.
- Real games: League (port 2999), CS2 / Dota GSI, Valorant / R6 through the Overwolf relay, Apex LiveAPI. Simulators for these don't exist yet; only Rocket League has one.
- A dress rehearsal.

## Recommended order

1. **Decisions:** R2 (account requirement), H1 / R3 (art and fonts), R4 (EULA and privacy text; lawyer), H4 (signing), M10 (default UI).
2. **Code fixes** I can do now without any decision:
   - R5 installer mode
   - H2 permissions
   - H3 Twitch CSRF
   - H8 easter egg setting
   - H9 stale strings
   - M1 / M2 navigation and origin hardening
   - M4 plaintext tokens
   - M5 dev messages
   - M6 hide Coming soon
   - M7 emojis
   - M8 visible names
   - M11 git
   - Low items
   - README rewrite (H7) and release notes (H6)
3. **R1:** version bump.
4. **R6:** packaged build plus install over 0.8.1 plus a test update. Needs your OK to build.
5. Real-hardware checks and a dress rehearsal.
6. Merge to `master` in the private repo, tag, `npm run release`.
