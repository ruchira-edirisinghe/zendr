// The overview: everything you have running, as cards over the whole window. Pick one or
// several (they fill blue) and the panel on the right says what each is up to, answers the
// ones that wait for you, and writes to all of them at once. Double-click or Enter goes there.
// Its last tab is Settings: the app's own page, laid over this one with the same tabs.
// Opened by Zendr's mark in the sidebar and review-tabs.overview (keys.json); Esc closes it.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { props, closeOverlay, openOverlay, run, theme, spaces, panes, agents, shared, setShared, settings, hc, exec, appHome, readTextFile, home } from "herdr";
import { shellTitle, CARD, CONTROL, card, row, tile, pic, fact, state, since, textTabs, well, primary, iconButton, heading, sheet, empty, boneRows, hue, arrive, feature, replyChips } from "./ui.js";

const PANEL = 430, MIN_CARD = 218, GAP = 16, CARD_H = 136;
const FILTERS = [["all", "Everything"], ["blocked", "Needs you"], ["working", "Working"], ["done", "Done"], ["idle", "Idle"], ["shell", "Terminals"]];
const RANK = { blocked: 0, done: 1, working: 2, idle: 3 };

const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]️?(?=\s)|(?!(?:\p{Emoji}️|[#*]⃣))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();
// What a terminal is called: the name you gave, else its agent's live title, else its program.
function nameOf(p, tab, alone) {
  if (p.name) return p.name;
  if (tab?.named && alone && tab.name !== p.program?.name) return tab.name;
  const live = clean(p.title), path = /^[~/]|^[A-Za-z]:\\/.test((p.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  if (live && live !== p.terminal && !path && !(p.program?.agent && shellTitle(live)) && !live.includes("@") && live !== p.program?.name) return live;
  return p.program?.name || "Terminal";
}
const last = (path) => (path ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();

export default class Overview extends View {
  init(_props, cx) {
    setShared("overview.open", { id: props()?.overlay });
    this.view = props()?.view ?? "sessions";
    this.filter = "all";
    this.picked = null; // addresses; null until something is picked: then it's where you are
    this.query = "";
    this.width = 0;
    this.setups = null;
    this.note = null;
    this.git = {};
    this.find = InputState.new({ placeholder: "Find a session, agent or project" });
    this.find.on("change", (_e, cx) => { this.query = this.find.value().trim().toLowerCase(); cx.notify(); });
    this.find.on("focus", (_e, cx) => { this.finding = true; cx.notify(); });
    this.find.on("blur", (_e, cx) => { this.finding = false; cx.notify(); });
    this.find.on("submit", (_e, cx) => this.enter(cx));
    this.say = InputState.new({ placeholder: "Write a message" });
    this.say.on("change", (_e, cx) => { this.text = this.say.value(); cx.notify(); });
    this.say.on("focus", (_e, cx) => { this.saying = true; cx.notify(); });
    this.say.on("blur", (_e, cx) => { this.saying = false; cx.notify(); });
    this.say.on("submit", (_e, cx) => this.send(cx));
    this.handle = cx.focus_handle();
    this.find.focus();
    cx.timer.after(250, () => this.find.focus());
    cx.timer.every(30000, (cx) => cx.notify()); // "5m" keeps moving.
    cx.spawn(async (cx) => {
      try { const l = JSON.parse((await readTextFile(`${appHome()}/launch.json`)) ?? "[]"); this.setups = Array.isArray(l) ? l : []; } catch { this.setups = []; }
      cx.notify();
    });
    this.readGit(cx);
  }

  async close() { setShared("overview.open", null); }
  // The tabs before Settings.
  tabs() {
    return [{ id: "sessions", label: "Sessions" }, { id: "agents", label: "Agents" }, { id: "projects", label: "Projects" },
      ...(feature("launch_configs") ? [{ id: "setups", label: "Setups" }] : [])];
  }
  // Settings is the app's, so it opens over this screen. It says which tab was picked there,
  // or that it was closed: then this closes too.
  show(id) {
    if (id !== "settings") { this.view = id; return; }
    this.back = Date.now();
    run("app.settings", { full: true, tabs: this.tabs() });
  }
  returned(cx) {
    const said = shared("settings.tab");
    if (!this.back || !said?.at || said.at < this.back) return;
    this.back = null;
    if (said.id) { this.view = said.id; cx.timer.after(1, () => this.handle.focus()); } else cx.timer.after(1, () => this.leave());
  }
  leave() { closeOverlay(props()?.overlay); }

  // Each project's branch and what isn't committed there.
  async readGit(cx) {
    for (const s of spaces()) {
      const cwd = panes().find((p) => (s.tabs ?? []).some((c) => c.id === p.tab) && p.cwd)?.cwd || s.folder;
      if (!cwd) { this.git[s.id] = null; continue; }
      const ask = (args) => exec("git", ["--no-optional-locks", ...args], { cwd, on: s.machine, timeout: 8000 }).catch(() => null);
      const [b, d] = await Promise.all([ask(["symbolic-ref", "--short", "-q", "HEAD"]), ask(["diff", "HEAD", "--shortstat"])]);
      const n = (re) => Number(re.exec(d?.stdout ?? "")?.[1] ?? 0);
      this.git[s.id] = b?.code === 0 ? { branch: b.stdout.trim(), files: n(/(\d+) files? changed/), add: n(/(\d+) insertion/), del: n(/(\d+) deletion/) } : null;
      cx.notify();
    }
  }

  // Every running terminal, those waiting for you first.
  sessions() {
    const all = panes().filter((p) => p.terminal), agent = new Map(agents().map((a) => [a.address, a])), summaries = shared("agents.summaries") ?? {};
    const own = {};
    for (const p of all) own[p.tab] = (own[p.tab] ?? 0) + 1;
    return spaces().flatMap((s) => (s.tabs ?? []).flatMap((tab) => all.filter((p) => p.tab === tab.id).map((p) => {
      const a = agent.get(p.terminal), status = a?.status ?? null;
      return { id: p.terminal, pane: p.pane, tab, space: s, p, status, agent: Boolean(a || p.program?.agent), name: nameOf(p, tab, own[p.tab] === 1),
        here: Boolean(p.focused), said: summaries[p.terminal] ?? null, at: tab.changed_at ?? null, folder: last(p.cwd || s.folder) };
    }))).map((x, i) => ({ ...x, i })).sort((x, y) => (RANK[x.status] ?? 4) - (RANK[y.status] ?? 4) || x.i - y.i);
  }

  matches(x) {
    if (this.view === "agents" && !x.agent) return false;
    if (this.filter === "shell" ? x.agent : this.filter !== "all" && x.status !== this.filter) return false;
    return !this.query || [x.name, x.space.name, x.folder, x.p.program?.name, x.said].some((s) => (s ?? "").toLowerCase().includes(this.query));
  }

  go(x) {
    this.leave();
    run("space.select", { id: x.space.id });
    run("tab.select", { id: x.tab.id });
    run("pane.focus", { pane: x.pane });
  }

  toggle(x) {
    const now = this.picked ?? new Set();
    now.has(x.id) ? now.delete(x.id) : now.add(x.id);
    this.picked = new Set(now);
    this.note = null;
  }

  // Enter in the search field: the first match.
  enter(cx) {
    if (this.view === "projects") {
      const s = spaces().find((w) => !this.query || w.name.toLowerCase().includes(this.query));
      if (s) { this.leave(); run("space.select", { id: s.id }); }
      return;
    }
    const chosen = this.sessions().filter((x) => (this.query ? this.matches(x) : this.picked?.has(x.id) ?? x.here));
    if (chosen[0]) this.go(chosen[0]);
    cx.notify();
  }

  // The message, into each picked session with Enter. herdr-core holds it back from one that is
  // asking a question (it would answer it).
  async send(cx) {
    const text = this.say.value().trim(), to = this.chosen;
    if (!text || !to?.length || this.sending) return;
    this.sending = true; this.note = null; cx.notify();
    const missed = [];
    for (const x of to) {
      const r = await hc(["send", x.id, text]).catch(() => null);
      if (r?.code !== 0) missed.push(x.name);
    }
    this.sending = false;
    if (missed.length < to.length) { this.say.set_value(""); this.text = ""; }
    this.note = missed.length ? { bad: true, text: `Not sent to ${missed.join(", ")}: it's waiting for an answer.` } : { text: `Sent to ${to.length === 1 ? to[0].name : `${to.length} sessions`}.` };
    cx.notify();
  }

  // The picked ones beside the first, in its tab.
  together(list) {
    const [first, ...rest] = list;
    this.go(first);
    for (const x of rest) {
      if (x.tab.id === first.tab.id) continue;
      run("terminal.park", { terminal: x.id });
      run("terminal.keep", { terminal: x.id, place: "right" });
    }
  }

  // Session cards, as many to a line as fit.
  grid(items, make) {
    const room = this.width || 900, cols = Math.max(1, Math.floor((room + GAP) / (MIN_CARD + GAP)));
    const wide = Math.floor((room - GAP * (cols - 1)) / cols);
    const rows = [];
    for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));
    return v_flex().gap(GAP).children(rows.map((r, n) => h_flex().gap(GAP).children(r.map((x, k) => arrive(make(x).w(wide).flex_none(), n * cols + k)))));
  }

  sessionCard(t, x) {
    const on = this.on.has(x.id), tint = hue((shared("agent.colors") ?? {})[x.id]);
    const ink = on ? t.accent_foreground : t.foreground, soft = on ? t.accent_foreground + "b0" : t.muted;
    return card(t, `ov-${x.id}`, on).role("button").aria_selected(on).h(CARD_H).p(18)
      .tooltip("Click to pick it, double-click to go there")
      .on_click((e, cx) => { if (e.click_count === 2) this.go(x); else { this.toggle(x); cx.notify(); } })
      .child(v_flex().relative().flex_1().min_h(0).justify_between()
        .child(h_flex().gap(10).items_start()
          .child(v_flex().flex_1().min_w(0).gap(3)
            .child(div().truncate().text_size(15).font_semibold().text_color(ink).child(x.name))
            .child(div().truncate().text_size(12.5).text_color(soft).child(x.said ?? x.folder)))
          .when(Boolean(tint), (el) => el.child(div().mt(5).size(9).flex_none().rounded(3).bg(tint))))
        .child(h_flex().items_center().gap(8)
          .child(div().flex_1().min_w(0).child(on || !x.status || x.status === "idle"
            ? div().truncate().text_size(12.5).text_color(soft).child(x.status === "blocked" ? "Needs you" : x.status === "working" ? "Working" : x.status === "done" ? "Done" : x.at ? `${since(x.at)}${since(x.at) === "now" ? "" : " ago"}` : "Ready")
            : state(t, x.status, 12.5)))
          .child(div().max_w(130).truncate().text_size(14).font_semibold().text_color(ink).child(x.space.name))));
  }

  projectCard(t, s) {
    const g = this.git[s.id], n = (s.tabs ?? []).length;
    const color = hue((shared("space.colors") ?? {})[s.id]) ?? "#22a99a";
    return card(t, `ov-p-${s.id}`, false).role("button").h(CARD_H).p(18).tooltip("Go to it")
      .on_click(() => { this.leave(); run("space.select", { id: s.id }); })
      .child(v_flex().relative().flex_1().min_h(0).justify_between()
        .child(h_flex().gap(12).items_center()
          .child(tile(t, div().text_size(15).font_bold().text_color("#ffffff").child((shared("space.icons") ?? {})[s.id] ?? [...s.name][0]?.toUpperCase() ?? "?"), 34, color))
          .child(v_flex().flex_1().min_w(0).child(div().truncate().text_size(15).font_semibold().child(s.name)).child(div().truncate().text_size(12.5).text_color(t.muted).child(s.machine ?? last(s.folder)))))
        .child(h_flex().items_center().gap(8)
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.muted).child(g ? `${g.branch}${g.files ? `, ${g.files} changed` : ""}` : `${n} session${n === 1 ? "" : "s"}`))
          .child(s.status && s.status !== "idle" ? state(t, s.status, 12.5) : div().text_size(14).font_semibold().child(String(n)))));
  }

  setupCard(t, s) {
    const n = s.spaces?.length ?? 0, k = (s.spaces ?? []).reduce((m, x) => m + (x.tabs?.length ?? 0), 0);
    return card(t, `ov-s-${s.name}`, false).role("button").h(CARD_H).p(18).tooltip("Open all of it")
      .on_click(() => { this.leave(); openOverlay({ mod: "launch", kind: "dialog", width: 560, height: 500, props: { open: s.name } }); })
      .child(v_flex().relative().flex_1().min_h(0).justify_between()
        .child(v_flex().gap(3).child(div().truncate().text_size(15).font_semibold().child(s.name)).child(div().truncate().text_size(12.5).text_color(t.muted).child((s.spaces ?? []).map((x) => x.name).join(", "))))
        .child(h_flex().child(div().flex_1().text_size(12.5).text_color(t.muted).child(`${n} project${n === 1 ? "" : "s"}`)).child(div().text_size(14).font_semibold().child(`${k} tab${k === 1 ? "" : "s"}`))));
  }

  // A picked session on the right. The first is open: what it says, its branch and changes,
  // and the answers it waits for.
  chosenCard(t, x, open) {
    const g = this.git[x.space.id], replies = x.status === "blocked" ? (shared("agents.answers") ?? {})[x.id] ?? [] : [];
    const tint = hue((shared("agent.colors") ?? {})[x.id]);
    return row(t, `ov-c-${x.id}`, open).p(18).gap(14).cursor_pointer().tooltip("Go to it").on_click(() => this.go(x))
      .child(h_flex().gap(16).items_center()
        .child(tile(t, pic(t, x.p.program, 22), 46, tint ? tint + "40" : t.canvas))
        .child(v_flex().flex_1().min_w(0).gap(3)
          .child(div().truncate().text_size(16).font_semibold().text_color(t.foreground).child(x.name))
          .child(div().truncate().text_size(13).text_color(t.muted).child(`${x.p.program?.name ?? "Terminal"} in ${x.space.name}`)))
        .child(state(t, x.status, 13) ?? div().text_size(13).text_color(t.dim).child("Ready")))
      .when(open && Boolean(x.said), (el) => el.child(div().text_size(13).line_height("19px").text_color(x.status === "blocked" ? t.blocked : t.foreground).child(x.said.length > 160 ? x.said.slice(0, 159) + "…" : x.said)))
      .when(open, (el) => el.child(v_flex().gap(9)
        .child(fact(t, "Folder", x.folder || "—"))
        .when(Boolean(g?.branch), (e) => e.child(fact(t, "Branch", g.branch)))
        .when(Boolean(g?.files), (e) => e.child(fact(t, "Changes", h_flex().gap(7).child(div().text_color(t.done).child(`+${g.add}`)).child(div().text_color(t.blocked).child(`−${g.del}`)).child(div().text_color(t.foreground).child(`${g.files} file${g.files === 1 ? "" : "s"}`)))))))
      .when(replies.length > 0, (el) => el.child(replyChips(t, `ov-a-${x.id}`, replies, (id) => { hc(["keys", x.id, id]).catch(() => {}); }, 38)));
  }

  panel(t) {
    const list = this.chosen, many = list.length > 1;
    const action = (id, icon, label, fn, off = false) => v_flex().id(id).role("button").flex_1().min_w(0).h(84).gap(9).items_center().justify_center().rounded(CARD - 2).border_1().border_color(t.input.slice(0, 7) + "99")
      .text_color(off ? t.dim : t.foreground).when(!off, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => { fn(cx); cx.notify(); }))
      .child(svg(icon).size(23)).child(div().text_size(12.5).font_semibold().child(label));
    return v_flex().w(PANEL).flex_none().h_full().min_h(0).pt(24).gap(16)
      .child(h_flex().px(2).items_center().child(div().flex_1().child(heading(t, many ? `${list.length} sessions` : "Session", 22)))
        .when(Boolean(this.picked?.size), (el) => el.child(div().id("ov-none").cursor_pointer().text_size(13).font_semibold().text_color(t.muted).hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.picked = null; cx.notify(); }).child("Clear"))))
      .child(v_flex().id("ov-chosen").flex_1().min_h(0).gap(9).overflow_y_scroll()
        .children(list.map((x, i) => this.chosenCard(t, x, i === 0)))
        .when(!list.length, (el) => el.child(empty(t, "mods/workspace-chrome/layers.svg", "Nothing picked", "Pick a card to see what it's doing. Pick several to write to all of them."))))
      .child(sheet(t, "ov-sheet").p(20).gap(14)
        .child(h_flex().items_center().gap(12)
          .child(v_flex().flex_1().min_w(0).gap(2).child(div().text_size(15).font_semibold().child(many ? "Write to all of them" : "Write to it"))
            .child(div().text_size(12.5).text_color(this.note ? (this.note.bad ? t.blocked : t.done) : t.muted).child(this.note?.text ?? (list.some((x) => !x.agent) ? "Terminals run it as a command" : "Sent with Enter")))))
        .child(well(t, "ov-say", this.say, { icon: null, focused: this.saying, height: 46, size: 14 }))
        .child(h_flex().gap(9)
          .child(action("ov-side", "mods/workspace-chrome/panel-right.svg", "Side by side", () => this.together(list), !many))
          .when(feature("session_colors"), (el) => el.child(action("ov-colour", "mods/session-color/palette.svg", "Colour", () => openOverlay({ mod: "session-color", kind: "popup", width: 280, props: { kind: "agent", id: list[0].id, name: list[0].name } }), !list.length)))
          .child(action("ov-end", "mods/workspace-chrome/x.svg", many ? "End all" : "End", (cx) => {
            // Asked once: the second press ends them.
            if (this.ending !== this.key) { this.ending = this.key; this.note = { bad: true, text: `Press End again to stop ${many ? `these ${list.length}` : list[0].name}.` }; return; }
            for (const x of list) run("terminal.kill", { terminal: x.id });
            this.ending = null; this.picked = null; this.note = null;
          }, !list.length)))
        .child(primary(t, "ov-send", (this.text ?? "").trim() ? `Send to ${many ? `${list.length} sessions` : list[0]?.name ?? "it"}` : list.length ? `Open ${list[0].name}` : "Open",
          (cx) => ((this.text ?? "").trim() ? this.send(cx) : this.go(list[0])), { height: 48, off: !list.length, busy: this.sending })));
  }

  render(cx) {
    this.returned(cx);
    const t = theme(), all = this.sessions(), sp = spaces().filter((s) => s.name !== "~");
    const live = new Set(all.map((x) => x.id));
    if (this.picked) for (const id of [...this.picked]) if (!live.has(id)) this.picked.delete(id);
    this.on = this.picked ?? new Set(all.filter((x) => x.here).map((x) => x.id));
    this.chosen = all.filter((x) => this.on.has(x.id));
    this.key = [...this.on].sort().join();
    const wide = !this.total || this.total > 1040, shown = all.filter((x) => this.matches(x));
    const cards = this.view === "projects" ? sp.filter((s) => !this.query || s.name.toLowerCase().includes(this.query)) : this.view === "setups" ? (this.setups ?? []).filter((s) => !this.query || s.name.toLowerCase().includes(this.query)) : shown;
    const label = FILTERS.find(([id]) => id === this.filter)[1];
    const pickable = this.view === "sessions" || this.view === "agents";
    return div().id("overview").track_focus(this.handle).size_full().flex().flex_row().gap(32).pl(28).pr(28).bg(t.canvas).text_color(t.foreground).text_size(14)
      .enter("opacity", { duration: 180 })
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); if (this.menu) { this.menu = false; cx.notify(); } })
      .on_size_change((s, cx) => { const w = s.width / (settings().zoom || 1); if (Math.abs(w - (this.total ?? 0)) > 1) { this.total = w; cx.notify(); } })
      .on_key_down((e, cx) => {
        if (e.key === "escape") { if (this.menu) { this.menu = false; cx.notify(); } else this.leave(); cx.stop_propagation(); }
      })
      .child(v_flex().flex_1().min_w(0).h_full().min_h(0).pt(20).gap(22)
        .child(h_flex().flex_none().child(iconButton(t, "ov-close", "mods/workspace-chrome/x.svg", "Close (Esc)", () => this.leave(), { size: 38, glyph: 24 }).ml(-8)))
        .child(textTabs(t, "ov-view", [...this.tabs(), { id: "settings", label: "Settings" }], this.view, (id) => this.show(id), 26, 40))
        .child(h_flex().relative().gap(16).items_center()
          .child(div().flex_1().min_w(0).child(well(t, "ov-find", this.find, { focused: this.finding, height: 48, size: 14.5 })))
          .when(pickable, (el) => el.child(h_flex().id("ov-filter").role("button").relative().w(200).h(48).px(16).items_center().rounded(CONTROL).border_1().border_color(this.menu ? t.accent : t.input).cursor_pointer().hover((s) => s.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { this.menu = !this.menu; cx.notify(); })
            .child(div().flex_1().text_size(14).font_medium().child(label)).child(svg("mods/workspace-chrome/chevron-down.svg").size(15).text_color(t.muted)))))
        .child(div().flex_1().min_h(0).relative()
          .child(v_flex().id(`ov-grid-${this.view}`).size_full().overflow_y_scroll().pb(24)
            .on_size_change((s, cx) => { const w = s.width / (settings().zoom || 1); if (Math.abs(w - this.width) > 1) { this.width = w; cx.notify(); } })
            .child(this.view === "setups" && this.setups === null ? boneRows(t, "ov-bones", 3, { tiles: false, height: 90 })
              : this.grid(cards, (x) => (this.view === "projects" ? this.projectCard(t, x) : this.view === "setups" ? this.setupCard(t, x) : this.sessionCard(t, x))))
            .when(!cards.length && (this.view !== "setups" || this.setups !== null), (el) => el.child(this.query || this.filter !== "all"
              ? empty(t, "mods/workspace-chrome/search.svg", "Nothing matches", "Try fewer words, or show everything.")
              : this.view === "setups" ? empty(t, "mods/launch/rocket.svg", "No setups yet", "Save the projects and tabs you have open, then open them all again with one click.",
                  primary(t, "ov-setup", "Save what's open", () => { this.leave(); run("review-tabs.launch"); }, { height: 40 }))
              : empty(t, "mods/workspace-chrome/terminal.svg", "Nothing running", "Start a terminal or an agent and it shows up here.",
                  primary(t, "ov-new", "New project", () => { this.leave(); run("space.new"); }, { height: 40 })))))
          // The filter's choices drop over the cards.
          .when(Boolean(this.menu), (el) => el.child(v_flex().id("ov-menu").absolute().top(-16).right(0).w(200).p(6).gap(2).rounded(CARD).bg(t.popover).border_1().border_color(t.border).shadow_lg()
            .enter("opacity", 140)
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .children(FILTERS.map(([id, name]) => h_flex().id(`ov-f-${id}`).h(36).px(10).items_center().rounded(9).cursor_pointer().bg(id === this.filter ? t.selected : "#00000000").hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => { this.filter = id; this.menu = false; cx.notify(); })
              .child(div().flex_1().child(name)).child(div().text_size(12.5).text_color(t.dim).child(String(all.filter((x) => (id === "all" ? true : id === "shell" ? !x.agent : x.status === id)).length)))))))))
      .when(wide && pickable, (el) => el.child(this.panel(t)));
  }
}
