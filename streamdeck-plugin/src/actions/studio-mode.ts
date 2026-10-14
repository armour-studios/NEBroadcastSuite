import { action, type KeyDownEvent } from "@elgato/streamdeck";
import { SuiteKeyAction } from "./base";
import { suite } from "../suite-connection";
import { tile, parseDuration } from "../svg";

// op: "take" (default) | "preview" | "ftb" | "studio"
type Settings = { op?: string; scene?: string; transition?: string; duration?: string };

const BLACK = /^(black|ftb|fade to black)$/i;

/** The switcher's Preview / Program pair for whichever backend is active. OBS needs Studio Mode
 *  for a preview to exist; vMix always has one. */
function switcher(): { vmix: boolean; linked: boolean; ready: boolean; preview: string; program: string } {
  const st = suite.state;
  if (st.switcher?.target === "vmix") {
    const v = st.vmix || {};
    const title = (n: unknown) => ((v.inputs as any[]) || []).find((i) => String(i.number) === String(n))?.title || "";
    const linked = !!(v.enabled && v.connected);
    return { vmix: true, linked, ready: linked, preview: title(v.preview), program: title(v.active) };
  }
  const o = st.obs || {};
  const linked = !!o.connected;
  return { vmix: false, linked, ready: linked && !!o.studioMode, preview: o.currentPreviewScene || "", program: o.currentScene || "" };
}

/** Studio Mode: Take (preview to program), put a scene in Preview, Fade to black, or turn OBS
 *  Studio Mode on/off. The same switcher_* messages the app's Switcher page sends. */
@action({ UUID: "com.armour-studios.ne-broadcast.studio-mode" })
export class StudioMode extends SuiteKeyAction<Settings> {
  override async onKeyDown(ev: KeyDownEvent<Settings>): Promise<void> {
    const s = ev.payload.settings;
    const sw = switcher();
    if (!sw.linked) { await ev.action.showAlert(); return; }
    switch (s.op || "take") {
      case "preview":
        if (!s.scene || !sw.ready) { await ev.action.showAlert(); return; }
        await this.fire(ev.action, "switcher_set_preview", { name: s.scene });
        return;
      case "ftb":
        await this.fire(ev.action, "switcher_ftb");
        return;
      case "studio":
        if (sw.vmix) { await ev.action.showAlert(); return; }   // vMix has no Studio Mode switch
        await this.fire(ev.action, "switcher_studio_mode", { on: !suite.state.obs?.studioMode });
        return;
      default: {
        if (!sw.ready || !sw.preview) { await ev.action.showAlert(); return; }
        const transition = s.transition === "Fade" ? "Fade" : "Cut";
        const duration = transition === "Fade" ? Math.round(parseDuration(s.duration, 1) * 1000) : 0;
        await this.fire(ev.action, "switcher_take", { transition, duration });
      }
    }
  }

  protected override view(s: Settings): string {
    const sw = switcher();
    const offline = sw.vmix ? "VMIX OFFLINE" : "OBS OFFLINE";
    switch (s.op || "take") {
      case "preview": {
        const on = !!s.scene && sw.preview === s.scene;
        return tile({ glyph: "studio-mode", label: s.scene || "Scene?", sub: !sw.linked ? offline : (sw.ready ? "PREVIEW" : "NO STUDIO MODE"),
          accent: "#22c55e", on, pill: "PVW" });
      }
      case "ftb": {
        const on = BLACK.test(sw.program.trim());
        return tile({ glyph: "ftb", label: "FADE BLACK", sub: sw.linked ? "FADE TO BLACK" : offline, accent: "#ef4444", on, pill: "BLACK" });
      }
      case "studio": {
        const on = !sw.vmix && !!suite.state.obs?.studioMode;
        return tile({ glyph: "studio-mode", label: "STUDIO MODE", sub: sw.vmix ? "VMIX ALWAYS ON" : (!sw.linked ? offline : (on ? "ON" : "OFF")),
          accent: "#22c55e", on, pill: "ON" });
      }
      default:
        return tile({ glyph: "take", label: "TAKE", sub: !sw.linked ? offline : (!sw.ready ? "NO STUDIO MODE" : (sw.preview || "NO PREVIEW")),
          accent: "#ef4444", on: sw.ready && !!sw.preview, pill: s.transition === "Fade" ? "FADE" : "CUT" });
    }
  }
}
