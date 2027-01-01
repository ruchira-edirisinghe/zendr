// Herdr's tab bar (the shipped "tabs" mod, herdr-app 0.1.18, Apache-2.0). A tab's right-click
// opens review-menu (Show/Hide the file explorer, code reviewer and terminal), and each space
// remembers which of those it shows.
// Like cmux, it also keeps a notification inbox: each time an agent needs you or finishes it
// goes into shared("inbox.log"); the bell shows the unread count and opens the inbox mod.
// Commands (keys.json): review-tabs.inbox, review-tabs.jump-unread, review-tabs.color (colour this session).
import { View, div, svg } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, agents, terminals, hc, notify, run, openOverlay, closeOverlay, theme, window, shared, setShared, layout, settings, nextCommand, appHome, home, readTextFile, writeTextFile, focused } from "herdr";
import { Keeper, launch, startCoordinator } from "./coordinator.js";
import { Chat } from "./chat.js";
import { Queue } from "./queue.js";
import { giveAnswer, shellTitle, ink, CONTROL, find, feature, hue, iconButton, spinner } from "./ui.js";

// A session's own colour (mods/session-color), by terminal address.
const ownColor = (address) => (feature("session_colors") && address ? hue((shared("agent.colors") ?? {})[address]) : null);
// Settings → Notifications (settings.json `notifications`), read here for every mod.
const prefs = () => shared("notify.prefs") ?? {};
const keep = () => Number(prefs().keep) || 200;
let seq = 0;

// The right-side drawer (the layout's "side" stack) shows the hub or the notifications;
// a toggle shows its child there, or hides the drawer when it's already showing it.
function toggleSide(child, keep = false) {
  const side = find(layout(), "side");
  if (!side) { if (child === "notifications") openOverlay({ mod: "inbox", kind: "popup", width: 400, height: 540 }); return; }
  if (!keep && !side.hidden && side.active === child) run("layout.hide", { id: "side" });
  else { run("layout.select", { stack: "side", child }); run("layout.show", { id: "side" }); }
}
// "over9k-todos" as "Over9k todos".
const words = (id) => String(id).replace(/[-_]+/g, " ").trim().replace(/^./, (c) => c.toUpperCase());
function openInbox() { toggleSide("notifications"); }
// Goes to the newest unread notification and marks it read; with none, shows the notifications.
function jumpUnread() {
  const entry = (shared("inbox.log") ?? []).find(e => !e.read);
  if (!entry) { toggleSide("notifications", true); return; }
  setShared("inbox.log", (shared("inbox.log") ?? []).map(e => e.id === entry.id ? { ...e, read: true } : e));
  if (entry.terminal) {
    if (entry.space) run("space.select", { id: entry.space });
    if (entry.tab) run("tab.select", { id: entry.tab });
    run("pane.focus", { terminal: entry.terminal });
  }
}

// Search (mods/search): everything (Alt+Space) or the code (Ctrl+F). Pressing the same
// key again while it's open closes it.
function openSearch(mode) {
  // The code view asks for "This file" first (commands carry no arguments).
  const want = shared("search.want");
  const scope = want && Date.now() - want.at < 1000 ? want.scope : undefined;
  setShared("search.want", null);
  // The popup beats every 500 ms while it's open (a click outside closes it without a word).
  const open = shared("search.open");
  if (open && Date.now() - open.alive < 1500) {
    closeOverlay(open.id);
    setShared("search.open", null);
    if (open.mode === mode) return;
  }
  openOverlay({ mod: "search", kind: "popup", at: "top", offset: 56, width: 720, height: 0.8, props: { mode, scope } });
}

// Command search and Ask AI (mods/commands), for the focused terminal.
function openCommands(mode) {
  if (!feature({ ai: "ai_command", tasks: "tasks" }[mode] ?? "command_search")) return;
  const f = focused(), pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const tab = spaces().flatMap(s => s.tabs).find(c => c.id === f?.tab);
  const name = pane?.program?.name ?? "";
  const shell = /pwsh|powershell/i.test(name) ? "PowerShell" : /cmd/i.test(name) ? "cmd.exe" : /bash|zsh|fish|\bsh\b/i.test(name) ? name : null;
  openOverlay({ mod: "commands", kind: "dialog", width: 680, height: 540,
    props: { mode, terminal: f?.terminal ?? null, cwd: f?.cwd ?? null, shell, where: tab ? label(tab, pane) : null } });
}

// The overview (mods/overview): every session as a card, over the whole window. The same
// key closes it.
function toggleOverview(view) {
  if (!feature("overview")) return;
  const open = shared("overview.open");
  if (open?.id) { closeOverlay(open.id); setShared("overview.open", null); return; }
  openOverlay({ mod: "overview", kind: "window", frame: "none", at: { x: 0, y: 0 }, width: 1, height: 1, props: { view } });
}

// Messages that wait for a busy agent (mods/queue), at the focused one.
function openQueue() {
  if (feature("queue")) openOverlay({ mod: "queue", kind: "dialog", width: 780, height: 600, props: { terminal: focused()?.terminal ?? null } });
}

// The focused terminal's links, paths and ids (mods/grab).
function openGrab() {
  const terminal = focused()?.terminal;
  if (terminal && feature("grab")) openOverlay({ mod: "grab", kind: "popup", at: "top", offset: 72, width: 620, height: 420, props: { terminal } });
}

// Everything the focused terminal has printed, as a text file in Downloads.
async function saveOutput() {
  const f = focused(), terminal = f?.terminal;
  if (!terminal) return;
  const r = await hc(["read", terminal, "--lines", "100000"]).catch(() => null);
  if (r?.code !== 0) { notify({ title: "Couldn't read the terminal", body: r?.stderr ?? "", level: "error" }); return; }
  const tab = spaces().flatMap(s => s.tabs).find(c => c.id === f.tab), pane = panes().find(p => p.terminal === terminal);
  const name = (tab ? label(tab, pane) : "terminal").replace(/[^\p{L}\p{N}._ -]+/gu, "").trim().slice(0, 40) || "terminal";
  const d = new Date(), two = n => String(n).padStart(2, "0");
  const file = `${home().replace(/\\/g, "/")}/Downloads/${name} ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.txt`;
  try { await writeTextFile(file, r.stdout.trimEnd() + "\n", null); notify({ title: "Output saved", body: file, level: "info" }); }
  catch (e) { notify({ title: "Couldn't save the output", body: String(e?.message ?? e), level: "error" }); }
}

// How long, in the words you'd say.
const spell = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`; };

// Colour the focused session (mods/session-color).
function pickFocusedColor() {
  const f = focused(), address = f?.agent ?? f?.terminal;
  if (!address) return;
  const tab = spaces().flatMap(s => s.tabs).find(c => c.id === f.tab);
  const lead = panes().find(p => p.tab === f.tab && p.program?.agent) ?? panes().find(p => p.tab === f.tab);
  openOverlay({ mod: "session-color", kind: "popup", width: 280, props: { kind: "agent", id: address, name: tab ? label(tab, lead) : null } });
}

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !(lead.program?.agent && shellTitle(live)) && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class Tabs extends View {
  init(_props, cx) {
    this.pressed = null;
    try { const saved = JSON.parse(localStorage.getItem("inbox") ?? "[]"); if (Array.isArray(saved) && !shared("inbox.log")) setShared("inbox.log", saved); } catch {}
    this.statuses = null;
    setShared("overview.open", null); // one left open when the app last closed
    this.running = new Map(); // terminal -> { name, at }: a command in front of its shell
    cx.timer.every(500, () => { this.record(); this.commands(); this.bridge(); this.keeper.tick(); this.queue.tick(); this.coordinatorAsks(); });
    this.keeper = new Keeper();
    this.queue = new Queue();
    this.chat = new Chat();
    this.chat.start(cx);
    this.loadPrefs(cx);
    cx.timer.every(1500, cx => this.loadPrefs(cx));
    this.titles = {}; // terminal -> the bridge title last given to its tab
    this.handling = new Map(); // request -> when it was handled (until its label is gone)
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "inbox") openInbox();
        else if (command === "hub") { if (feature("hub")) toggleSide("hub"); }
        else if (command === "coordinator" && !launch()) { if (feature("hub")) toggleSide("hub", true); } // it asks how first
        else if (command === "coordinator") startCoordinator({ focus: shared("zendr.features")?.coordinator_always !== true });
        else if (command === "answer") { const a = shared("phone.answer"); setShared("phone.answer", null); if (a) giveAnswer(a.terminal, a.id).catch(() => {}); } // given on the phone
        else if (command === "say") this.chat.say().catch(() => {}); // written on the phone
        else if (command === "graph") { if (feature("graph")) toggleSide("graph"); }
        else if (command === "overview") toggleOverview();
        else if (command === "grab") openGrab();
        else if (command === "save-output") saveOutput();
        else if (command === "broadcast") run("tab.broadcast");
        else if (command === "read-only") run("terminal.read_only");
        else if (command === "jump-unread") jumpUnread();
        else if (command === "color") pickFocusedColor();
        else if (command === "command-search") openCommands("history");
        else if (command === "ask-ai") openCommands("ai");
        else if (command === "tasks") openCommands("tasks");
        else if (command === "queue") openQueue();
        else if (command === "search" || command === "code-search") openSearch(command === "code-search" ? "code" : "all");
        else if (command === "launch") { if (feature("launch_configs")) openOverlay({ mod: "launch", kind: "dialog", width: 560, height: 520 }); }
        cx.notify();
      }
    });
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    try { this.views = JSON.parse(localStorage.getItem("views") ?? "{}"); } catch { this.views = {}; }
    if (!this.views || typeof this.views !== "object" || Array.isArray(this.views)) this.views = {};
    // Spaces now open with just the terminal: what was kept under the old default goes once.
    if (localStorage.getItem("views.v") !== "2") { this.views = {}; localStorage.setItem("views", "{}"); localStorage.setItem("views.v", "2"); }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // Shares settings.json's notification preferences whenever the file changes.
  async loadPrefs(cx) {
    const raw = await readTextFile(`${appHome()}/settings.json`).catch(() => null);
    if (raw === this.prefsRaw) return;
    this.prefsRaw = raw;
    let person;
    try { person = JSON.parse(raw ?? "{}") ?? {}; } catch { return; } // mid-edit: keep the last
    const n = person.notifications, f = person.features;
    setShared("notify.prefs", n && typeof n === "object" ? n : {});
    // Settings → Features: what Zendr shows (all on unless turned off), for every mod.
    setShared("zendr.features", f && typeof f === "object" ? f : {});
    // The hub turned off: the drawer stops showing it.
    const side = find(layout(), "side");
    if (side && f?.hub === false && !side.hidden && side.active === "hub") run("layout.hide", { id: "side" });
    if (side && f?.graph === false && !side.hidden && side.active === "graph") run("layout.hide", { id: "side" });
    // The code view turned off: its explorer and editor close.
    if (f?.code_view === false) for (const id of ["explorer", "code"]) { const n = find(layout(), id); if (n && !n.hidden) run("layout.hide", { id }); }
    // Agents live in the Sessions list, under their spaces, unless the separate list is turned on.
    const list = find(layout(), "agents"), separate = f?.agents_list === true;
    if (list && Boolean(list.hidden) === separate) run(separate ? "layout.show" : "layout.hide", { id: "agents" });
    // The line along the bottom (machine, branch, agents) only when asked for.
    const bar = find(layout(), "status");
    if (bar && Boolean(bar.hidden) === (f?.status_bar === true)) run(f?.status_bar === true ? "layout.show" : "layout.hide", { id: "status" });
    cx.notify();
  }

  // The coordinator waits for an answer: the Hub opens with its question on top, once for each.
  coordinatorAsks() {
    // Always on, and not set up: the Hub asks how it runs Claude Code.
    if (feature("hub") && shared("zendr.features")?.coordinator_always === true && !launch() && !this.setUp && find(layout(), "side")) { this.setUp = true; toggleSide("hub", true); }
    const own = feature("hub") ? shared("coordinator")?.space : null;
    const a = own ? agents().find((x) => x.space === own && x.status === "blocked") : null;
    const ask = a ? (shared("agents.asks") ?? {})[a.address] : null, key = a ? `${a.address}:${ask?.title ?? ""}:${(ask?.lines ?? []).join("|")}` : null;
    if (a && !ask) return; // its screen is read in a moment
    if (key && key !== this.asked && find(layout(), "side")) toggleSide("hub", true);
    this.asked = key;
  }

  // An agent turning blocked (needs you) or done (finished) is a notification. It reads
  // itself once the agent moves on (you answered it, or looked at the finished one).
  record() {
    const list = agents(), now = new Map(list.map(a => [a.address, a.status]));
    const before = this.statuses;
    this.statuses = now;
    if (!before) return;
    let log = shared("inbox.log") ?? [], changed = false;
    for (const a of list) {
      if (a.status === before.get(a.address) || (a.status !== "blocked" && a.status !== "done")) continue;
      if (prefs()[a.status]?.inbox === false) continue;
      // Its pop-up may have been noted first: one of them is enough.
      log = [{ id: `${Date.now()}-${seq++}`, at: Date.now(), kind: "agent", space: a.space, space_name: a.space_name, tab: a.tab,
        terminal: a.address, app: a.app, status: a.status, title: a.status === "blocked" ? "Needs you" : "Finished",
        body: (a.title ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").trim(), read: Boolean(a.focused) }, ...log.filter((e) => !(e.kind === "toast" && e.terminal === a.address && Date.now() - e.at < 10000))].slice(0, keep());
      changed = true;
    }
    // Looking at the agent reads its notifications too (Settings → Notifications).
    const visiting = prefs().read_on_visit !== false && window()?.active !== false ? new Set(list.filter(a => a.focused).map(a => a.address)) : new Set();
    log = log.map(e => {
      if (e.read || !e.terminal) return e;
      const s = now.get(e.terminal);
      if (!visiting.has(e.terminal) && (e.kind !== "agent" || s === e.status)) return e;
      changed = true;
      return { ...e, read: true };
    });
    if (changed) setShared("inbox.log", log);
    // Saved for the next start, whoever changed it (the inbox marks read and clears too).
    if (log !== this.savedLog) { this.savedLog = log; try { localStorage.setItem("inbox", JSON.stringify(log)); } catch {} }
  }

  // A command that ran a while (Settings → Notifications: 20 s unless changed) and is done
  // while you were looking elsewhere is a notification too.
  commands() {
    const now = Date.now(), seen = new Set(), least = (Number(prefs().command?.after) || 20) * 1000;
    for (const p of panes()) {
      if (!p.terminal) continue;
      seen.add(p.terminal);
      const was = this.running.get(p.terminal), program = p.program;
      if (program && !program.shell && !program.agent) {
        if (!was || was.name !== program.name) this.running.set(p.terminal, { name: program.name, at: now });
        continue;
      }
      if (!was) continue;
      this.running.delete(p.terminal);
      const took = now - was.at, looking = p.focused && window()?.active !== false;
      if (!program?.shell || took < least || looking || prefs().command?.on === false) continue;
      const s = spaces().find(x => (x.tabs ?? []).some(c => c.id === p.tab));
      const entry = { id: `command-${now}-${seq++}`, at: now, kind: "command", space: s?.id, space_name: s?.name, tab: p.tab, terminal: p.terminal,
        app: was.name, status: "done", title: `${was.name} finished`, body: `After ${spell(took)}`, read: false };
      setShared("inbox.log", [entry, ...(shared("inbox.log") ?? [])].slice(0, keep()));
      notify({ title: entry.title, body: [s?.name, entry.body].filter(Boolean).join(" · "), level: "info", kind: "command", action: { name: "agent.focus", args: { terminal: p.terminal } } });
    }
    for (const id of this.running.keys()) if (!seen.has(id)) this.running.delete(id);
  }

  // Requests from Claude Code's session-bridge mod, which runs inside a terminal and talks
  // to Zendr through that terminal's labels (`hc label <t> bridge.<what>=<json>`):
  //   bridge.title   {name}                  the tab's name (persists)
  //   bridge.notify  {id, title, body}       a notification: a toast and an inbox entry
  //   bridge.focus   {id}                    show this terminal (its space, tab and pane)
  //   bridge.spawn   {id, name, cwd, argv}   open a new space running argv in cwd
  // One-shot requests are cleared once handled. bridge.status (the sidebar line) is read
  // by review-spaces.
  bridge() {
    for (const term of terminals()) {
      const labels = term.labels ?? {}, address = term.address;
      if (!address || !Object.keys(labels).some(k => k.startsWith("bridge."))) continue;
      const parse = (key) => { try { return JSON.parse(labels[key]); } catch { return null; } };
      const done = (key) => {
        const tag = `${address} ${key} ${labels[key]}`;
        const now = Date.now();
        if (now - (this.handling.get(tag) ?? 0) < 5000) return false;
        this.handling.set(tag, now);
        for (const [k, at] of this.handling) if (now - at > 60000) this.handling.delete(k);
        hc(["label", address, `${key}=`]).catch(() => {});
        return true;
      };
      const space = labels["herdr.space"], tab = labels["herdr.tab"];
      const title = parse("bridge.title")?.name;
      if (title && tab && this.titles[address] !== title) { this.titles[address] = title; run("tab.rename", { id: tab, name: title }); }
      if (labels["bridge.notify"] && done("bridge.notify")) {
        const n = parse("bridge.notify") ?? {};
        const s = spaces().find(x => x.id === space);
        const entry = { id: `bridge-${Date.now()}-${seq++}`, at: Date.now(), kind: "bridge", space, space_name: s?.name, tab, terminal: address,
          app: "session-bridge", status: "blocked", title: n.title || "Session bridge", body: n.body ?? "", read: false };
        if (prefs().bridge?.inbox !== false) setShared("inbox.log", [entry, ...(shared("inbox.log") ?? [])].slice(0, keep()));
        notify({ title: entry.title, body: [s?.name, entry.body].filter(Boolean).join(" · "), level: "info", kind: "bridge", action: { name: "agent.focus", args: { terminal: address } } });
      }
      if (labels["bridge.focus"] && done("bridge.focus")) {
        if (space) run("space.select", { id: space });
        if (tab) run("tab.select", { id: tab });
        run("pane.focus", { terminal: address });
      }
      if (labels["bridge.spawn"] && done("bridge.spawn")) {
        const r = parse("bridge.spawn");
        if (r && Array.isArray(r.argv) && r.argv.length && typeof r.cwd === "string")
          run("space.new", { name: String(r.name || "claude").slice(0, 60), folder: r.cwd, argv: r.argv.map(String), focus: r.focus === true });
      }
    }
  }

  // The right-hand panels (hub, alerts and graph; changes) take turns when both would squeeze
  // the terminal: the one just opened stays.
  oneSide(side, panel) {
    const a = Boolean(side && !side.hidden), b = Boolean(panel && panel !== side && !panel.hidden), was = this.sides ?? { a: false, b: false };
    const shown = (id, width) => { const n = find(layout(), id); return n && !n.hidden ? width : 0; };
    const room = (this.barWidth ?? 2000) - (side?.size?.px ?? 352) - (panel?.size?.px ?? 380) - shown("explorer", 260) - shown("code", 420);
    if (a && b && room < 560) {
      const drop = was.a && !was.b ? side : panel;
      this.sides = { a: drop !== side, b: drop === side };
      run("layout.hide", { id: drop.id });
    } else this.sides = { a, b };
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: panel.id }); }
          else run("layout.hide", { id: panel.id });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  // The explorer, code reviewer and terminal blocks are remembered per space, like the
  // side panel: a space opens with just the terminal (the toolbar shows the others)
  // unless it was left otherwise.
  syncViews(space, root) {
    if (!space) return;
    const ids = ["explorer", "code", "main"].filter(id => find(root, id));
    if (!ids.length) return;
    const now = Object.fromEntries(ids.map(id => [id, !find(root, id).hidden]));
    if (space.id !== this.viewSpace) {
      this.viewSpace = space.id; this.viewPending = null;
      const want = Object.fromEntries(ids.map(id => [id, this.views[space.id]?.[id] ?? id === "main"]));
      if (!ids.some(id => want[id])) want[ids[ids.length - 1]] = true;
      const differ = ids.filter(id => want[id] !== now[id]);
      if (differ.length) {
        this.viewPending = { want, until: Date.now() + 1000 };
        for (const id of differ) run(want[id] ? "layout.show" : "layout.hide", { id });
        return;
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.viewPending) {
      if (ids.some(id => this.viewPending.want[id] !== now[id]) && Date.now() < this.viewPending.until) return;
      this.viewPending = null;
    }
    if (JSON.stringify(this.views[space.id]) === JSON.stringify(now)) return;
    this.views[space.id] = now;
    localStorage.setItem("views", JSON.stringify(this.views));
  }

  render() {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const item = (c, i) => {
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      const name = label(c, lead);
      const tint = ownColor(lead?.terminal);
      return h_flex().id(`tab-${c.id}`).role("tab").aria_selected(c.active).h(36).pl(12).pr(c.active ? 7 : 12).gap(8).rounded(CONTROL).items_center().flex_none().cursor_pointer().text_size(14).font_semibold()
        // Each tab is its own card, like the sessions beside it: the open one lighter with a blue edge.
        .border_1().border_color(c.active ? t.accent : t.border).bg(c.active ? t.selected : t.raised)
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        .text_color(c.active ? t.foreground : t.muted).hover(s => c.active ? s : s.bg(t.selected).text_color(t.foreground))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "review-menu", kind: "popup", width: 236, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(tint), el => el.child(div().size(9).flex_none().rounded(3).bg(tint).opacity(c.active ? 1 : 0.7)))
        .when(c.status === "working", el => el.child(spinner(t, 13)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(8).flex_none().rounded(4).bg(t[c.status])
          .when(c.status === "blocked", d => d.loop("opacity", { from: 0.35, to: 1, period: 1400 }))))
        .child(div().max_w(200).truncate().child(name))
        .when(Boolean(c.zoomed), el => el.child(svg("mods/review-pane/zoom.svg").size(13).flex_none().text_color(t.dim)))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).size(20).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Close (its terminal ends)").on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    // The code review layout has no "panel" around its stack: the stack itself shows and hides.
    const body = find(root, "panel-body"), panel = find(root, "panel") ?? body;
    // The welcome's choice of panels, plus Changes whenever the layout has it: its toolbar
    // toggle is how it's hidden or shown.
    const welcome = shared("workspace.panels") ?? ["files", "changes"];
    const enabled = find(root, "changes") && !welcome.includes("changes") ? [...welcome, "changes"] : welcome;
    const unread = (shared("inbox.log") ?? []).filter(e => !e.read).length;
    const badge = prefs().badge ?? "count", quiet = (prefs().quiet_until ?? 0) > Date.now();
    this.syncPanel(space, panel, body, enabled);
    this.syncViews(space, root);
    const side = find(root, "side");
    this.oneSide(side, panel);
    // Add-ons that live at the side: a button each, or there'd be no way to them or out of them.
    const added = (side?.children ?? []).filter((n) => !["hub", "notifications", "graph"].includes(n.id))
      .map((n) => ({ id: n.id, name: n.title ?? words(n.content?.mod ?? n.id) }));
    const sideOn = (child) => Boolean(side && !side.hidden && side.active === child);
    const viewOn = (id) => { const n = find(root, id); return Boolean(n && !n.hidden); };
    // The panels, in one dark well: the ones showing are white, and say their name when there's room.
    const roomy = (this.barWidth ?? 2000) > 1180;
    const toggle = (id, icon, label, on, tip, action, extra) => h_flex().id(`tb-${id}`).role("button").aria_selected(on).h(32).min_w(36).px(on && roomy ? 11 : 9).gap(7).flex_none().items_center().justify_center().rounded(8).cursor_pointer()
      .text_size(12.5).font_semibold().bg(on ? t.solid : "#00000000").text_color(on ? t.solid_foreground : t.muted)
      .when(!on, el => el.hover(s => s.bg(t.hover).text_color(t.foreground))).tooltip(tip).on_mouse_down("left", stop)
      .on_click(() => action()).child(svg(icon).size(16)).when(on && roomy, el => el.child(label)).when(Boolean(extra), el => el.child(extra));
    const panelButton = (id, label, icon) => {
      const on = Boolean(panel && !panel.hidden && body?.active === id);
      return toggle(`panel-${id}`, icon, label, on, `${label}: show or hide`, () => {
        if (on) run("layout.hide", { id: panel.id });
        else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: panel.id }); }
      });
    };
    const more = () => openOverlay({ mod: "review-menu", kind: "popup", width: 268, props: { tab: "more", target: { id: selected, space: space?.id } } });
    const windowButton = (id, icon, action, danger = false) => div().id(id).w(42).h(34).flex_none().flex().items_center().justify_center().rounded(8).text_color(t.muted)
      .hover(s => danger ? s.bg("#e5484d").text_color("#ffffff") : s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop).on_click(action).child(icon);
    return h_flex().size_full().min_w(0).pr(8).pl(w?.platform === "macos" ? lightsPadding : 12).gap(4).items_center()
      .on_size_change((size, cx) => { const w = size.width / (settings().zoom || 1); if (Math.abs(w - (this.barWidth ?? 0)) > 1) { this.barWidth = w; cx.notify(); } })
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => this.wheel(e))
      .child(h_flex().id("tab-scroll").flex_initial().min_w(0).h_full().items_center().gap(8).overflow_x_scroll().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(shown.map(item)))
      .child(iconButton(t, "tab-new", "mods/workspace-chrome/plus.svg", "New tab or terminal (Ctrl+Shift+T)", () => openOverlay({ mod: "new-menu", kind: "popup", width: 260, height: 512 })))
      .child(div().flex_1())
      .when(feature("split_buttons"), el => el.child(iconButton(t, "split-right", "mods/review-file/icons/split.svg", "New terminal to the right (Ctrl+Shift+O)", () => run("pane.split", { direction: "right" }))))
      .child(iconButton(t, "more", "mods/review-tabs/more.svg", "More: overview, commands, split, type everywhere…", more))
      .child(h_flex().flex_none().h(38).p(3).mx(4).gap(2).items_center().rounded(11).bg(t.background)
        .when(feature("code_view") && Boolean(find(root, "explorer")), el => el.child(toggle("explorer", "mods/workspace-chrome/folder.svg", "Files", viewOn("explorer"),
          "Files: show or hide the explorer", () => run("layout.toggle", { id: "explorer" }))))
        .when(feature("code_view") && Boolean(find(root, "code")), el => el.child(toggle("code", "mods/workspace-chrome/file-text.svg", "Code", viewOn("code"),
          "Code: show or hide the editor", () => run("layout.toggle", { id: "code" }))))
        .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
        .when(feature("graph") && Boolean(find(root, "graph")), el => el.child(toggle("graph", "mods/review-file/icons/graph.svg", "Graph", sideOn("graph"),
          "Graph: commits and branches", () => toggleSide("graph"))))
        .when(feature("hub") && Boolean(find(root, "side")), el => el.child(toggle("hub", "mods/hub/users.svg", "Hub", sideOn("hub"),
          "Hub: the coordinator, every agent and their messages", () => toggleSide("hub"))))
        .children(added.map((n) => toggle(`side-${n.id}`, "mods/review-tabs/addon.svg", n.name, sideOn(n.id), `${n.name}: show or hide this add-on`, () => toggleSide(n.id))))
        .when(feature("bell"), el => el.child(toggle("bell", "mods/review-tabs/bell.svg", "Alerts", sideOn("notifications"),
          unread ? `${unread} unread (Ctrl+Shift+I)` : "Notifications (Ctrl+Shift+I)", () => toggleSide("notifications"),
          // Settings → Notifications: a number, a dot, or nothing; a moon while do not disturb is on.
          (unread > 0 && badge !== "none") || quiet ? h_flex().gap(4).items_center()
            .when(unread > 0 && badge === "count", el => el.child(div().min_w(17).h(17).px(4).rounded(9).bg(t.blocked).flex().items_center().justify_center()
              .text_size(10.5).font_bold().text_color(ink(t.blocked)).child(unread > 99 ? "99+" : String(unread))))
            .when(unread > 0 && badge === "dot", el => el.child(div().size(7).rounded(4).bg(t.blocked)))
            .when(quiet, el => el.child(svg("mods/inbox/moon.svg").size(12).text_color(t.working))) : null))))
      .when(w?.buttons, el => el.child(windowButton("minimize", w.platform === "windows" ? svg("mods/review-tabs/win-min.svg").size(17) : "−", () => run("window.minimize")))
        .child(windowButton("maximize", w.platform === "windows" ? svg(`mods/review-tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(17) : "□", () => run("window.maximize")))
        .child(windowButton("close-window", w.platform === "windows" ? svg("mods/review-tabs/win-close.svg").size(17) : svg("mods/pane/close.svg").size(13), () => run("window.close"), true)));
  }
}
