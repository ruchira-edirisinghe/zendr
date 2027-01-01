// The sheet at the sidebar's foot: pick what to start (a terminal, your usual agent, any
// other), then press the white button. Claude Code also asks how: through TeamClaude or as itself,
// and whether it asks before it acts. In a short window the box folds down to the button.
// Settings and other machines sit beside its title.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, theme, run, spaces, layout, updates, knownAgents, shared, setShared, openOverlay, window } from "herdr";
import { CARD, STRIP, claudeArgv, claudeLaunch, find, iconButton, primary, sheet } from "./ui.js";

const OPEN = 236, CLAUDE = 346, FOLDED = 92, RAIL = 122;
const PURPLE = "#8b7cf6";
const KNOWN = "new-menu.agents"; // what each machine last answered, shared with the + menu

export default class StartSheet extends View {
  init(_props, cx) {
    this.folded = false; // by the room there is
    this.team = localStorage.getItem("sheet.team") === "1"; // whether TeamClaude is on this computer
    this.findTeam(cx);
    this.pick = localStorage.getItem("sheet.pick"); // "terminal" or an agent's key
    this.where = undefined;
    this.asked = null; // the height last asked for
    this.look(cx);
    cx.timer.every(120000, (cx) => this.look(cx));
  }

  // While everything starts at once this can fail or run out of time: only several noes are one.
  async findTeam(cx, tries = 5) {
    const r = await exec(window()?.platform === "windows" ? "where" : "which", ["tclaude"], { timeout: 8000 }).catch(() => null);
    if (r?.code !== 0 && tries > 1) { cx.timer.after(4000, (cx) => { this.findTeam(cx, tries - 1); }); return; }
    this.team = r?.code === 0;
    localStorage.setItem("sheet.team", this.team ? "1" : "0");
    setShared("claude.team_here", this.team); // the Hub offers it too
    cx.notify();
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

  // Where a new one goes: the space you're in. The coordinator's is its own.
  space() { return spaces().find((s) => s.active && s.id !== shared("coordinator")?.space) ?? null; }

  start(agent) {
    const space = this.space(), argv = agent ? { argv: claudeArgv(agent.run, { machine: space?.machine }) } : {};
    if (!space) run("space.new", argv);
    else run("tab.new", { space: space.id, ...argv });
  }

  render(cx) {
    const t = theme(), narrow = (find(layout(), "sidebar")?.size?.px ?? 296) < STRIP;
    if (this.where !== undefined && this.where !== this.machine()) this.look(cx);
    const space = this.space();
    const known = shared(KNOWN)?.[this.machine() ?? ""] ?? [];
    const installed = known.filter((a) => a.installed);
    const usual = installed.find((a) => a.key === this.pick) ?? installed[0] ?? null;
    const picked = this.pick === "terminal" || !usual ? null : usual;
    const claude = Boolean(picked && /(^|[\\/])claude(\.exe|\.cmd)?$/i.test(picked.run?.[0] ?? ""));
    // The block is as tall as what it shows. In a short window it folds, so the list keeps its room.
    const now = find(layout(), "sidebar-footer")?.size?.px, room = shared("sessions.room"), open = claude ? CLAUDE : OPEN;
    if (!narrow && room && now) { const all = room + now; if (all < open + 250) this.folded = true; else if (all > open + 310) { this.folded = false; this.opened = false; } }
    const small = this.folded && !this.opened, want = narrow ? RAIL : small ? FOLDED : open;
    if (now !== want && this.asked !== want) { this.asked = want; run("layout.resize", { id: "sidebar-footer", px: want }); }
    if (now === want) this.asked = null;

    const { app, mode } = updates();
    const fresh = Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading)));
    // On the rail only: the open sidebar has it at the top (mods/brand).
    const gear = div().relative().child(iconButton(t, "sheet-settings", "mods/workspace-chrome/settings.svg", fresh ? "Settings (an update is ready)" : "Settings", () => run("app.settings"), { size: 32 }))
      .when(fresh, (el) => el.child(div().absolute().top(5).right(5).size(7).rounded(4).bg(t.accent)));
    const machine = iconButton(t, "sheet-machine", "mods/workspace-chrome/server.svg", "Add another machine", () => run("mod.open", { name: "machine-add" }), { size: 32 });
    const menu = () => openOverlay({ mod: "new-menu", kind: "popup", width: 260, height: 512 });
    if (narrow) return v_flex().size_full().pt(4).gap(4).items_center()
      .child(iconButton(t, "sheet-new", "mods/workspace-chrome/plus.svg", "New session", menu, { on: true, size: 34 })).child(machine).child(gear);

    const choose = (key) => { this.pick = key; localStorage.setItem("sheet.pick", key); };
    const tile = (id, icon, label, on, fn, badge = null, twice = null) => v_flex().id(id).role("button").flex_1().min_w(0).h(84).gap(8).items_center().justify_center().rounded(CARD - 2).border_1().cursor_pointer()
      .bg(on ? t.accent + "2e" : "#00000000").border_color(on ? t.accent : t.input.slice(0, 7) + "99").when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((e, cx) => { fn(cx); if (twice && e.click_count === 2) twice(); cx.notify(); })
      .child(div().relative().child(icon).when(Boolean(badge), (el) => el.child(div().absolute().top(-8).right(-12).min_w(18).h(18).px(5).rounded(9).flex().items_center().justify_center()
        .bg("#0b0b0d").text_size(10.5).font_bold().text_color("#ffffff").child(String(badge)))))
      .child(div().max_w_full().px(4).truncate().text_size(12).font_semibold().text_color(t.foreground).child(label));
    const shell = svg("mods/workspace-chrome/terminal.svg").size(24).text_color(t.foreground);
    const agentIcon = usual && (usual.tint ? svg(usual.icon).size(24).text_color(t.foreground) : image(usual.icon).size(24));
    const go = primary(t, "sheet-start", picked ? `Start ${picked.name}` : space ? "New terminal" : "New space", () => this.start(picked));
    const how = claudeLaunch(), set = (change) => setShared("claude.launch", { ...how, ...change });
    // Two questions, two looks. Whose Claude: one joined switch, purple. Whether it asks: two
    // separate choices with a mark each, green (it asks) and amber (it doesn't).
    const half = (id, label, tip, on, fn) => h_flex().id(id).role("button").flex_1().min_w(0).h(28).items_center().justify_center().rounded(8).cursor_pointer().tooltip(tip)
      .bg(on ? PURPLE : "#00000000").when(!on, (el) => el.hover((s) => s.bg(t.hover))).text_size(12.5).font_semibold().text_color(on ? "#ffffff" : t.muted).on_click(fn).child(div().truncate().child(label));
    const account = h_flex().id("sheet-which").p(3).gap(3).rounded(CARD - 3).bg(t.canvas).border_1().border_color(PURPLE + "55")
      .child(half("sheet-own", "Claude", "Your own Claude account (claude)", !how.team, () => set({ team: false })))
      .child(half("sheet-team", "TeamClaude", this.team ? "Through TeamClaude (tclaude)" : "tclaude isn't on this computer", Boolean(how.team), () => set({ team: true })));
    const choice = (id, mark, label, tip, tint, on, fn) => h_flex().id(id).role("button").flex_1().min_w(0).h(32).gap(6).items_center().justify_center().rounded(16).border_1().cursor_pointer().tooltip(tip)
      .bg(on ? tint + "26" : "#00000000").border_color(on ? tint : t.input.slice(0, 7) + "88").when(!on, (el) => el.hover((s) => s.bg(t.hover))).on_click(fn)
      .child(svg(`mods/start-sheet/${mark}.svg`).size(14).text_color(on ? tint : t.dim)).child(div().truncate().text_size(12).font_medium().text_color(on ? tint : t.muted).child(label));
    const asks = h_flex().id("sheet-asks").gap(7)
      .child(choice("sheet-ask", "shield", "Asks first", "Asks before it changes files or runs commands", t.done, !how.skip, () => set({ skip: false })))
      .child(choice("sheet-skip", "zap", "Skip asking", "--dangerously-skip-permissions: it never asks. Only for folders you'd trust it with.", t.working, Boolean(how.skip), () => set({ skip: true })));
    const command = claude ? claudeArgv(["claude"], { machine: space?.machine }).join(" ") : null;
    // Only where there's no room for the whole box: it opens over the list's share, and closes again.
    const more = iconButton(t, "sheet-more", `mods/workspace-chrome/${small ? "layers" : "chevron-down"}.svg`, small ? "Choose what to start" : "Close the choices", () => { this.opened = small; }, { size: 32 });
    if (small) return div().size_full().px(12).pt(4).pb(12).flex().flex_col().justify_end()
      .child(sheet(t, "sheet-small").p(12).child(h_flex().gap(6).items_center().child(div().flex_1().min_w(0).when(Boolean(command), (el) => el.id("sheet-how").tooltip(command)).child(go)).child(more)));
    return div().size_full().px(12).pt(10).pb(12).flex().flex_col().justify_end()
      .child(sheet(t, "sheet").h_full()
        .child(h_flex().items_center().gap(2)
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(div().text_size(15).font_semibold().text_color(t.foreground).child("New session"))
            .child(div().truncate().text_size(12).text_color(t.muted).child(space ? `In ${space.name}${space.machine ? ` on ${space.machine}` : ""}` : "In a new space")))
          .when(this.folded, (el) => el.child(more)).child(machine))
        .child(h_flex().gap(8)
          .child(tile("sheet-shell", shell, "Terminal", !picked, () => choose("terminal"), null, () => this.start(null)))
          .when(Boolean(usual), (el) => el.child(tile("sheet-agent", agentIcon, usual.name.replace(/ Code$/, ""), Boolean(picked), () => choose(usual.key), null, () => this.start(usual))))
          .child(tile("sheet-all", svg("mods/workspace-chrome/layers.svg").size(24).text_color(t.foreground), "See all", false, menu, installed.length > 1 ? installed.length : null)))
        .when(claude, (el) => el.child(v_flex().gap(7)
          .when(this.team || how.team, (el) => el.child(account))
          .child(asks)
          .child(div().truncate().px(2).font_family("JetBrains Mono").text_size(10.5).text_color(how.skip ? t.working : t.dim).child(command))))
        .child(go));
  }
}
