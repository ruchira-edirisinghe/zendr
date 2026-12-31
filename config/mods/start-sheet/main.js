// The sheet at the sidebar's foot: pick what to start (a terminal, your usual agent, any
// other), then press the white button. Its grip folds it down to that button. Settings and
// other machines sit beside its title.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, spaces, layout, updates, knownAgents, shared, setShared, openOverlay, settings } from "herdr";
import { CARD, find, iconButton, primary, sheet, grip } from "./ui.js";

const OPEN = 246, FOLDED = 84, RAIL = 122;
const KNOWN = "new-menu.agents"; // what each machine last answered, shared with the + menu

export default class StartSheet extends View {
  init(_props, cx) {
    const kept = localStorage.getItem("sheet.folded");
    this.folded = kept === "1";
    this.chosen = kept != null; // folded or opened by hand; until then it goes by the room there is
    this.pick = localStorage.getItem("sheet.pick"); // "terminal" or an agent's key
    this.where = undefined;
    this.asked = null; // the height last asked for
    this.look(cx);
    cx.timer.every(120000, (cx) => this.look(cx));
  }

  machine() { return spaces().find((s) => s.active)?.machine ?? null; }

  look(cx) {
    const on = this.machine();
    this.where = on;
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents({ on });
        setShared(KNOWN, { ...shared(KNOWN), [on ?? ""]: list });
      } catch { this.failed = true; }
      cx.notify();
    });
  }

  start(agent) {
    const space = spaces().find((s) => s.active)?.id;
    if (!space) run("space.new", agent ? { argv: agent.run } : {});
    else run("tab.new", { space, ...(agent ? { argv: agent.run } : {}) });
  }

  render(cx) {
    const t = theme(), narrow = (find(layout(), "sidebar")?.size?.px ?? 296) < 160;
    if (this.where !== undefined && this.where !== this.machine()) this.look(cx);
    // The block is as tall as what it shows. In a short window it folds, so the list keeps its room.
    const now = find(layout(), "sidebar-footer")?.size?.px, room = shared("sessions.room");
    if (!this.chosen && !narrow && room && now) { const all = room + now; if (all < 560) this.folded = true; else if (all > 620) this.folded = false; }
    const want = narrow ? RAIL : this.folded ? FOLDED : OPEN;
    if (now !== want && this.asked !== want) { this.asked = want; run("layout.resize", { id: "sidebar-footer", px: want }); }
    if (now === want) this.asked = null;

    const { app, mode } = updates();
    const fresh = Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading)));
    const gear = div().relative().child(iconButton(t, "sheet-settings", "mods/workspace-chrome/settings.svg", fresh ? "Settings (an update is ready)" : "Settings", () => run("app.settings"), { size: 32 }))
      .when(fresh, (el) => el.child(div().absolute().top(5).right(5).size(7).rounded(4).bg(t.accent)));
    const machine = iconButton(t, "sheet-machine", "mods/workspace-chrome/server.svg", "Add another machine", () => run("mod.open", { name: "machine-add" }), { size: 32 });
    const menu = () => openOverlay({ mod: "new-menu", kind: "popup", width: 260, height: 512 });
    if (narrow) return v_flex().size_full().pt(4).gap(4).items_center()
      .child(iconButton(t, "sheet-new", "mods/workspace-chrome/plus.svg", "New session", menu, { on: true, size: 34 })).child(machine).child(gear);

    const space = spaces().find((s) => s.active);
    const known = shared(KNOWN)?.[this.machine() ?? ""] ?? [];
    const installed = known.filter((a) => a.installed);
    const usual = installed.find((a) => a.key === this.pick) ?? installed[0] ?? null;
    const picked = this.pick === "terminal" || !usual ? null : usual;
    const choose = (key) => { this.pick = key; localStorage.setItem("sheet.pick", key); };
    const tile = (id, icon, label, on, fn, badge = null, twice = null) => v_flex().id(id).role("button").flex_1().min_w(0).h(84).gap(8).items_center().justify_center().rounded(CARD - 2).border_1().cursor_pointer()
      .bg(on ? t.accent + "2e" : "#00000000").border_color(on ? t.accent : t.input + "99").when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((e, cx) => { fn(cx); if (twice && e.click_count === 2) twice(); cx.notify(); })
      .child(div().relative().child(icon).when(Boolean(badge), (el) => el.child(div().absolute().top(-8).right(-12).min_w(18).h(18).px(5).rounded(9).flex().items_center().justify_center()
        .bg("#0b0b0d").text_size(10.5).font_bold().text_color("#ffffff").child(String(badge)))))
      .child(div().max_w_full().px(4).truncate().text_size(12).font_semibold().text_color(t.foreground).child(label));
    const shell = svg("mods/workspace-chrome/terminal.svg").size(24).text_color(t.foreground);
    const agentIcon = usual && (usual.tint ? svg(usual.icon).size(24).text_color(t.foreground) : image(usual.icon).size(24));
    const go = primary(t, "sheet-start", picked ? `Start ${picked.name}` : space ? "New terminal" : "New space", () => this.start(picked));
    const fold = () => { this.folded = !this.folded; this.chosen = true; localStorage.setItem("sheet.folded", this.folded ? "1" : "0"); };
    const handle = h_flex().id("sheet-grip").w_full().h(12).mt(-4).items_center().justify_center().cursor_pointer().tooltip(this.folded ? "Show the choices" : "Fold")
      .on_click((_e, cx) => { fold(); cx.notify(); }).child(grip(t));
    if (this.folded) return div().size_full().px(12).flex().flex_col().justify_end()
      .child(sheet(t, "sheet-small").pb(12).gap(8).child(handle)
        .child(h_flex().gap(6).items_center().child(div().flex_1().min_w(0).child(go)).child(gear)));
    return div().size_full().px(12).flex().flex_col().justify_end()
      .child(sheet(t, "sheet").h_full()
        .child(handle)
        .child(h_flex().items_center().gap(2)
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(div().text_size(15).font_semibold().text_color(t.foreground).child("New session"))
            .child(div().truncate().text_size(12).text_color(t.muted).child(space ? `In ${space.name}${space.machine ? ` on ${space.machine}` : ""}` : "In a new space")))
          .child(machine).child(gear))
        .child(h_flex().gap(8)
          .child(tile("sheet-shell", shell, "Terminal", !picked, () => choose("terminal"), null, () => this.start(null)))
          .when(Boolean(usual), (el) => el.child(tile("sheet-agent", agentIcon, usual.name.replace(/ Code$/, ""), Boolean(picked), () => choose(usual.key), null, () => this.start(usual))))
          .child(tile("sheet-all", svg("mods/workspace-chrome/layers.svg").size(24).text_color(t.foreground), "See all", false, menu, installed.length > 1 ? installed.length : null)))
        .child(go));
  }
}
