// Settings → Start and close: starting with the computer, the icon by the clock, and what the
// close button does; staying awake while agents work.

import { v_flex } from "gpui-base";
import { run, shared, window } from "herdr";

export const startupMethods = {
  startup(t) {
    const p = this.person, os = window()?.platform;
    const start = shared("app.autostart") ?? {}, tray = p.tray !== false, has = os !== "linux";
    const where = os === "macos" ? "menu bar" : "tray";
    const auto = (change) => (_e, cx) => { run("app.autostart", change); cx.notify(); };
    return v_flex().w_full().gap(26)
      .child(this.group(t, "When the computer starts", [
        this.row(t, "Start Zendr too", "It opens when you sign in.", this.toggle(t, "su-on", start.on === true, auto({ on: !start.on }))),
        ...(has && start.on ? [this.row(t, `Start in the ${where}`, "Ready behind its icon, without opening the window. The coordinator starts too if you keep it running.",
          this.toggle(t, "su-back", start.background === true, auto({ on: true, background: !start.background })))] : []),
      ]))
      .child(this.group(t, "When you close it", [
        this.row(t, "The close button", !has ? "Puts the window away, or closes Zendr." : `Keeps Zendr in the ${where}, or closes it completely. It always asks before closing with something running.`,
          this.choice(t, "su-close", [["ask", "Asks me"], ["tray", has && tray ? `Keeps it in the ${where}` : "Minimizes it"], ["quit", "Closes it"]], p.close_button ?? "ask",
            (v, cx) => this.change((q) => { if (v === "ask") delete q.close_button; else q.close_button = v; }, cx))),
        ...(has ? [this.row(t, os === "macos" ? "Icon in the menu bar" : "Icon by the clock", "Turns while something runs and shows a red dot when an agent needs you. Click it to see what's running and to message the coordinator.",
          this.toggle(t, "su-tray", tray, (_e, cx) => this.change((q) => { if (tray) q.tray = false; else delete q.tray; }, cx)))] : []),
      ], "Closing Zendr never stops your terminals: herdr-core keeps them running until you end them."))
      .child(this.group(t, "While agents work", [
        this.row(t, "Keep the computer awake", "It doesn't go to sleep by itself until they're done. The screen may still turn off, and closing a laptop's lid still puts it to sleep.",
          this.toggle(t, "su-awake", p.keep_awake === true, (_e, cx) => this.change((q) => { if (p.keep_awake) delete q.keep_awake; else q.keep_awake = true; }, cx))),
      ]));
  },
};
