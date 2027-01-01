// The session hub: the coordinator and every agent at a glance, what each is doing, the
// messages between them (Claude Code's session-bridge mod), and a box to message any of
// them as you. A right-side panel of the main-review layout.
//
// Who is on the bridge and what they said comes from review-tabs (chat.js), which reads the
// bridge's folder for the hub and the phone. The hub sends by writing a message into a
// session's inbox (ui.js bridgeSend), which its bridge picks up within 2 seconds.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, ScrollHandle } from "gpui-base";
import { agents, terminals, run, readTextFile, writeTextFile, appHome, panes, spaces, setShared, theme, shared, window, openOverlay, hc } from "herdr";
import { textTabs, hue, shellTitle, feature, row, tile, pic, chips, state, well, primary, outline, iconButton, panelHead, sheet, boneRows, empty, arrive, replyChips, toggle, repliesOf, giveAnswer, replyTone, bridgeSend, ME } from "./ui.js";

const COORDINATOR = "coordinator";

// A session's colour (mods/session-color): its own, else its space's.
function sessionColor(address, space) {
  if (!feature("session_colors")) return null;
  return hue((address && (shared("agent.colors") ?? {})[address]) || (space && (shared("space.colors") ?? {})[space]));
}

const slash = (p) => (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const isCoordinator = (p) => p?.role === COORDINATOR || p?.name === COORDINATOR;

// A WhatsApp look for what they say to each other: yours and the coordinator's on the right in
// green, everyone else's on the left, on a ground of their own.
const CHAT = { dark: { ground: "#0b141a", mine: "#005c4b", theirs: "#202c33", ink: "#e9edef", soft: "#a3b3bb", day: "#182229" }, light: { ground: "#efeae2", mine: "#d9fdd3", theirs: "#ffffff", ink: "#111b21", soft: "#5d6b73", day: "#ffffff" } };
const KINDS = { question: "Question", "review-request": "Review request", status: "Status", handoff: "Handoff", reply: "Reply" };
const NAME_HUES = { dark: ["#53bdeb", "#e5a36f", "#c49bf2", "#f093b4", "#7fd68c", "#e6c35c"], light: ["#02719c", "#a5501a", "#7340b8", "#b02a5f", "#1d7a37", "#7f6000"] };
const nameHue = (name, dark) => { let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return NAME_HUES[dark ? "dark" : "light"][h % 6]; };
const clock = (at) => { const d = new Date(at); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
function day(at) {
  const d = new Date(at), now = new Date(), days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : `${d.getDate()} ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.getMonth()]}`;
}
const light = (t) => { const n = parseInt(String(t.chrome ?? t.background).slice(1, 7), 16); return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 140; };

export default class Hub extends View {
  init(_props, cx) {
    this.view = "agents"; // or "chat"
    this.who = null; // whose chat: everyone's
    this.scroll = ScrollHandle.new();
    this.later = (ms, fn) => cx.timer.after(ms, (cx) => { fn(); cx.notify(); }); // once it has been laid out
    this.to = COORDINATOR;
    this.error = null;
    this.hint("Message the coordinator…");
  }

  // Who is on the bridge now. `bridge`: false when its mod isn't installed.
  get peers() { return shared("bridge.peers") ?? []; }
  get bridge() { return shared("bridge.there") ?? null; }
  get feed() { return shared("bridge.chat") ?? []; }

  async send(cx) {
    const body = this.input.value().trim();
    if (!body) return;
    const names = this.to === "*" ? this.peers.map(p => p.name) : [this.to];
    if (!names.length) { this.error = "No session is on the bridge to send to."; cx.notify(); return; }
    try {
      // A coordinator that isn't on the bridge is told in its terminal.
      const own = this.to === COORDINATOR && !this.peers.some(isCoordinator) ? this.coordinator() : null;
      if (own) { const r = await hc(["send", own, body]); if (r.code !== 0) throw new Error("it's waiting for an answer. Give that first."); }
      else await bridgeSend(names, body);
      this.input.set_value("");
      this.error = null;
      if (!own) { this.view = "chat"; this.who = this.who && names.includes(this.who) ? this.who : null; }
    } catch (e) { this.error = `Couldn't send: ${e}`; }
    cx.notify();
  }

  // The coordinator starts with Zendr and runs behind the hub, or not (settings.json).
  async keepOn(on, cx) {
    const file = `${appHome()}/settings.json`, raw = await readTextFile(file).catch(() => null);
    try {
      const s = JSON.parse(raw ?? "{}");
      s.features = { ...(s.features ?? {}) };
      if (on) s.features.coordinator_always = true; else delete s.features.coordinator_always;
      await writeTextFile(file, JSON.stringify(s, null, 2) + "\n", raw);
      setShared("zendr.features", s.features);
    } catch (e) { this.error = `Couldn't change that: ${e?.message ?? e}`; }
    cx.notify();
  }

  // The coordinator's terminal in the work area, and back to where you were from it.
  openLead(address, cx) {
    const here = spaces().find((s) => s.active), own = shared("coordinator")?.space;
    this.to = COORDINATOR;
    this.hint("Message the coordinator…");
    if (here?.id === own) { const back = this.before(); if (back) run("space.select", { id: back.id }); }
    else { this.from = here?.id ?? null; this.show(address); }
    cx?.notify();
  }

  // The space you were in before its terminal.
  before() { const own = shared("coordinator")?.space; return spaces().find((s) => s.id === this.from) ?? spaces().find((s) => s.id !== own) ?? null; }

  async answer(address, id, cx) {
    this.giving = id; this.error = null; cx.notify();
    try { if (!await giveAnswer(address, id)) this.error = "That question changed. Look at it again."; }
    catch (e) { this.error = `Couldn't answer: ${e}`; }
    this.giving = null; cx.notify();
  }

  // How the coordinator runs Claude Code, asked before it first starts: whose account, then
  // whether it asks before it acts. Then it starts.
  setup(t) {
    const now = shared("coordinator.launch"), teams = shared("claude.team_here") !== false, step = teams ? this.step ?? 1 : 2;
    const team = teams ? this.team ?? now?.team ?? false : false;
    const choice = (id, icon, tone, label, about, on, fn) => h_flex().id(id).role("button").w_full().p(11).gap(11).items_center().rounded(12).border_1().border_color(on ? tone : tone + "5c").bg(tone + (on ? "2e" : "14")).cursor_pointer().hover((s) => s.bg(tone + "3a"))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); fn(cx); cx.notify(); })
      .child(tile(t, svg(icon).size(17).text_color(tone), 34, tone + "26"))
      .child(v_flex().flex_1().min_w(0).gap(2).child(div().text_size(13.5).font_semibold().text_color(t.foreground).child(label)).child(div().text_size(12).line_height("16px").text_color(t.muted).child(about)));
    const finish = (skip) => {
      setShared("coordinator.launch", { team, skip });
      this.step = null; this.team = null; this.changing = false; this.to = COORDINATOR;
      run("review-tabs.coordinator");
    };
    const cancel = now ? outline(t, "hub-setup-cancel", "Cancel", () => { this.changing = false; this.step = null; this.team = null; }, { height: 32 }) : null;
    return row(t, "hub-setup").p(14).gap(12).border_color(t.accent + "99")
      .child(h_flex().gap(11).items_center().child(tile(t, svg("mods/hub/crown.svg").size(19).text_color(t.accent), 38, t.accent + "26"))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().text_size(14.5).font_semibold().child(step === 1 ? "How do you run Claude Code?" : "Should it ask before it acts?"))
          .child(div().text_size(12).text_color(t.muted).child(teams ? `Setting up the coordinator, ${step} of 2` : "Setting up the coordinator"))))
      .when(step === 1, (el) => el.child(v_flex().gap(8)
        .child(choice("hub-setup-team", "mods/hub/users.svg", "#8b7cf6", "TeamClaude", "Your team's account (tclaude)", now?.team === true, () => { this.team = true; this.step = 2; }))
        .child(choice("hub-setup-own", "mods/hub/terminal.svg", t.accent, "Claude", "Your own account (claude)", now?.team === false, () => { this.team = false; this.step = 2; })))
        .when(Boolean(cancel), (x) => x.child(cancel)))
      .when(step === 2, (el) => el.child(v_flex().gap(8)
        .child(choice("hub-setup-ask", "mods/start-sheet/shield.svg", t.done, "Asks first", "You allow each change or command, here at the top", now?.skip === false, () => finish(false)))
        .child(choice("hub-setup-skip", "mods/start-sheet/zap.svg", t.working, "Skip asking", "It acts without asking (--dangerously-skip-permissions)", now?.skip === true, () => finish(true))))
        .when(teams || Boolean(cancel), (y) => y.child(h_flex().gap(8).when(teams, (x) => x.child(outline(t, "hub-setup-back", "Back", () => { this.step = 1; }, { height: 32 }))).when(Boolean(cancel), (x) => x.child(cancel)))));
  }

  // The coordinator, always at the top: its name and state, what it asks with the answers, and
  // its terminal a click away.
  lead(t, r) {
    const own = shared("coordinator")?.space, open = Boolean(r.address) && spaces().find((s) => s.active)?.id === own;
    const ask = r.address ? (shared("agents.asks") ?? {})[r.address] : null, waits = r.status === "blocked", login = !waits && Boolean(ask?.login);
    const options = waits ? (ask?.options ?? repliesOf(r.address)) : [], tone = waits ? t.blocked : t.working;
    const answer = (o, i) => {
      const color = replyTone(t, o.text, i);
      return h_flex().id(`hub-lead-${o.id}`).role("button").w_full().min_h(38).px(13).py(8).items_center().rounded(10).border_1().cursor_pointer()
        .bg(color + "24").border_color(color + "5c").text_color(color).hover((s) => s.bg(color + "40"))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); if (!this.giving) this.answer(r.address, o.id, cx); })
        .child(div().flex_1().min_w(0).text_size(13).line_height("18px").font_semibold().child(this.giving === o.id ? "Answering…" : o.text));
    };
    return row(t, "hub-lead", open).p(13).gap(11)
      .when(Boolean(r.address), (el) => el.cursor_pointer().tooltip(open ? "Its terminal is open" : "Open its terminal").on_click((_e, cx) => { if (!open) this.openLead(r.address, cx); }))
      .when((waits || login) && !open, (el) => el.border_color(tone + "b0"))
      .child(h_flex().gap(11).items_center()
        .child(tile(t, svg("mods/hub/crown.svg").size(19).text_color(waits ? tone : t.foreground), 38, waits ? tone + "26" : r.tint ? r.tint + "40" : t.canvas))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().truncate().text_size(14.5).font_semibold().text_color(t.foreground).child("Coordinator"))
          .child(div().truncate().text_size(12).text_color(waits || login ? tone : t.muted).child(waits ? "Needs your answer" : login ? "Not signed in" : r.summary ?? (r.peer ? "Plans work for your other agents" : "Not on the bridge yet"))))
        .when(!waits && !login, (el) => el.child(state(t, r.status, 11.5) ?? div())))
      .when(waits && Boolean(ask?.title), (el) => el.child(v_flex().p(11).gap(5).rounded(10).bg(t.canvas)
        .child(div().text_size(13).line_height("18px").font_semibold().text_color(t.foreground).child(ask.title))
        .children((ask.lines ?? []).slice(0, 7).map((l) => div().truncate().text_size(12).line_height("17px").text_color(t.muted).child(l)))))
      .when(options.length > 0, (el) => el.child(v_flex().gap(6).children(options.map(answer))))
      .when(login, (el) => el.child(div().text_size(12.5).line_height("18px").text_color(t.muted).child("Claude Code is signed out here, so it can't work yet."))
        .child(primary(t, "hub-lead-login", "Sign in", (cx) => { if (!open) this.openLead(r.address, cx); hc(["send", r.address, "/login"]).catch(() => {}); }, { height: 38 })))
      .when(Boolean(r.address), (el) => el.child(outline(t, "hub-lead-open", open ? `Back to ${this.before()?.name ?? "your work"}` : "Open its terminal", (cx) => this.openLead(r.address, cx), { height: 36, icon: open ? null : "mods/hub/terminal.svg" })))
      .when(Boolean(shared("coordinator.launch")), (el) => { const how = shared("coordinator.launch"); return el.child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(`${how.team ? "TeamClaude" : "Claude"}, ${how.skip ? "never asks" : "asks first"}`))
        .child(div().id("hub-lead-change").role("button").flex_none().px(8).py(4).rounded(8).text_size(12).font_semibold().text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Run it another way. It starts over.").on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.changing = true; this.step = null; cx.notify(); }).child("Change"))); });
  }

  // Shows an agent's terminal: its space, then its pane.
  show(address) {
    const term = terminals().find(t => t.address === address);
    const space = term?.labels?.["herdr.space"] ?? agents().find(a => a.address === address)?.space;
    if (space) run("space.select", { id: space });
    run("pane.focus", { terminal: address });
  }

  // Everyone the hub lists: Zendr's agents, each with its bridge name if it has one, then
  // bridge sessions that run outside Zendr.
  people() {
    const list = agents(), summaries = shared("agents.summaries") ?? {};
    const byTerminal = new Map(this.peers.filter(p => p.terminal).map(p => [p.terminal, p]));
    // A session goes by the name its tab was given, when its program hasn't said what it's on.
    const tabs = new Map(spaces().flatMap(s => s.tabs ?? []).map(tab => [tab.id, tab])), tabOf = new Map(panes().map(p => [p.terminal, tabs.get(p.tab)]));
    const rows = list.map(a => {
      const peer = byTerminal.get(a.address), said = (a.title ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").trim(), tab = tabOf.get(a.address);
      return { key: a.address, address: a.address, peer, tint: sessionColor(a.address, a.space), focused: a.focused, name: peer?.name ?? a.space_name ?? a.title, role: peer?.role,
        space: a.space_name, status: a.status, title: said && !shellTitle(said) ? said : tab?.named ? tab.name : "",
        summary: summaries[a.address] ?? null, app: a.program?.name, program: a.program };
    });
    const shown = new Set(rows.filter(r => r.peer).map(r => r.peer.id));
    for (const p of this.peers) if (!shown.has(p.id)) rows.push({ key: p.id, peer: p, name: p.name, role: p.role, space: slash(p.cwd).split("/").pop(), status: null, title: "", summary: null });
    return rows;
  }

  // An agent: its program, name and state, what it's on, and the answers it waits for.
  card(t, r, i = 0) {
    const title = r.title && r.title !== r.app && r.title !== r.name ? r.title : null;
    const selected = r.peer && this.to === r.peer.name;
    const replies = r.status === "blocked" ? repliesOf(r.address) : [];
    return arrive(row(t, `hub-${r.key}`, Boolean(r.focused)).p(12).gap(10).when(Boolean(r.address), el => el.cursor_pointer())
      .when(r.status === "blocked" && !r.focused, el => el.border_color(t.blocked + "99"))
      .when(Boolean(r.address), el => el.on_mouse_down("right", (_e, cx) => { cx.stop_propagation();
        openOverlay({ mod: "session-color", kind: "popup", width: 280, props: { kind: "agent", id: r.address, name: r.name } }); }))
      .tooltip(r.address ? "Show this agent's terminal" : "Runs outside Zendr")
      .on_click(() => { if (r.address) this.show(r.address); })
      .child(h_flex().gap(11).items_center()
        .child(tile(t, pic(t, r.program, 19), 38, r.tint ? r.tint + "40" : t.canvas))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(t.foreground).child(title ?? r.name ?? "Agent"))
            .child(state(t, r.status, 11.5) ?? div().flex_none().text_size(11.5).text_color(t.dim).child("Elsewhere")))
          .child(div().truncate().text_size(12).text_color(t.muted)
            .child([title ? r.name : null, r.space !== r.name ? r.space : null, r.role && r.role !== "general" && r.role !== COORDINATOR ? r.role : null, r.peer ? null : "not on the bridge"].filter(Boolean).join(" · ") || r.app || "Agent"))))
      .when(Boolean(r.summary), el => el.child(div().truncate().text_size(12.5).text_color(r.status === "blocked" ? t.blocked : t.muted).child(r.summary)))
      .when(replies.length > 0, el => el.child(replyChips(t, `hub-answer-${r.key}`, replies, (id) => { giveAnswer(r.address, id).catch(() => {}); })))
      .when(Boolean(r.peer), el => el.child(h_flex()
        .child(outline(t, `hub-msg-${r.key}`, selected ? "Writing to it below" : "Message", () => this.target(r.peer.name), { height: 30, icon: "mods/hub/send.svg", tip: `Write to ${r.peer.name}` })))), i);
  }

  // The agent in the coordinator's space, whether or not the bridge knows it yet.
  coordinator() {
    const tabs = new Set((spaces().find((s) => s.id === shared("coordinator")?.space)?.tabs ?? []).map((x) => x.id));
    return panes().find((p) => tabs.has(p.tab) && p.program?.agent)?.terminal ?? null;
  }

  // An input keeps the hint it was made with, so another hint is another input, with what you wrote.
  hint(text) {
    if (this.hinted === text) return;
    const was = this.input;
    this.hinted = text;
    this.input = InputState.new({ placeholder: text, value: was?.value() ?? "" });
    this.input.on("submit", (_e, cx) => this.send(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    was?.release();
  }

  target(name) {
    this.to = name;
    this.hint(name === "*" ? "Message every agent…" : `Message ${name}…`);
    this.input.focus?.();
  }

  // What came since you last looked at the chat.
  unread() { const at = shared("hub.read") ?? 0; return this.view === "chat" ? 0 : this.feed.filter((m) => m.at > at && m.from !== ME.name).length; }
  look() { this.bottom = null; setShared("hub.read", Date.now()); }

  // What they say to each other, like a chat: yours and the coordinator's on the right, the
  // others' on the left. Whose: everyone's, or one session's.
  chat(t) {
    const dark = !light(t), c = CHAT[dark ? "dark" : "light"], feed = this.feed;
    const names = [...new Set(feed.flatMap((m) => [m.from, ...m.to]))].filter((n) => n !== ME.name);
    if (this.who && !names.includes(this.who)) this.who = null;
    const list = feed.filter((m) => !this.who || m.from === this.who || m.to.includes(this.who)).slice(-80);
    const last = `${this.who ?? ""}:${list.at(-1)?.id ?? ""}:${list.at(-1)?.text.length ?? 0}`;
    if (this.bottom !== last) { this.bottom = last; const end = list.length - 1; if (end >= 0) { this.scroll.scroll_to_item(end); this.later?.(60, () => this.scroll.scroll_to_item(end)); } if (list.length && (shared("hub.read") ?? 0) < list.at(-1).at) setShared("hub.read", Date.now()); }
    const pick = (id, label, hue) => h_flex().id(`hub-who-${id ?? "all"}`).role("button").h(30).px(11).gap(7).flex_none().items_center().rounded(15).cursor_pointer().text_size(12.5).font_semibold()
      .bg(this.who === id ? c.mine : c.day).text_color(this.who === id ? c.ink : c.soft).when(this.who !== id, (el) => el.hover((s) => s.bg(c.theirs)))
      .on_click((_e, cx) => { this.who = id; this.target(id ?? COORDINATOR); cx.notify(); })
      .when(Boolean(hue), (el) => el.child(div().size(8).rounded(4).flex_none().bg(hue))).child(label);
    const bubble = (m, i) => {
      const before = list[i - 1], right = m.from === ME.name || m.from === COORDINATOR, first = !before || before.from !== m.from || before.to.join() !== m.to.join() || day(before.at) !== day(m.at), hue = nameHue(m.from, dark);
      return v_flex().id(`hub-m-${m.id}`).w_full().flex_none().when(right, (el) => el.items_end()).when(!right, (el) => el.items_start()).mt(first ? 8 : 2).pb(i === list.length - 1 ? 12 : 0)
        .when(!before || day(before.at) !== day(m.at), (el) => el.child(h_flex().w_full().justify_center().py(8).child(div().px(11).py(5).rounded(8).bg(c.day).text_size(11.5).font_semibold().text_color(c.soft).child(day(m.at)))))
        .child(v_flex().max_w("88%").min_w(96).px(10).pt(7).pb(6).gap(3).rounded(10).when(first && right, (el) => el.rounded_tr(2)).when(first && !right, (el) => el.rounded_tl(2)).bg(right ? c.mine : c.theirs)
          .when(first, (el) => el.child(h_flex().gap(5).min_w(0).items_center().text_size(12).font_semibold()
            .child(div().flex_none().text_color(hue).child(m.from === ME.name ? "You" : m.from))
            .child(div().min_w(0).truncate().font_normal().text_color(c.soft).child(`to ${m.to.map((n) => (n === ME.name ? "you" : n)).join(", ")}`))))
          .when(Boolean(KINDS[m.kind]), (el) => el.child(h_flex().child(div().px(7).py(2).rounded(6).bg(hue + "2b").text_size(11).font_semibold().text_color(hue).child(KINDS[m.kind]))))
          .children(m.text.split(/\n{2,}/).filter((p) => p.trim()).map((p) => div().w_full().min_w(0).text_size(13).line_height("18px").text_color(c.ink).child(p.trim())))
          .child(h_flex().w_full().justify_end().text_size(10.5).text_color(c.soft).child(clock(m.at))));
    };
    return v_flex().flex_1().min_h(0).mx(4).mb(10).rounded(16).overflow_hidden().bg(c.ground)
      .when(names.length > 1, (el) => el.child(h_flex().id("hub-whos").flex_none().w_full().overflow_x_scroll().px(10).pt(10).pb(6).gap(6).child(pick(null, "Everyone")).children(names.map((n) => pick(n, n, nameHue(n, dark))))))
      .when(!list.length, (el) => el.child(v_flex().flex_1().items_center().justify_center().gap(8).px(26)
        .child(svg("mods/hub/chat.svg").size(30).text_color(c.soft))
        .child(div().text_size(14).font_semibold().text_color(c.ink).child("No messages yet"))
        .child(div().text_center().text_size(12.5).line_height("18px").text_color(c.soft).child("What your sessions say to each other shows up here, like a chat. Write below to join in."))))
      .when(list.length > 0, (el) => el.child(v_flex().id("hub-chat").flex_1().min_h(0).overflow_y_scroll().track_scroll(this.scroll).px(10).pt(2).children(list.map(bubble))));
  }

  render(cx) {
    const t = theme();
    const rows = this.people();
    const own = this.coordinator(), lead = rows.find(r => own && r.address === own) ?? rows.find(r => isCoordinator(r.peer));
    const others = rows.filter(r => r !== lead);
    const onBridge = this.peers.length;
    const names = [...new Set(this.peers.map(p => p.name))];
    if (this.to !== "*" && this.to !== COORDINATOR && !names.includes(this.to)) this.to = lead ? COORDINATOR : names[0] ?? COORDINATOR;
    const to = [{ id: COORDINATOR, label: "Coordinator", tip: "Send to the coordinator" }, ...names.filter(n => n !== COORDINATOR).slice(0, 2).map(n => ({ id: n, label: n, tip: `Send to ${n}` })),
      ...(names.length > 1 ? [{ id: "*", label: "Everyone", tip: "Send to every session on the bridge" }] : [])];
    if (!to.some(o => o.id === this.to)) to.splice(1, 1, { id: this.to, label: this.to, tip: `Send to ${this.to}` });

    const talking = this.view === "chat" && !this.changing && Boolean(shared("coordinator.launch")) && !(lead && (lead.status === "blocked" || (lead.address && (shared("agents.asks") ?? {})[lead.address]?.login)));
    return v_flex().id("hub").size_full().min_h(0).text_color(t.foreground).text_size(13)
      .child(panelHead(t, "Hub", `${rows.length} agent${rows.length === 1 ? "" : "s"}, ${onBridge} on the bridge`,
        [iconButton(t, "hub-close", "mods/workspace-chrome/x.svg", "Close", () => run("layout.hide", { id: "side" }))]))
      // Outside what scrolls: always in sight. The chat takes its room, unless it needs you.
      .child(div().flex_none().px(4).pb(10)
        .when(!talking, (el) => el.child(this.changing || (!shared("coordinator.launch") && (lead?.address || (shared("zendr.features") ?? {}).coordinator_always === true)) ? this.setup(t) : lead ? this.lead(t, lead) : row(t, "hub-none").p(14).gap(12)
          .child(h_flex().gap(11).items_center().child(tile(t, svg("mods/hub/crown.svg").size(19).text_color(t.foreground), 38, t.canvas))
            .child(div().flex_1().text_size(14).font_semibold().child("No coordinator yet")))
          .child(div().text_size(12.5).line_height("18px").text_color(t.muted).child(this.bridge === false
            ? "Install the session-bridge mod in Claude Code first. Then a coordinator can plan work and message your other agents."
            : "A Claude Code session that plans the work and messages your other agents."))
          .child(outline(t, "hub-start", "Start coordinator", () => { this.to = COORDINATOR; if (shared("coordinator.launch")) run("review-tabs.coordinator"); else this.changing = true; }, { icon: "mods/hub/crown.svg", tip: "Start Claude Code as the coordinator. It shows up here" })))))
      .child(div().flex_none().px(8).pb(10).child(textTabs(t, "hub-view", [{ id: "agents", label: "Agents", count: others.length || null }, { id: "chat", label: "Chat", count: this.unread() || null }], this.view, (id) => { this.view = id; if (id === "chat") this.look(); }, 17, 16)))
      .when(this.view === "chat", (el) => el.child(this.chat(t)))
      .when(this.view !== "chat", (el) => el.child(v_flex().id("hub-body").flex_1().min_h(0).overflow_y_scroll().px(4).pb(12)
        .child(h_flex().px(4).pt(2).gap(12).items_center()
          .child(v_flex().flex_1().min_w(0).gap(1).child(div().text_size(13).font_semibold().child("Always on")).child(div().text_size(12).line_height("16px").text_color(t.muted).child("Starts with Zendr and works from here.")))
          .child(toggle(t, "hub-always", (shared("zendr.features") ?? {}).coordinator_always === true, (on, cx) => { this.keepOn(on, cx); })))
        .child(div().h(14).flex_none())
        .when(this.bridge === null && !others.length, el => el.child(boneRows(t, "hub-loading", 3)))
        .when(this.bridge !== null && !others.length, el => el.child(empty(t, "mods/hub/users.svg", "No agents running", "Start one from the sheet at the bottom left.")))
        .child(v_flex().gap(8).children(others.map((r, i) => this.card(t, r, i + 1))))))
      // Write to them.
      .child(div().flex_none().px(2).pb(2).child(sheet(t, "hub-write").border_2().border_color(this.typing ? t.accent : t.accent + "99").bg(t.accent + "1c")
        .when(this.view !== "chat", (el) => el.child(h_flex().gap(9).items_center().child(svg(this.to === COORDINATOR ? "mods/hub/crown.svg" : "mods/hub/send.svg").size(17).text_color(t.accent))
          .child(div().flex_1().min_w(0).truncate().text_size(15).font_bold().child(`Message ${this.to === "*" ? "everyone" : this.to === COORDINATOR ? "the coordinator" : this.to}`))))
        .when(to.length > 1 && this.view !== "chat", el => el.child(chips(t, "hub-to", to, this.to, (id) => this.target(id), 32)))
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).child(well(t, "hub-input", this.input, { icon: null, focused: true, height: 46, size: 14 })))
          .child(h_flex().id("hub-send").role("button").h(46).px(18).flex_none().items_center().justify_center().rounded(10).bg(t.accent).cursor_pointer().hover(s => s.opacity(0.88)).text_size(14).font_semibold().text_color("#ffffff")
            .on_click((_e, cx) => this.send(cx)).child("Send")))
        .when(Boolean(this.error), el => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))));
  }
}
