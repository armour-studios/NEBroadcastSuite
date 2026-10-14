import { action, type KeyDownEvent } from "@elgato/streamdeck";
import { SuiteKeyAction } from "./base";
import { suite } from "../suite-connection";
import { api } from "../http";
import { tile } from "../svg";

// mode: "slow" (default) | "emote" | "follower" | "subscriber" | "unique"
type Settings = { mode?: string; seconds?: string; minutes?: string };

/** Twitch's chat-settings field for each mode, the app route's body key, and the key label. */
const MODES: Record<string, { field: string; body: string; label: string }> = {
  slow:       { field: "slow_mode",        body: "slowMode",     label: "SLOW MODE" },
  emote:      { field: "emote_mode",       body: "emoteOnly",    label: "EMOTE ONLY" },
  follower:   { field: "follower_mode",    body: "followerOnly", label: "FOLLOWERS" },
  subscriber: { field: "subscriber_mode",  body: "subOnly",      label: "SUBS ONLY" },
  unique:     { field: "unique_chat_mode", body: "uniqueChat",   label: "UNIQUE CHAT" }
};

/** Toggle a Twitch chat mode. Lights while the mode is on. The app keeps the channel's chat
 *  settings in state once read; until then the key reads them itself on the first press. */
@action({ UUID: "com.armour-studios.ne-broadcast.chat-mode" })
export class ChatMode extends SuiteKeyAction<Settings> {
  #known: Record<string, unknown> = {};

  #settings(): Record<string, unknown> {
    const fromSuite = suite.state.twitch?.chatSettings;
    return fromSuite && Object.keys(fromSuite).length ? fromSuite : this.#known;
  }

  override async onKeyDown(ev: KeyDownEvent<Settings>): Promise<void> {
    const s = ev.payload.settings;
    const m = MODES[s.mode || "slow"] || MODES.slow;
    if (!suite.state.twitch?.connected) { await ev.action.showAlert(); return; }
    let cur = this.#settings();
    if (!(m.field in cur)) {
      const g = await api("GET", "/api/twitch/chat/settings");
      if (!g.ok || !g.data) { await ev.action.showAlert(); return; }
      this.#known = g.data; cur = g.data;
    }
    const body: Record<string, unknown> = { [m.body]: !cur[m.field] };
    if (m.body === "slowMode" && !cur[m.field]) body.slowModeSeconds = Math.max(3, Math.min(120, Number(s.seconds) || 10));
    if (m.body === "followerOnly" && !cur[m.field]) body.followerOnlyMinutes = Math.max(0, Math.min(129600, Number(s.minutes) || 0));
    const r = await api("PATCH", "/api/twitch/chat/settings", body);
    if (r.ok && r.data?.chatSettings) this.#known = r.data.chatSettings;
    if (r.ok) { await ev.action.showOk(); await this.refreshAll(); } else await ev.action.showAlert();
  }

  protected override view(s: Settings): string {
    const m = MODES[s.mode || "slow"] || MODES.slow;
    const cur = this.#settings();
    const on = !!cur[m.field];
    let sub = "TWITCH OFF";
    if (suite.state.twitch?.connected) {
      if (!(m.field in cur)) sub = "TAP TO TOGGLE";
      else if (on && m.field === "slow_mode") sub = (Number(cur.slow_mode_wait_time) || 0) + "S BETWEEN";
      else sub = on ? "ON" : "OFF";
    }
    return tile({ glyph: "chat-mode", label: m.label, sub, accent: "#a970ff", on, pill: "ON" });
  }
}
