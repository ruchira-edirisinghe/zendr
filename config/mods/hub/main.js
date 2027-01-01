// The session hub: the coordinator and every agent at a glance, what each is doing, the
// messages between them (Claude Code's session-bridge mod), and a box to message any of
// them as you. A right-side panel of the main-review layout.
//
// Sessions find each other through the session-bridge folder (`sessionBridgeDir()`:
// $CLAUDE_SESSION_BRIDGE_DIR, else session-bridge in $CLAUDE_CONFIG_DIR or ~/.claude; see the session-bridge
// README): sessions/<id>.json per live session, inbox/<name>/<id>.json for messages,
// events/<id>.json per sent message. The hub reads those, and sends by writing a message
// into a session's inbox, which its bridge picks up within 2 seconds.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { agents, terminals, run, home, sessionBridgeDir, exec, readTextFile, writeTextFile, appHome, panes, spaces, setShared, theme, shared, window, openOverlay, hc } from "herdr";
import { hue, shellTitle, feature, row, tile, pic, chips, state, well, primary, outline, iconButton, panelHead, section, sheet, boneRows, empty, count, arrive, replyChips, toggle, repliesOf, giveAnswer, replyTone } from "./ui.js";

// Who the hub sends as: the person at the keyboard.
const ME = { id: "hub", name: "user", role: "human" };
const mine = (from) => from?.id === ME.id || from?.name === ME.name;
const STALE_MS = 30000;
const FEED_MAX = 150;
const COORDINATOR = "coordinator";

// A session's colour (mods/session-color): its own, else its space's.
function sessionColor(address, space) {
  if (!feature("session_colors")) return null;
  return hue((address && (shared("agent.colors") ?? {})[address]) || (space && (shared("space.colors") ?? {})[space]));
}

const slash = (p) => (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const root = () => slash(sessionBridgeDir());
const windows = () => window()?.platform === "windows";
const newId = () => `${Date.now()}-${Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, "0")}`;
const isCoordinator = (p) => p?.role === COORDINATOR || p?.name === COORDINATOR;

function ago(at) {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
}

async function listDir(path) {
  const r = windows()
    ? await exec("cmd", ["/d", "/c", "dir", "/b", path.replace(/\//g, "\\")], { timeout: 5000 }).catch(() => null)
    : await exec("ls", ["-1", path], { timeout: 5000 }).catch(() => null);
  return r?.code === 0 ? r.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean) : [];
}

async function makeDir(path) {
  if (windows()) await exec("cmd", ["/d", "/c", "mkdir", path.replace(/\//g, "\\")], { timeout: 5000 }).catch(() => null);
  else await exec("mkdir", ["-p", path], { timeout: 5000 }).catch(() => null);
}

export default class Hub extends View {
  init(_props, cx) {
    this.peers = [];
    this.bridge = null; // false: no session-bridge folder (the mod isn't installed)
    try { this.feed = JSON.parse(localStorage.getItem("feed") ?? "[]"); } catch { this.feed = []; }
    if (!Array.isArray(this.feed)) this.feed = [];
    this.to = COORDINATOR;
    this.error = null;
    this.input = InputState.new({ placeholder: "Message the coordinator…" });
    this.input.on("submit", (_e, cx) => this.send(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.refresh(cx);
    cx.timer.every(2500, cx => { if (window()?.visible !== false) this.refresh(cx); });
    cx.timer.every(30000, cx => cx.notify()); // "5m" keeps moving.
  }

  // Reads the live sessions and any new sent-message records.
  async refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    try {
      const dir = root();
      const sessions = await listDir(`${dir}/sessions`);
      const peers = [];
      for (const name of sessions.filter(n => n.endsWith(".json"))) {
        try { const p = JSON.parse(await readTextFile(`${dir}/sessions/${name}`) ?? "null"); if (p?.name) peers.push(p); } catch {}
      }
      const now = Date.now();
      const live = peers.filter(p => now - (p.updatedAt ?? 0) < STALE_MS).sort((a, b) => a.name.localeCompare(b.name));
      const known = new Set(this.feed.map(e => e.id));
      let added = 0;
      for (const name of (await listDir(`${dir}/events`)).filter(n => n.endsWith(".json") && !known.has(n.slice(0, -5)))) {
        try { const e = JSON.parse(await readTextFile(`${dir}/events/${name}`) ?? "null"); if (e?.id && !known.has(e.id)) { this.feed.push(e); added++; } } catch {}
      }
      if (added) {
        this.feed.sort((a, b) => a.at - b.at);
        this.feed = this.feed.slice(-FEED_MAX);
        try { localStorage.setItem("feed", JSON.stringify(this.feed)); } catch {}
      }
      const bridge = sessions.length > 0 || (await readTextFile(`${dir}/.hub`).catch(() => null)) !== null || (await listDir(dir)).length > 0;
      if (added || bridge !== this.bridge || JSON.stringify(live) !== JSON.stringify(this.peers)) {
        this.peers = live; this.bridge = bridge; cx.notify();
      }
    } finally { this.busy = false; }
  }

  // Writes a message into each recipient's inbox, as the bridge itself queues one.
  async deliver(names, body, kind = "message") {
    const dir = root(), at = Date.now();
    for (const name of names) {
      const message = { id: newId(), kind, from: { ...ME, cwd: slash(home()) }, to: name, body, createdAt: at };
      await makeDir(`${dir}/inbox/${name}`);
      await writeTextFile(`${dir}/inbox/${name}/${message.id}.json`, JSON.stringify(message), null);
    }
    const event = { v: 1, id: newId(), at, kind, from: { id: ME.id, name: ME.name }, to: names, preview: body.replace(/\s+/g, " ").slice(0, 80) };
    await makeDir(`${dir}/events`);
    await writeTextFile(`${dir}/events/${event.id}.json`, JSON.stringify(event), null).catch(() => null);
  }

  async send(cx) {
    const body = this.input.value().trim();
    if (!body) return;
    const names = this.to === "*" ? this.peers.map(p => p.name) : [this.to];
    if (!names.length) { this.error = "No session is on the bridge to send to."; cx.notify(); return; }
    try {
      // A coordinator that isn't on the bridge is told in its terminal.
      const own = this.to === COORDINATOR && !this.peers.some(isCoordinator) ? this.coordinator() : null;
      if (own) { const r = await hc(["send", own, body]); if (r.code !== 0) throw new Error("it's waiting for an answer. Give that first."); }
      else await this.deliver(names, body);
      this.input.set_value("");
      this.error = null;
      await this.refresh(cx);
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
    this.input.set_placeholder?.("Message the coordinator…");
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
    const byTerminal = new Map(this.peers.filter(p => p.zendr?.terminal).map(p => [p.zendr.terminal, p]));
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

  target(name) {
    this.to = name;
    this.input.set_placeholder?.(name === "*" ? "Message every agent…" : `Message ${name}…`);
    this.input.focus?.();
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

    return v_flex().id("hub").size_full().min_h(0).text_color(t.foreground).text_size(13)
      .child(panelHead(t, "Hub", `${rows.length} agent${rows.length === 1 ? "" : "s"}, ${onBridge} on the bridge`,
        [iconButton(t, "hub-close", "mods/workspace-chrome/x.svg", "Close", () => run("layout.hide", { id: "side" }))]))
      // Outside what scrolls: always in sight.
      .child(div().flex_none().px(4).pb(10)
        .child(this.changing || (!shared("coordinator.launch") && (lead?.address || (shared("zendr.features") ?? {}).coordinator_always === true)) ? this.setup(t) : lead ? this.lead(t, lead) : row(t, "hub-none").p(14).gap(12)
          .child(h_flex().gap(11).items_center().child(tile(t, svg("mods/hub/crown.svg").size(19).text_color(t.foreground), 38, t.canvas))
            .child(div().flex_1().text_size(14).font_semibold().child("No coordinator yet")))
          .child(div().text_size(12.5).line_height("18px").text_color(t.muted).child(this.bridge === false
            ? "Install the session-bridge mod in Claude Code first. Then a coordinator can plan work and message your other agents."
            : "A Claude Code session that plans the work and messages your other agents."))
          .child(outline(t, "hub-start", "Start coordinator", () => { this.to = COORDINATOR; if (shared("coordinator.launch")) run("review-tabs.coordinator"); else this.changing = true; }, { icon: "mods/hub/crown.svg", tip: "Start Claude Code as the coordinator. It shows up here" }))))
      .child(v_flex().id("hub-body").flex_1().min_h(0).overflow_y_scroll().px(4).pb(12)
        .child(h_flex().px(4).pt(2).gap(12).items_center()
          .child(v_flex().flex_1().min_w(0).gap(1).child(div().text_size(13).font_semibold().child("Always on")).child(div().text_size(12).line_height("16px").text_color(t.muted).child("Starts with Zendr and works from here.")))
          .child(toggle(t, "hub-always", (shared("zendr.features") ?? {}).coordinator_always === true, (on, cx) => { this.keepOn(on, cx); })))
        .child(section(t, "Agents", others.length ? count(t, others.length) : null))
        .when(this.bridge === null && !others.length, el => el.child(boneRows(t, "hub-loading", 3)))
        .when(this.bridge !== null && !others.length, el => el.child(empty(t, "mods/hub/users.svg", "No agents running", "Start one from the sheet at the bottom left.")))
        .child(v_flex().gap(8).children(others.map((r, i) => this.card(t, r, i + 1))))
        .child(section(t, "Messages"))
        .when(!this.feed.length, el => el.child(div().px(4).text_size(12.5).text_color(t.dim).child("What sessions say to each other shows up here.")))
        .children(this.feed.slice(-40).map(e => v_flex().w_full().flex_none().px(8).py(8).gap(3).rounded(10).hover(s => s.bg(t.hover))
          .child(h_flex().gap(6).items_center().text_size(12)
            .child(div().font_semibold().text_color(mine(e.from) ? t.accent : t.foreground).child(mine(e.from) ? "You" : e.from?.name ?? "?"))
            .child(div().text_color(t.dim).child("to"))
            .child(div().min_w(0).truncate().text_color(t.muted).child((e.to ?? []).join(", ")))
            .child(div().flex_1())
            .child(div().flex_none().text_size(11.5).text_color(t.dim).child(ago(e.at))))
          .child(div().truncate().text_size(12.5).text_color(t.foreground).child(e.preview ?? "")))))
      // Write to them.
      .child(div().flex_none().px(2).pb(2).child(sheet(t, "hub-write").border_2().border_color(this.typing ? t.accent : t.accent + "99").bg(t.accent + "1c")
        .child(h_flex().gap(9).items_center().child(svg(this.to === COORDINATOR ? "mods/hub/crown.svg" : "mods/hub/send.svg").size(17).text_color(t.accent))
          .child(div().flex_1().min_w(0).truncate().text_size(15).font_bold().child(`Message ${this.to === "*" ? "everyone" : this.to === COORDINATOR ? "the coordinator" : this.to}`)))
        .when(to.length > 1, el => el.child(chips(t, "hub-to", to, this.to, (id) => this.target(id), 32)))
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).child(well(t, "hub-input", this.input, { icon: null, focused: true, height: 46, size: 14 })))
          .child(h_flex().id("hub-send").role("button").h(46).px(18).flex_none().items_center().justify_center().rounded(10).bg(t.accent).cursor_pointer().hover(s => s.opacity(0.88)).text_size(14).font_semibold().text_color("#ffffff")
            .on_click((_e, cx) => this.send(cx)).child("Send")))
        .when(Boolean(this.error), el => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))));
  }
}
