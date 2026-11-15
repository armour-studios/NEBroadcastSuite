import { action, type KeyDownEvent } from "@elgato/streamdeck";
import { SuiteKeyAction } from "./base";
import { suite } from "../suite-connection";
import { tile } from "../svg";

type Settings = Record<string, never>;

/** Take the post-game scoreboard off screen now (hide_postgame), e.g. to roll the next map's
 *  intro video. This match only: the next match's board still shows by itself. The key lights
 *  while a board is up; with none up the server does nothing and the key shows an alert. */
@action({ UUID: "com.armour-studios.ne-broadcast.hide-postgame" })
export class HidePostGame extends SuiteKeyAction<Settings> {
  override async onKeyDown(ev: KeyDownEvent<Settings>): Promise<void> {
    const up = suite.state.view === "scoreboard";
    if (!(await this.fire(ev.action, "hide_postgame", {}))) return;
    if (up) await ev.action.showOk();
    else await ev.action.showAlert();
  }

  protected override view(): string {
    const up = suite.state.view === "scoreboard";
    return tile({
      glyph: "hide-postgame",
      label: "HIDE",
      sub: up ? "POST-GAME UP" : "NO POST-GAME",
      accent: "#f59e0b",
      on: up,
      pill: "UP"
    });
  }
}
