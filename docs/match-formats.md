# Match formats

Every match the app puts on air is scored in one of three ways. Match ▸ Format picks one, and the
preset sets up the engine that already runs it.

| Kind | How a winner is decided | Engine (state) | Run it from |
|---|---|---|---|
| Series | Best of N games, or first to N wins | `bestOf`, `seriesLabel`, `series` (`backend/ws/match.js`) | Series buttons and the score |
| Points | A points table per finishing place, summed over N races or matches | `br` (`backend/ws/battle-royale.js`); lobby games only | Race / lobby board |
| Stocks | Each team splits a pool of stocks over its players; first to empty the other pool wins | `stockBattle` (`backend/ws/stock-battle.js`) | Stock battle card |

`state.matchFormat.preset` holds the pick ('' = the game's default, which only describes what the
engines already hold and changes nothing). The panel gets this game's presets and a one-line
description as `matchFormatMeta`.

## Built-in presets (`backend/match-format.js`)

- **Series**: Best of 1/3/5/7; First to 2/3/4/5; First to 10 (fighting games: money matches, exhibitions).
- **Points**: MK8 Deluxe Grand Prix (4 races, 12 racers) and team war (12 races); Mario Kart World
  Grand Prix (4 races, 24 racers); Track list (one race per pasted track); FNCS lobby (6 matches);
  Lobby points with your own table.
- **Stocks**
  - 3v3 custom stock FT10: split 10 stocks, 1 to 8 a player; the loser loses 1 stock.
  - 3v3 and 5v5 King of the Hill: one life each, winner stays.
  - Crew battle, 4 or 5 players with 3 stocks each: the loser is out, and the winner stays on with the stocks they have left. This preset is for Smash and Brawlhalla.

Stock rules per game (`stockBattle.perGame`):
- `one`: the loser of a game loses one stock.
- `carry`: the loser's player is out, and the winner keeps the stocks shown on screen. The panel's "Winner's stocks left" field sets that number.

## The numbers, and where they come from

- **Tekken 8:** a game is first to 3 rounds. Sets are first to 2 in pools and first to 3 from Top 8 ([Evo Japan Tekken 8 rules](https://www.evojapan.gg/en/rules/tk8), which defer to the Tekken World Tour rules).
- **Mario Kart 8 Deluxe:** 12 racers score 15, 12, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, which is 82 points a race. A 12-race 6v6 war therefore has 984 points ([MKCentral guide](https://www.mariokartcentral.com/wp/mkcentral-new-player-guide/)).
- **Mario Kart World:** 24 racers score 15, 12, 10, 9, 9, 8, 8, 7, 7, 6, 6, 6, 5, 5, 5, 4, 4, 4, 3, 3, 3, 2, 2, 1 ([Super Mario Wiki point spread](https://www.mariowiki.com/Template:MK_point_spread)).
- **Smash crew battles:** each player brings a set number of stocks, usually 3. When a player runs out, the next player in that crew's lineup comes in. The team with no stocks left loses ([crew battle rules](https://athletics.uchicago.edu/sports/2023/6/12/intramurals-im-rules-super-smash-crew.aspx)).

## Adding a format

1. Add a row to `PRESETS` in `backend/match-format.js` with `kind`, `for` (which games), `name` and the engine fields:
   - **series:** `bestOf`, `label` (`'bo'` or `'ft'`).
   - **points:** `brMode`, `scoring` (a `BR_SCORING_PRESETS` id), `races`.
   - **stocks:** `total`, `size`, `minEach`, `maxEach`, `perGame`, and optionally `even`.
2. Add a case to `test/match-format.test.js`.
3. A new kind of scoring, not just a new preset, needs an engine. Give it its own `backend/ws/` module and a card on the Match page, and add the kind to `KINDS`, `applyPreset` and `describe`.
