// Sessions: each space with its sessions (its tabs: an agent, a shell) nested under it,
// each saying what it's doing and whether it needs you. (Settings → Features → Separate
// Agents list puts the agents back in their own list below instead.)
// Workspace spaces: stable colored avatars, worktrees under their checkout,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Agent state lives in the agents list, not here. Click to
// switch, right-click for its menu, drag to reorder.
// Like cmux's sidebar, a second line shows what a space is up to: the ports its programs
// listen on, its branch's pull request (gh), Claude Code's session-bridge status (the
// bridge.status label its terminal carries), and its latest unread notification.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState } from "gpui-base";
import { spaces, machines, panes, terminals, agents, run, openOverlay, closeOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, settings } from "herdr";
import { CARD, HUES, STRIP, shellTitle, ink, find, row, tile, pic, fact, state, since, textTabs, well, iconButton, boneRows, empty, outline, arrive, WORDS, replyChips, askOf, repliesOf, giveAnswer } from "./ui.js";

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < STRIP;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const rowHeight = ({ tree }, meta) => (tree ? 40 : 48) + (meta ? 18 : 0);
// The branches from a space's title to its sessions: where the line runs (under the middle of
// the space's mark), how far in the sessions sit, and where a branch meets its card.
const TREE = { x: 22, in: 38, gap: 7, turn: 26 };
// A colour laid over another, opaque: lines that cross stay one tone.
function mix(over, under, part) {
  const n = (h) => [1, 3, 5].map((i) => parseInt(String(h).slice(i, i + 2), 16)), a = n(over), b = n(under);
  return "#" + a.map((v, i) => Math.round(v * part + b[i] * (1 - part)).toString(16).padStart(2, "0")).join("");
}
// Listening TCP ports under each root process (its whole process tree), as JSON {pid: [port]}.
const PORTS_PS = (roots) => `$kids=@{};foreach($p in Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId){$kids[[int]$p.ParentProcessId]+=@([int]$p.ProcessId)};$listen=@{};foreach($l in (netstat -ano -p TCP)+(netstat -ano -p TCPv6)){if($l -match '^\\s*TCP\\s+\\S+:(\\d+)\\s+\\S+\\s+LISTENING\\s+(\\d+)'){$listen[[int]$Matches[2]]+=@([int]$Matches[1])}};$out=@{};foreach($r in @(${roots.join(",")})){$ports=@();$todo=New-Object System.Collections.Generic.Queue[int];$todo.Enqueue($r);$seen=@{};while($todo.Count){$x=$todo.Dequeue();if($seen.ContainsKey($x)){continue};$seen[$x]=1;if($listen.ContainsKey($x)){$ports+=$listen[$x]};if($kids.ContainsKey($x)){foreach($k in $kids[$x]){$todo.Enqueue($k)}}};$out["$r"]=@($ports|Where-Object{$_}|Sort-Object -Unique)};$out|ConvertTo-Json -Compress`;
const RAIL_CELL = 40;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
// The two lists as two buttons that can't be mistaken for each other: Sessions is a blue box
// with a terminal in it, Agents a violet pill with people. The one you're on is filled in.
function viewButtons(t, on, counts, waiting, pick) {
  // Without room to spare, their words and counts are enough.
  const tight = (find(layout(), "sidebar")?.size?.px ?? 296) < 285;
  const button = (id, label, icon, hue, radius) => {
    const here = on === id, n = counts[id], alert = id === "agents" && waiting;
    return h_flex().id(`sessions-view-${id}`).role("tab").aria_selected(here).relative().h(34).pl(9).pr(n ? 6 : 11).gap(6).items_center().flex_none().rounded(radius).cursor_pointer()
      .border_1().border_color(here ? hue + "b0" : t.border).text_size(13.5).font_semibold().text_color(here ? t.foreground : t.muted)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { pick(id); cx.notify(); })
      .when(!here, (el) => el.hover((s) => s.bg(hue + "1c").border_color(hue + "66").text_color(t.foreground)))
      .child(div().id(`sessions-view-${id}-fill`).absolute().inset_0().rounded(radius - 1).bg(hue + "3a").opacity(here ? 1 : 0).transition("opacity", 180))
      .when(!tight, (el) => el.child(svg(icon).size(15).flex_none().text_color(hue)))
      .child(label)
      .when(n > 0, (el) => el.child(div().flex_none().min_w(20).h(20).px(6).rounded(Math.min(radius, 10) - 3 + (radius > 12 ? 3 : 0)).flex().items_center().justify_center()
        .bg(alert ? t.blocked : hue + (here ? "" : "33")).text_size(11.5).font_bold().text_color(alert ? ink(t.blocked) : here ? ink(hue) : t.foreground).child(n > 99 ? "99+" : String(n))));
  };
  return h_flex().flex_none().gap(8).items_center()
    .child(button("sessions", "Sessions", "mods/workspace-chrome/terminal.svg", t.accent, 9))
    .child(button("agents", "Agents", "mods/hub/users.svg", HUES.ansi5, 17));
}
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
const MARK = HUES;

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;
// A space's own colour (shared "space.colors"), as a hex for tints.
function spaceFill(w, t) {
  const color = (shared("space.colors") ?? {})[w.id] ?? "ansi6";
  return color.startsWith("#") ? color : (MARK[color] ?? t[color]);
}
function spaceAvatar(name) {
  return EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?");
}

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

// Settings → Features: each on unless turned off; the separate Agents list only when turned on.
const feature = (id) => (shared("zendr.features") ?? {})[id] !== false;
// The coordinator's space: the Hub shows it, so nothing here does.
const hubCoordinator = () => (feature("hub") ? shared("coordinator")?.space ?? null : null);
const crewHere = () => { const own = hubCoordinator(); return agents().filter((a) => !own || a.space !== own); };
const SIGNED_OUT = /Not logged in|Login expired|run \/login/i;
const nesting = () => (shared("zendr.features") ?? {}).agents_list !== true;

// A session's colour (mods/session-color): its own, else its space's avatar colour.
function sessionColor(address, space) {
  if (!feature("session_colors")) return null;
  const c = (shared("agent.colors") ?? {})[address] ?? (shared("space.colors") ?? {})[space];
  return c ? MARK[c] ?? (c.startsWith("#") ? c : null) : null;
}

// A tab's lead pane: its first agent, else its focused terminal, else its first terminal.
function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

// As the agents list: drops a status glyph before a title, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]️?(?=\s)|(?!(?:\p{Emoji}️|[#*]⃣))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();
// A tab Herdr named (unnamed, or after its program) follows its agent's live title; a name the person gave stays.
function sessionName(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== l?.terminal && live !== prog && !path && !(l?.program?.agent && shellTitle(live)) && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  const name = (tab.name === prog || !tab.named) && telling ? live : tab.name;
  return /^\d+$/.test(name) ? prog || `Tab ${name}` : name;
}

// One terminal's own name, when its tab holds several: the pane's name, else its program's live
// title, else the program, else "Terminal".
function paneName(p) {
  if (p?.name) return p.name;
  const prog = p?.program?.name;
  const live = clean(p?.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((p?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  if (live && live !== p?.terminal && live !== prog && !path && !(p?.program?.agent && shellTitle(live)) && !live.includes("@")) return live;
  return prog || "Terminal";
}

// Each tab's terminal panes, in the tab's order: the sessions the list shows.
function terminalPanes(all) {
  const byTab = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    if (!byTab.has(p.tab)) byTab.set(p.tab, []);
    byTab.get(p.tab).push(p);
  }
  return byTab;
}

// What an agent's screen says it's up to: a question it is asking, else its latest message, else its step.
const BULLET = /^\s*[●⏺•◆]\s+(.*\S)/u;
const STEP = /^[A-Z][\w.:-]*\(/;
const QUESTION = /^\s*(Do you want to .*\?|Allow .*\?|.*\(y\/n\).*|Would you like .*\?)\s*$/i;
function summarize(screen, status) {
  let said = null, step = null, ask = null;
  for (const raw of screen.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, "");
    if (QUESTION.test(line)) ask = line.trim();
    const m = BULLET.exec(line);
    if (!m) continue;
    const text = m[1].replace(/\s+/g, " ").trim();
    if (STEP.test(text)) step = text; else said = text;
  }
  if (status === "blocked" && ask) return ask;
  if (status === "working" && step) return step;
  return said ?? step ?? null;
}

// The numbered answers a blocked agent offers ("1. Yes"), at most four: their digit answers it.
const OPTION = /^[\s│|]*(?:[❯>›▶]\s*)?([1-9])[.)]\s+(\S.*?)[\s│|]*$/u;
function answers(screen) {
  let list = [];
  for (const line of screen.split(/\r?\n/).slice(-40)) {
    const m = OPTION.exec(line);
    if (!m) continue;
    if (Number(m[1]) === 1) list = [];
    if (Number(m[1]) === list.length + 1) list.push({ id: m[1], text: m[2] });
  }
  return list.length > 1 ? list.slice(0, 4) : [];
}
// "Yes, and don't ask again" → "Yes, always": short enough for a chip.
function shortAnswer(text) {
  if (/^yes\b.*(don.?t ask|do not ask|always|allow all|auto)/i.test(text)) return "Always";
  if (/^yes\b/i.test(text)) return "Yes";
  if (/^no\b/i.test(text)) return "No";
  return text.split(/[,(.]/)[0].slice(0, 14);
}

export default class Spaces extends View {
  init(_props, cx) {
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
    this.ports = {}; // space -> [port]
    this.pids = {}; // terminal -> its process id
    this.prs = {}; // where() -> { number, state, isDraft } or null
    this.prChecked = {};
    this.refreshPorts(cx);
    cx.timer.every(20000, cx => { if (window()?.active !== false) this.refreshPorts(cx); });
    cx.timer.every(30000, cx => this.refreshPrs(cx));
    this.summaries = {}; // address -> { key, text, options }
    this.stats = {}; // where() -> { files, add, del }: what isn't committed there
    cx.timer.every(8000, cx => this.readStat(cx));
    this.readStat(cx);
    this.view = localStorage.getItem("sessions.view") === "agents" ? "agents" : "sessions";
    this.filter = InputState.new({ placeholder: "Find a session" });
    this.filter.on("change", (_e, cx) => { this.query = this.filter.value().trim().toLowerCase(); cx.notify(); });
    this.filter.on("focus", (_e, cx) => { this.filtering = true; cx.notify(); });
    this.filter.on("blur", (_e, cx) => { this.filtering = false; cx.notify(); });
    this.query = "";
    this.started = Date.now();
    cx.timer.after(2500, cx => cx.notify());
    try { this.foldedSpaces = new Set(JSON.parse(localStorage.getItem("sessions.folded") ?? "[]")); } catch { this.foldedSpaces = new Set(); }
    cx.timer.every(3000, cx => { if (nesting()) this.readSummaries(cx); });
    cx.timer.every(30000, cx => cx.notify()); // "5m" keeps moving.
  }

  // Each agent whose state moved since its last read: its screen, for a one-line summary.
  // The hub shows the same summaries (shared "agents.summaries").
  async readSummaries(cx) {
    if (this.reading || window()?.visible === false) return;
    this.reading = true;
    try {
      let changed = false;
      for (const a of agents()) {
        // One question can follow another without the state moving; the coordinator's sign-in can lapse.
        const key = `${a.status}:${a.seq}:${a.status === "blocked" ? Date.now() : a.space === shared("coordinator")?.space ? Math.floor(Date.now() / 15000) : 0}`;
        if (this.summaries[a.address]?.key === key) continue;
        const r = await hc(["read", a.address, "--lines", "80"]).catch(() => null);
        const ask = r?.code !== 0 ? null : a.status === "blocked" ? askOf(r.stdout) : SIGNED_OUT.test(r.stdout.split("\n").slice(-16).join("\n")) ? { login: true } : null;
        const text = (r?.code === 0 ? summarize(r.stdout, a.status) : null) ?? ask?.title ?? null;
        const options = r?.code === 0 && a.status === "blocked" ? answers(r.stdout) : [];
        const was = this.summaries[a.address];
        if (text !== (was?.text ?? null) || JSON.stringify(ask) !== JSON.stringify(was?.ask ?? null) || JSON.stringify(options) !== JSON.stringify(was?.options ?? [])) changed = true;
        this.summaries[a.address] = { key, text, options, ask };
      }
      if (changed) {
        setShared("agents.summaries", Object.fromEntries(Object.entries(this.summaries).map(([k, v]) => [k, v.text])));
        setShared("agents.answers", Object.fromEntries(Object.entries(this.summaries).filter(([, v]) => v.options.length)
          .map(([k, v]) => [k, v.options.map(o => ({ ...o, label: shortAnswer(o.text) }))])));
        setShared("agents.asks", Object.fromEntries(Object.entries(this.summaries).filter(([, v]) => v.ask)
          .map(([k, { ask }]) => [k, ask.options ? { ...ask, options: ask.options.map(o => ({ ...o, label: shortAnswer(o.text) })) } : ask])));
        cx.notify();
      }
    } finally { this.reading = false; }
  }

  // What isn't committed where you are, for the open card: files and lines.
  async readStat(cx) {
    if (this.stating || window()?.active === false) return;
    const s = spaces().find(x => x.active);
    if (!s) return;
    const key = where(s, panes());
    if (!this.git[key]) return;
    this.stating = true;
    try {
      const [on, cwd] = JSON.parse(key);
      const r = await exec("git", ["--no-optional-locks", "diff", "HEAD", "--shortstat"], { cwd, on, timeout: 10000 }).catch(() => null);
      if (r?.code !== 0) return;
      const n = (re) => Number(re.exec(r.stdout)?.[1] ?? 0);
      const next = { files: n(/(\d+) files? changed/), add: n(/(\d+) insertion/), del: n(/(\d+) deletion/) };
      if (JSON.stringify(next) !== JSON.stringify(this.stats[key])) { this.stats[key] = next; cx.notify(); }
    } finally { this.stating = false; }
  }

  // One session: its program, name and what it's doing. The one you're in is lighter with a
  // blue edge, and opens to its branch, changes and ports, and the answers it waits for.
  // Click goes there; right-click colours it; dragging it places it beside another.
  session(w, tab, lead, agent, t, multi = false, i = 0) {
    const address = lead?.terminal ?? null;
    const status = agent?.status ?? (multi ? lead?.status : tab.status) ?? null;
    const on = w.active && tab.active && (!multi || Boolean(lead?.focused));
    const tint = address ? sessionColor(address, w.id) : null;
    const name = multi ? paneName(lead) : sessionName(tab, lead);
    const summary = agent && feature("agent_summaries")
      ? (shared("agents.summaries") ?? {})[agent.address] ?? (shared("inbox.log") ?? []).find(e => e.terminal === agent.address && e.body)?.body ?? null
      : null;
    const prog = lead?.program;
    const at = tab.changed_at ?? tab.settled_at;
    const dense = feature("compact_sessions") && (shared("zendr.features") ?? {}).compact_sessions === true;
    const folder = (lead?.cwd || w.folder || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
    const said = summary ?? (agent ? prog?.name : [prog?.name && prog.name !== name ? prog.name : null, folder].filter(Boolean).join(" · "));
    const away = this.view === "agents" ? w.name : null;
    const busy = status === "working" || status === "blocked" || status === "done";
    const replies = status === "blocked" ? repliesOf(address) : [];
    const place = on && !dense ? where(w, panes()) : null, g = place ? this.git[place] : null, stat = place ? this.stats[place] : null;
    const ports = on && !dense && feature("space_details") ? this.ports[w.id] ?? [] : [];
    const facts = [
      g?.branch && fact(t, "Branch", g.branch),
      stat && stat.files > 0 && fact(t, "Changes", h_flex().gap(7).child(div().text_color(t.done).child(`+${stat.add}`)).child(div().text_color(t.blocked).child(`−${stat.del}`))
        .child(div().text_color(t.foreground).child(`${stat.files} file${stat.files === 1 ? "" : "s"}`))),
      ports.length > 0 && fact(t, ports.length === 1 ? "Port" : "Ports", ports.slice(0, 4).map(p => `:${p}`).join("  ")),
    ].filter(Boolean);
    return row(t, `session-${multi ? lead.pane : tab.id}`, on).cursor_pointer()
      .px(dense ? 9 : 11).py(dense ? 7 : 10).gap(10)
      .when(this.drag?.started && this.drag.terminal === address, el => el.opacity(0.5))
      .when(status === "blocked" && !on, el => el.border_color(t.blocked + "99"))
      .tooltip(`${name}${status === "blocked" ? " needs you" : ""}. Click to go there${address ? ", drag it into the work area to put it beside the one you're in" : ""}${address && feature("session_colors") ? ", right-click to colour it" : ""}.`)
      // Pressed: a drag may start (see the list's mouse move); a click goes there.
      .when(Boolean(address), el => el.on_mouse_down("left", (e) => {
        this.drag = { terminal: address, pane: lead?.pane ?? null, tab: tab.id, name, x: e.position.x, y: e.position.y, started: false };
      }))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (this.dragEnded) { this.dragEnded = false; return; }
        if (agent) run("pane.focus", { pane: agent.pane });
        else if (multi && lead?.pane) { run("space.select", { id: w.id }); run("tab.select", { id: tab.id }); run("pane.focus", { pane: lead.pane }); }
        else { run("space.select", { id: w.id }); run("tab.select", { id: tab.id }); }
      })
      .when(Boolean(address) && feature("session_colors"), el => el.on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "session-color", kind: "popup", width: 280, props: { kind: "agent", id: address, name } });
      }))
      .child(h_flex().gap(dense ? 9 : 11).items_center()
        // The session's own colour is its tile's.
        .child(tile(t, pic(t, prog, dense ? 14 : 18), dense ? 24 : 34, tint ? tint + "40" : on ? t.canvas : t.canvas))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(t.foreground).child(name))
            .when(dense && busy, el => el.child(state(t, status, 11.5)))
            .when(!(dense && busy) && Boolean(at), el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(since(at)))))
          .when(!dense, el => el.child(h_flex().gap(7).items_center().min_w(0)
            .when(busy, el => el.child(state(t, status, 12)))
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted)
              .child([away, said || (busy ? "" : WORDS[status] || "Terminal")].filter(Boolean).join(" · ")))))))
      .when(facts.length > 0, el => el.child(v_flex().gap(7).pt(1).children(facts)))
      .when(replies.length > 0, el => el.child(replyChips(t, `answer-${address}`, replies, (id) => { giveAnswer(address, id).catch(() => {}); })));
  }

  matches(...texts) { return !this.query || texts.some(x => (x ?? "").toLowerCase().includes(this.query)); }

  // A space and, unless folded, its sessions. While you're looking for one, only what matches.
  block(r, t, leads, byPane, byTab) {
    const tabs = r.w.tabs ?? [];
    if (!nesting()) return this.row(r, t);
    const rows = tabs.flatMap(tab => {
      const own = byTab.get(tab.id) ?? [];
      // One row per running terminal: a tab split into several shows each of them, the top
      // bar keeps its tabs.
      if (own.length > 1) return own.map(p => ({ tab, lead: p, multi: true }));
      return [{ tab, lead: leads.get(tab.id), multi: false }];
    });
    const whole = this.matches(r.w.name);
    const shown = whole ? rows : rows.filter(x => this.matches(x.multi ? paneName(x.lead) : sessionName(x.tab, x.lead), x.lead?.program?.name, x.lead?.cwd));
    if (this.query && !whole && !shown.length) return null;
    const group = v_flex().id(`group-${r.w.id}`).flex_none().pb(16).child(this.row(r, t));
    if (!shown.length || (!this.query && this.foldedSpaces.has(r.w.id))) return group;
    return group.children(shown.map((x, i) => this.branch(r.w, t, i === shown.length - 1, r.w.active && x.tab.active && (!x.multi || Boolean(x.lead?.focused)),
      this.session(r.w, x.tab, x.lead, x.lead?.terminal ? byPane.get(x.lead.terminal) ?? null : null, t, x.multi, i))));
  }

  // A session on its space's tree: the line comes down from the space's mark in its colour and
  // curves into each card; the last one ends it. The one you're in has the full colour.
  branch(w, t, last, on, card) {
    const fill = spaceFill(w, t), line = mix(fill, t.canvas, 0.42);
    return div().relative().flex_none().w_full().pt(TREE.gap).pl(TREE.in)
      .when(!last, el => el.child(div().absolute().left(TREE.x).top(0).bottom(0).w(2).bg(line)))
      .child(div().absolute().left(TREE.x).top(0).w(TREE.in - TREE.x).h(TREE.gap + TREE.turn).border_l(2).border_b(2).rounded_bl(10).border_color(on ? fill : line))
      .child(card);
  }

  // Every agent, whatever space it's in: those waiting for you first.
  agentRows(t) {
    const RANK = { blocked: 0, done: 1, working: 2, idle: 3 };
    const all = panes(), sp = spaces();
    return crewHere().map(a => {
      const w = sp.find(s => s.id === a.space), tab = w?.tabs?.find(x => x.id === a.tab), lead = all.find(p => p.terminal === a.address);
      return w && tab ? { a, w, tab, lead } : null;
    }).filter(x => x && this.matches(sessionName(x.tab, x.lead), x.w.name, x.lead?.program?.name))
      .sort((x, y) => (RANK[x.a.status] ?? 4) - (RANK[y.a.status] ?? 4))
      .map((x, i) => this.session(x.w, x.tab, x.lead, x.a, t, false, i));
  }

  // Ports: each local terminal's process (hc get), then one PowerShell look at every
  // process tree and listening socket. Windows only; elsewhere this stays empty.
  async refreshPorts(cx) {
    if (window()?.platform !== "windows" || this.portsBusy) return;
    this.portsBusy = true;
    try {
      const tabSpace = new Map(spaces().filter(s => !s.machine).flatMap(s => (s.tabs ?? []).map(t => [t.id, s.id])));
      const terms = panes().filter(p => p.terminal && !p.terminal.includes(":") && tabSpace.has(p.tab));
      for (const p of terms) {
        if (this.pids[p.terminal]) continue;
        const r = await hc(["get", p.terminal, "--json"]).catch(() => null);
        if (r?.code === 0) try { this.pids[p.terminal] = JSON.parse(r.stdout).pid ?? 0; } catch {}
      }
      const roots = [...new Set(terms.map(p => this.pids[p.terminal]).filter(Boolean))];
      const next = {};
      if (roots.length) {
        const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", PORTS_PS(roots)], { timeout: 15000 });
        const byPid = r.code === 0 ? JSON.parse(r.stdout || "{}") : {};
        for (const p of terms) {
          const ports = byPid[String(this.pids[p.terminal])] ?? [];
          const space = tabSpace.get(p.tab);
          next[space] = [...new Set([...(next[space] ?? []), ...[].concat(ports)])].sort((a, b) => a - b);
        }
      }
      if (JSON.stringify(next) !== JSON.stringify(this.ports)) { this.ports = next; cx.notify(); }
    } catch {} finally { this.portsBusy = false; }
  }

  // Pull requests: gh, for each local repo place on a branch other than main/master, every 2 minutes.
  async refreshPrs(cx) {
    if (window()?.active === false) return;
    const ps = panes(), now = Date.now();
    for (const s of spaces()) {
      const key = where(s, ps), g = this.git[key];
      if (s.machine || !g?.branch || g.branch === "main" || g.branch === "master" || g.branch === "(detached)") continue;
      if (now - (this.prChecked[key] ?? 0) < 120000) continue;
      this.prChecked[key] = now;
      const r = await exec("gh", ["pr", "view", "--json", "number,state,isDraft"], { cwd: JSON.parse(key)[1], timeout: 20000 }).catch(() => null);
      let pr = null;
      if (r?.code === 0) try { pr = JSON.parse(r.stdout); } catch {}
      if (JSON.stringify(pr) !== JSON.stringify(this.prs[key] ?? null)) { this.prs[key] = pr; cx.notify(); }
    }
  }

  // The second line of a space's row, or null.
  meta(w, t, ps) {
    // Settings → Features → Space details: ports, pull request and bridge status.
    const details = (shared("zendr.features") ?? {}).space_details !== false;
    const ports = details ? this.ports[w.id] ?? [] : [];
    const pr = details ? this.prs[where(w, ps)] : null;
    const note = (shared("notify.prefs") ?? {}).sidebar_note === false ? null : (shared("inbox.log") ?? []).find(e => !e.read && e.space === w.id);
    let bridge = null;
    for (const term of terminals()) {
      const l = term.labels ?? {};
      if (details && l["herdr.space"] === w.id && l["bridge.status"]) { try { bridge = JSON.parse(l["bridge.status"]).text ?? null; } catch { bridge = l["bridge.status"]; } break; }
    }
    if (!ports.length && !pr && !note && !bridge) return null;
    const prColor = pr ? (pr.isDraft ? t.dim : pr.state === "MERGED" ? t.ansi5 : pr.state === "CLOSED" ? t.ansi1 : t.ansi2) : null;
    return h_flex().gap(6).items_center().min_w(0).text_size(10.5).text_color(t.dim)
      .when(ports.length > 0, el => el.child(div().flex_none().text_color(t.ansi6).child(ports.slice(0, 3).map(p => `:${p}`).join(" ") + (ports.length > 3 ? ` +${ports.length - 3}` : ""))))
      .when(Boolean(bridge), el => el.child(div().flex_none().max_w(150).truncate().text_color(t.ansi4).child(bridge)))
      .when(Boolean(pr), el => el.child(div().flex_none().text_color(prColor).child(`PR #${pr.number}${pr.isDraft ? " draft" : pr.state === "OPEN" ? "" : " " + pr.state.toLowerCase()}`)))
      .when(Boolean(note), el => el.child(div().flex_1().min_w(0).truncate().text_color(t[note.status ?? "accent"] ?? t.accent).child(`${note.title}${note.body ? ": " + note.body : ""}`)));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    // review-menu: the space menu, with Colour….
    openOverlay({ mod: "review-menu", kind: "popup", width: 220, height: 350, props: { tab: "space", target: { id: w.id } } });
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered() {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null }));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: null });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    const own = hubCoordinator();
    return out.filter(r => this.shown.has(r.w.id) && r.w.id !== own);
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed) {
    const rows = this.ordered();
    const all = panes();
    const leads = leadPanes(all);
    const byTab = terminalPanes(all);
    const byPane = new Map(agents().map(a => [a.address, a]));
    const draw = (r) => (collapsed ? this.compact(r, t) : this.block(r, t, leads, byPane, byTab)) ?? div().id(`none-${r.w.id}`);
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    let before = 0;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !rows.length) return collapsed ? [loadingRow(null)] : [boneRows(t, "sessions-loading", 4)];
      this.activeAt = rows.findIndex(r => r.w.active);
      return rows.map(draw);
    }
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
      const first = folded ? -1 : mine.findIndex(r => r.w.active);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + first;
      before += items.length;
      return items;
    });
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one. When the row is full, it
  // and the name both start from their text's width and give way in proportion.
  gitTail(g, tree, name, t, bare = false) {
    const raw = g.branch ?? "detached";
    const fullName = name.toLowerCase();
    const emoji = EMOJI.exec(name)?.[0];
    const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
    const same = (a) => {
      const text = a.toLowerCase();
      return text === fullName || text === label;
    };
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = bare ? "" : [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_auto()
      .min_w(where ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)));
  }

  row({ w, i, g, tree }, t) {
    const on = w.active;
    const nest = nesting() && (w.tabs ?? []).length > 0;
    const folded = nest && this.foldedSpaces.has(w.id);
    const RANKS = { blocked: 3, done: 2, working: 1 };
    const top = folded ? (w.tabs ?? []).map(c => c.status).reduce((m, s) => ((RANKS[s] ?? 0) > (RANKS[m] ?? 0) ? s : m), null) : null;
    const chevron = div().id(`space-fold-${w.id}`).flex_none().size(24).flex().items_center().justify_center().rounded(7).text_color(t.muted)
      .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(folded ? "Show its sessions" : "Hide its sessions")
      // On press, and kept from the row: it neither selects nor starts a drag.
      .on_mouse_down("left", (_e, cx) => {
        cx.stop_propagation();
        folded ? this.foldedSpaces.delete(w.id) : this.foldedSpaces.add(w.id);
        localStorage.setItem("sessions.folded", JSON.stringify([...this.foldedSpaces]));
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(13));
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
    const meta = this.meta(w, t, panes());
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .pl(10).pr(8).gap(2)
      .h(rowHeight({ tree }, meta))
      .flex_none()
      .justify_center()
      .rounded(CARD)
      .border_1()
      .bg(mix(fill, t.raised, on ? 0.16 : 0.07)).border_color(on ? mix(fill, t.raised, 0.45) : t.border)
      .hover((s) => s.bg(mix(fill, t.raised, 0.2)))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree, el => el.child(h_flex().size(26).flex_none().rounded(8).bg(fill).items_center().justify_center().text_size(13).font_bold().text_color("#ffffff").child((shared("space.icons") ?? {})[w.id] ?? spaceAvatar(w.name))))
          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_size(15).font_bold().text_color(t.foreground).child(w.name))
          .child(g ? this.gitTail(g, tree, w.name, t, nest && !folded) : div().flex_1())
          .when(nest && (folded || feature("session_counts")), el => el.child(div().flex_none().min_w(20).h(20).px(6).rounded(10).flex().items_center().justify_center()
            .bg(folded && top ? t[top] + "26" : t.canvas).text_size(10.5).font_semibold().text_color(folded && top ? t[top] : t.muted)
            .tooltip(`${this.sessionCount([w])} session${this.sessionCount([w]) === 1 ? "" : "s"}`).child(`${this.sessionCount([w])}`)))
          .when(nest, el => el.child(chevron)),
      )
      .when(Boolean(meta), el => el.child(meta.pl(tree ? 44 : 35).pr(4)));
  }

  // The rail: each space's mark, ringed when you're in it, with a dot when something in it needs you.
  compact({ w }, t) {
    const color = (shared("space.colors") ?? {})[w.id] ?? "ansi6";
    const loud = w.status === "blocked" || w.status === "done" || w.status === "working";
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .size(40)
      .rounded(12)
      .border_2().border_color(w.active ? t.accent : t.canvas)
      .justify_center()
      .items_center()
      .cursor_pointer()
      .tooltip(`${w.name}${w.status && WORDS[w.status] ? `: ${WORDS[w.status].toLowerCase()}` : ""}`)
      .on_click(() => run("space.select", { id: w.id }))
      .on_mouse_down("right", () => this.menu(w))
      .child(h_flex().size(30).rounded(8).bg(color.startsWith("#") ? color : (MARK[color] ?? t[color])).items_center().justify_center().text_size(14).font_bold().text_color("#ffffff").child((shared("space.icons") ?? {})[w.id] ?? spaceAvatar(w.name)))
      .when(loud, el => el.child(div().absolute().top(-1).right(-1).size(11).rounded(6).border_2().border_color(t.canvas).bg(tone(t, w.status)))));
  }

  // Sessions in the header's count: running terminals (a split tab counts each), else tabs.
  sessionCount(sp) {
    const byTab = terminalPanes(panes());
    return sp.reduce((n, w) => n + (w.tabs ?? []).reduce((m, tab) => m + Math.max(1, (byTab.get(tab.id) ?? []).length), 0), 0);
  }

  // A pressed session that moves far enough becomes a drag: the drop zones open over the window.
  dragMove(e, cx) {
    const d = this.drag;
    if (!d) return;
    // A move with the button up: the press ended somewhere this never heard of.
    if (e.pressed_button !== "left") { this.drag = null; return; }
    if (d.started || Math.hypot(e.position.x - d.x, e.position.y - d.y) < 8) return;
    d.started = true;
    setShared("session.drag", { terminal: d.terminal, pane: d.pane, tab: d.tab, name: d.name, at: Date.now() });
    d.overlay = openOverlay({ mod: "session-drop", kind: "window", frame: "none", at: { x: 0, y: 0 }, width: 1, height: 1, props: { terminal: d.terminal, name: d.name } });
    cx.notify();
  }

  // The button came up over the list: a drag ends here without a drop.
  endDrag(cx) {
    const d = this.drag;
    this.drag = null;
    if (!d?.started) return;
    this.dragEnded = true;
    if (shared("session.drag")?.terminal === d.terminal) setShared("session.drag", null);
    if (d.overlay) closeOverlay(d.overlay);
    cx.notify();
  }

  render() {
    // The drop zones ended the drag (a drop, or let go outside them): stop showing the row as lifted.
    if (this.drag?.started && !shared("session.drag")) this.drag = null;
    const t = theme();
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const every = spaces(), own = hubCoordinator(), sp = every.filter(p => p.id !== own);
    const ids = new Set(every.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    const list = this.grouped(t, collapsed);
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    if (collapsed) return v_flex().size_full().min_h(0).items_center().gap(8)
      .child(iconButton(t, "space-new", "mods/workspace-chrome/plus.svg", "New space", () => run("space.new")))
      .child(v_flex().flex_1().min_h(0).w_full().gap(6).pb(12).overflow_y_scroll().track_scroll(this.scroll).children(list));
    const here = crewHere(), waiting = here.filter(a => a.status === "blocked").length, crew = here.length;
    const views = nesting() && feature("agents_tab");
    if (!views) this.view = "sessions";
    const shown = this.view === "agents" ? this.agentRows(t) : list;
    const nothing = this.query && !(this.view === "agents" ? shown.length : sp.some(w => this.matches(w.name, ...(w.tabs ?? []).map(tab => sessionName(tab, leadPanes(panes()).get(tab.id))))));
    return v_flex().size_full().min_h(0).text_size(13)
      .child(h_flex().flex_none().h(44).pl(views ? 12 : 16).pr(10).items_center().justify_between()
        .child(views ? viewButtons(t, this.view, { sessions: feature("session_counts") ? this.sessionCount(sp) : 0, agents: waiting || (feature("session_counts") ? crew : 0) }, waiting > 0,
          (id) => { this.view = id; localStorage.setItem("sessions.view", id); })
          : textTabs(t, "sessions-view", [{ id: "sessions", label: nesting() ? "Sessions" : "Spaces", count: feature("session_counts") ? (nesting() ? this.sessionCount(sp) : sp.length) : 0 }], "sessions", () => {}, 19, 16))
        .child(iconButton(t, "space-new", "mods/workspace-chrome/plus.svg", "New space", () => run("space.new"), { size: 32 })))
      .when(nesting(), el => el.child(div().flex_none().px(12).pt(4).pb(12)
        .child(well(t, "sessions-find", this.filter, { focused: this.filtering, height: 38, extra: this.query
          ? iconButton(t, "sessions-clear", "mods/workspace-chrome/x.svg", "Clear", () => { this.filter.set_value(""); this.query = ""; }, { size: 24, glyph: 13 }) : null }))))
      .child(v_flex().id("sessions-list").flex_1().min_h(0).px(12).pb(12).when(this.view === "agents", el => el.gap(7)).overflow_y_scrollbar().track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        .on_size_change((size, cx) => { setShared("sessions.room", Math.round(size.height / (settings().zoom || 1))); if (this.activeAt >= 0 && this.view === "sessions") { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; this.endDrag(cx); cx.notify(); })
        .on_mouse_move((e, cx) => this.dragMove(e, cx))
        .children(shown)
        .when(Boolean(nothing), el => el.child(div().px(6).py(10).text_size(12.5).text_color(t.muted).child(`Nothing called “${this.query}”.`)))
        .when(!this.query && this.view === "agents" && !shown.length, el => el.child(empty(t, "mods/hub/users.svg", "No agents yet", "Start one from the sheet below. It shows up here with what it's doing."))));
  }
}
