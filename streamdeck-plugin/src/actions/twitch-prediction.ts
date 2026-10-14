import { action, type KeyAction, type KeyDownEvent, type KeyUpEvent } from "@elgato/streamdeck";
import { SuiteKeyAction } from "./base";
import { suite } from "../suite-connection";
import { api } from "../http";
import { tile, fmtClock, parseDuration } from "../svg";

// op: "start" (default) | "lock" | "resolve" | "cancel"; winner (resolve): "leader" | "blue" | "orange"
type Settings = { op?: string; title?: string; duration?: string; winner?: string };

const HOLD_MS = 600;
const OPEN = new Set(["ACTIVE", "LOCKED"]);

const current = (): any => suite.state.twitch?.predictions?.current || null;
const teamName = (side: "blue" | "orange"): string =>
  String(suite.state.teams?.[side]?.name || (side === "blue" ? "Blue" : "Orange")).trim();

/** "54% / 46%" from channel points, or "" before anyone has voted. */
function split(p: any): string {
  const o = (p?.outcomes as any[]) || [];
  const total = o.reduce((n, x) => n + (Number(x.votes) || 0), 0);
  if (o.length < 2 || !total) return "";
  return o.slice(0, 2).map((x) => Math.round(((Number(x.votes) || 0) / total) * 100) + "%").join(" / ");
}

/** The side that pays out: the series leader, or a fixed side. null when the series is level. */
function winnerSide(s: Settings): "blue" | "orange" | null {
  if (s.winner === "blue" || s.winner === "orange") return s.winner;
  const a = Number(suite.state.series?.blue) || 0, b = Number(suite.state.series?.orange) || 0;
  return a === b ? null : (a > b ? "blue" : "orange");
}

/** Twitch Prediction for the current match: start "Blue vs Orange", lock voting, pay out the
 *  winner, or cancel (refunds). Uses the app's own prediction routes, so the in-app panel and
 *  the prediction overlay stay in step. Paying out and cancelling need a hold. */
@action({ UUID: "com.armour-studios.ne-broadcast.twitch-prediction" })
export class TwitchPrediction extends SuiteKeyAction<Settings> {
  #downAt = new Map<string, number>();

  constructor() {
    super();
    // The open-window countdown ticks on the key.
    setInterval(() => { if (suite.connected && current()?.state === "ACTIVE") void this.refreshAll(); }, 1000);
  }

  override async onKeyDown(ev: KeyDownEvent<Settings>): Promise<void> {
    const op = ev.payload.settings.op || "start";
    if (op === "resolve" || op === "cancel") { this.#downAt.set(ev.action.id, Date.now()); return; }
    await this.#run(ev.action, ev.payload.settings);
  }

  override async onKeyUp(ev: KeyUpEvent<Settings>): Promise<void> {
    const down = this.#downAt.get(ev.action.id);
    if (down === undefined) return;
    this.#downAt.delete(ev.action.id);
    if (Date.now() - down >= HOLD_MS) await this.#run(ev.action, ev.payload.settings);
    else await ev.action.showAlert();   // tapped, not held: refused on purpose
  }

  async #run(a: KeyAction<Settings>, s: Settings): Promise<void> {
    if (!suite.state.twitch?.connected) { await a.showAlert(); return; }
    const p = current();
    const open = !!p && OPEN.has(p.state);
    let r = { ok: false, data: null as any };
    switch (s.op || "start") {
      case "lock":
        if (!open || p.state !== "ACTIVE") break;
        r = await api("POST", "/api/twitch/prediction/lock");
        break;
      case "cancel":
        if (!open) break;
        r = await api("POST", "/api/twitch/prediction/cancel");
        break;
      case "resolve": {
        const side = winnerSide(s);
        if (!open || !side) break;
        // Match the outcome by team name; fall back to its position (outcome 1 = blue side).
        const name = teamName(side).toLowerCase();
        const outs = (p.outcomes as any[]) || [];
        const hit = outs.find((o) => String(o.title || "").trim().toLowerCase() === name) || outs[side === "blue" ? 0 : 1];
        if (!hit) break;
        r = await api("POST", "/api/twitch/prediction/resolve", { outcomeId: hit.id });
        break;
      }
      default: {
        if (open) break;   // one prediction at a time
        const blue = teamName("blue"), orange = teamName("orange");
        const title = (s.title || "Who wins: {blue} or {orange}?").replace(/\{blue\}/gi, blue).replace(/\{orange\}/gi, orange).slice(0, 45);
        const duration = Math.max(30, Math.min(1800, parseDuration(s.duration, 120)));
        r = await api("POST", "/api/twitch/prediction/create", { title, outcomes: [blue.slice(0, 25), orange.slice(0, 25)], duration });
      }
    }
    if (r.ok) await a.showOk(); else await a.showAlert();
  }

  protected override view(s: Settings): string {
    const op = s.op || "start";
    const tw = suite.state.twitch || {};
    const p = current();
    const st: string = p?.state || "";
    const open = OPEN.has(st);
    const labels: Record<string, string> = { start: "PREDICTION", lock: "LOCK VOTES", resolve: "PAY OUT", cancel: "CANCEL" };
    const side = op === "resolve" ? winnerSide(s) : null;
    let sub: string;
    if (!tw.connected) sub = "TWITCH OFF";
    else if (op === "resolve" && open) sub = side ? "HOLD: " + teamName(side) : "SERIES LEVEL";   // who it will pay out
    else if (st === "ACTIVE") {
      const left = (Date.parse(p.endsAt) - Date.now()) / 1000;
      sub = split(p) || (left > 0 ? fmtClock(left) + " LEFT" : "VOTING");
    } else if (st === "LOCKED") sub = split(p) || "LOCKED";
    else if (st === "RESOLVED") sub = "PAID OUT";
    else sub = op === "start" ? "TAP TO START" : "NONE OPEN";
    const label = labels[op] || labels.start;
    return tile({
      glyph: "prediction",
      label,
      sub,
      accent: "#a970ff",
      on: open,
      pill: st === "LOCKED" ? "LOCKED" : "OPEN"
    });
  }
}
