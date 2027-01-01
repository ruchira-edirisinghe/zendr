// Search, in two modes, opened by review-tabs as a popup with props { mode }:
//  - "all" (Alt+Space): one box for everything in Zendr: sessions, the repo's files,
//    commands (the app's and every mod's palette entries), Settings pages and features,
//    and notifications. Enter goes there, opens it or runs it.
//  - "code" (Ctrl+F): the text inside the repo's files (`git grep`), in the whole repo or
//    only the file the code view shows, with match case and regex switches. Enter opens
//    the file at that line in the code view.
// Tab switches between the two; ↑/↓ move; Esc closes.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, ScrollHandle } from "gpui-base";
import { readdir, readFile } from "fs/promises";
import { props, closeOverlay, run, exec, theme, shared, setShared, spaces, panes, focused, layout, commands, keys, appHome, settings } from "herdr";
import { fileIcon } from "./lang.js";
import { CONTROL, WORDS, bone, empty, pic, spinner, state, textTabs, tile, well } from "./ui.js";

const ICON = (name) => `mods/review-file/icons/${name}.svg`;
const MAX_FILES = 40000;
const MAX_LINES = 600; // code matches shown
const MAX_REPOS = 60;
const slash = (p) => String(p).split("\\").join("/").replace(/\/+$/, "");
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "target", "out", "vendor", "bin", "obj"]);
const LIMITS = { session: 8, file: 10, command: 8, setting: 6, note: 5 };
const GROUP_TITLES = { session: "Sessions", file: "Files", command: "Commands", setting: "Settings", note: "Notifications", code: "Code" };

const SETTINGS = [
  ["look", "Look", "theme appearance font size layout dark light"],
  ["features", "Features", "turn off on extras simple"],
  ["claude", "Claude mods", "plugins next steps session bridge model router claude code"],
  ["machines", "Machines", "ssh remote computers"],
  ["alerts", "Notifications", "alerts sounds do not disturb popups badge"],
  ["updates", "Updates", "version release"],
  ["privacy", "Privacy", "telemetry data"],
];
const FEATURES = [
  "Hub", "Notifications button", "Source control graph", "Explorer and code view", "New terminal buttons", "Arrange blocks",
  "Space details", "What each agent is doing", "Separate Agents list", "Session colours", "Session counts",
  "Editing", "File-type icons", "Language detection", "Ctrl + mouse wheel zoom", "VS Code extensions", "Shortcut hints",
  "Always show pane buttons", "Command search", "Workflows", "Ask AI for a command", "Launch configurations",
];
// What a session is called: the name you gave, else its agent's live title, else its program.
function nameOf(p, tab) {
  if (tab.named && tab.name !== p?.program?.name) return tab.name;
  const live = (p?.title ?? "").replace(/^(?:\[ [!.] \] |[^\p{L}\p{N}\p{Ps}\p{Pi}~/])+/u, "").trim();
  if (live && live !== p.terminal && !/^[~/]|^[A-Za-z]:\\/.test(live) && !live.includes("@") && live !== p.program?.name) return live;
  return p?.program?.name || tab.name;
}

// Every query word in the text, in any order; earlier, word-start and tighter matches rank higher.
function score(text, words) {
  if (!words.length) return 1;
  const low = text.toLowerCase();
  let s = 0;
  for (const w of words) {
    const i = low.indexOf(w);
    if (i < 0) return -1;
    s += i === 0 ? 6 : /[\s/._-]/.test(low[i - 1]) ? 4 : 1;
  }
  return s - low.length / 200;
}

const baseName = (p) => p.slice(p.lastIndexOf("/") + 1);
const dirName = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

export default class Search extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.mode = p.mode === "code" ? "code" : "all";
    this.query = "";
    this.at = 0;
    this.scope = _props?.scope === "file" ? "file" : "repo"; // code: "repo" | "file"
    this.matchCase = false;
    this.regex = false;
    this.files = [];
    this.commandList = [];
    this.code = { query: null, rows: [], note: null, busy: false, more: false };
    this.scroll = ScrollHandle.new();
    this.hint();
    this.input.focus();
    cx.timer.after(300, () => this.input.focus());
    this.handle = cx.focus_handle();
    // Alive, for review-tabs: the same key again closes this popup.
    const beat = () => setShared("search.open", { id: props()?.overlay, mode: this.mode, alive: Date.now() });
    beat();
    cx.timer.every(500, beat);
    // Where to search: the code view's repo, else the focused terminal's.
    const f = focused(), space = spaces().find((s) => s.id === f?.space);
    this.on = space?.machine ?? null;
    this.current = shared("review-file.current");
    cx.spawn(async (cx) => {
      await this.findRoot(f?.cwd ?? space?.folder ?? null);
      cx.notify();
      await Promise.all([this.loadFiles(), this.loadCommands()]);
      cx.notify();
      if (this.mode === "code" && this.query) this.runCode(cx);
    });
  }

  placeholder() {
    return this.mode === "code" ? "Search the code (Tab: search everything)" : "Search sessions, files, commands, settings… (Tab: search code)";
  }

  async findRoot(cwd) {
    const cur = this.current?.root;
    const dir = cur || cwd;
    this.root = dir;
    this.isGit = false;
    if (!dir) return;
    const r = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: dir, on: this.on, timeout: 8000 }).catch(() => null);
    if (r?.code === 0 && r.stdout.trim()) { this.root = r.stdout.trim().replace(/\\/g, "/"); this.isGit = true; }
    // A plain folder (say, one that holds many projects): search the git repos inside it, each
    // with its own .gitignore. Grepping the whole folder would crawl every node_modules.
    this.repos = this.isGit ? [""] : this.on ? [] : await this.findRepos(this.root);
    // The code view's file, from this root (the repo's top can sit above the code view's folder).
    this.filePath = null;
    if (this.current?.root && this.current?.path) {
      const full = `${slash(this.current.root)}/${this.current.path}`, base = `${slash(this.root)}/`;
      if (full.toLowerCase().startsWith(base.toLowerCase())) this.filePath = full.slice(base.length);
    }
  }

  // Git repos up to three folders down (relative paths; "" is the root itself).
  async findRepos(root) {
    const repos = [];
    const isDir = (e) => (typeof e.isDirectory === "function" ? e.isDirectory() : !!e.isDirectory);
    const walk = async (rel, depth) => {
      if (repos.length >= MAX_REPOS) return;
      let ents = [];
      try { ents = await readdir(rel ? `${root}/${rel}` : root, { withFileTypes: true }); } catch { return; }
      if (ents.some((e) => e.name === ".git")) { repos.push(rel); return; }
      if (depth >= 3) return;
      const dirs = ents.filter((e) => isDir(e) && !e.name.startsWith(".") && !SKIP_DIRS.has(e.name));
      await Promise.all(dirs.map((e) => walk(rel ? `${rel}/${e.name}` : e.name, depth + 1)));
    };
    await walk("", 0);
    return repos.sort();
  }

  // Runs git in each repo at once; the results keep their repo's path from the search root.
  async eachRepo(repos, args, timeout) {
    return Promise.all(repos.map(async (rel) => {
      const r = await exec("git", args(rel), { cwd: rel ? `${this.root}/${rel}` : this.root, on: this.on, timeout }).catch((e) => ({ code: 2, stdout: "", stderr: String(e?.message ?? e) }));
      return { rel, ...r };
    }));
  }

  async loadFiles() {
    if (!this.root) return;
    const out = await this.eachRepo(this.repos ?? [], () => ["ls-files", "--cached", "--others", "--exclude-standard"], 20000);
    const files = [];
    for (const r of out) {
      if (r.code !== 0) continue;
      for (const l of r.stdout.split("\n")) { const f = l.trim(); if (f) files.push(r.rel ? `${r.rel}/${f}` : f); }
    }
    this.files = [...new Set(files)].slice(0, MAX_FILES);
  }

  // The app's commands that need nothing more, and every mod's palette entries, with their keys.
  async loadCommands() {
    const bound = {};
    for (const k of keys()) if (!bound[k.action]) bound[k.action] = k.keys;
    const list = [];
    for (const c of commands()) {
      if (c.args.some((a) => a.required)) continue;
      list.push({ title: c.about.replace(/\.$/, ""), command: c.name, args: {}, words: c.name.replace(/[._]/g, " "), key: bound[c.name] });
    }
    const dir = `${appHome()}/mods`;
    let names = [];
    try { names = (await readdir(dir)).filter((n) => !n.startsWith(".")); } catch { /* none */ }
    for (const mod of names) {
      try {
        const entries = JSON.parse(await readFile(`${dir}/${mod}/mod.json`, "utf8")).palette;
        for (const e of Array.isArray(entries) ? entries : []) {
          if (!e?.title || !e.command || e.command === "review-tabs.search") continue;
          list.push({ title: e.title, command: e.command, args: e.args ?? {}, words: e.words ?? "", key: bound[e.command] });
        }
      } catch { /* unreadable: skipped */ }
    }
    this.commandList = list;
  }

  // ---- results ----------------------------------------------------------

  allItems() {
    const q = this.query.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
    const groups = { session: [], file: [], command: [], setting: [], note: [] };
    const sessionCount = spaces().reduce((n, s) => n + s.tabs.length, 0);
    for (const s of spaces()) for (const tab of s.tabs) {
      const here = panes().filter((p) => p.tab === tab.id), lead = here.find((p) => p.program?.agent) ?? here.find((p) => p.terminal);
      const agentNames = here.map((p) => p.program?.name ?? "").join(" "), title = nameOf(lead, tab);
      const sc = score(`${title} ${tab.name} ${s.name} ${agentNames} ${tab.status ?? ""}`, words);
      if (sc < 0) continue;
      const urgent = tab.status === "blocked" ? 5 : tab.status === "done" ? 2 : 0;
      groups.session.push({ kind: "session", score: sc + urgent, title, detail: s.name + (s.machine ? ` · ${s.machine}` : ""), status: tab.status, program: lead?.program, tab: tab.id });
    }
    if (words.length) {
      for (const path of this.files) {
        const sc = score(path, words);
        if (sc >= 0) groups.file.push({ kind: "file", score: sc + (score(baseName(path), words) >= 0 ? 3 : 0), title: baseName(path), detail: dirName(path), path });
        if (groups.file.length > 400) break;
      }
    }
    for (const c of this.commandList) {
      const sc = score(`${c.title} ${c.words} ${c.command}`, words);
      if (sc >= 0 && words.length) groups.command.push({ kind: "command", score: sc, title: c.title, detail: c.key ?? "", command: c });
    }
    if (words.length) {
      for (const [section, title, extra] of SETTINGS) {
        const sc = score(`${title} settings ${extra}`, words);
        if (sc >= 0) groups.setting.push({ kind: "setting", score: sc + 1, title: `Settings → ${title}`, detail: "", section });
      }
      for (const name of FEATURES) {
        const sc = score(`${name} feature switch`, words);
        if (sc >= 0) groups.setting.push({ kind: "setting", score: sc, title: name, detail: "Settings → Features", section: "features" });
      }
      for (const n of (shared("inbox.log") ?? []).slice(0, 200)) {
        const sc = score(`${n.title ?? ""} ${n.body ?? ""} ${n.space_name ?? ""}`, words);
        if (sc >= 0) groups.note.push({ kind: "note", score: sc, title: n.title || "Notification", detail: n.body ?? "", note: n });
      }
    }
    const out = [];
    if (words.length) out.push({ kind: "code", title: `Search the code for “${this.query.trim()}”`, detail: "Ctrl+F" });
    for (const g of ["session", "file", "command", "setting", "note"]) {
      const list = groups[g].sort((a, b) => b.score - a.score).slice(0, words.length ? LIMITS[g] : g === "session" ? 12 : 0);
      if (list.length) out.push({ head: GROUP_TITLES[g] + (g === "session" && !words.length ? ` · ${sessionCount}` : "") }, ...list);
    }
    return out;
  }

  // ---- code search ------------------------------------------------------

  schedule(cx) {
    if (this.mode !== "code") return;
    const at = (this.typedAt = Date.now());
    cx.timer.after(220, (cx) => { if (this.typedAt === at) this.runCode(cx); });
  }

  runCode(cx) {
    const q = this.query;
    if (!q.trim() || !this.root) { this.code = { query: q, rows: [], note: null, busy: false, more: false }; cx.notify(); return; }
    const file = this.scope === "file" ? this.filePath : null;
    // One file: the repo that holds it (or the bare folder). Otherwise every repo.
    const owner = file ? (this.repos ?? []).filter((rel) => !rel || file.startsWith(`${rel}/`)).sort((a, b) => b.length - a.length)[0] : null;
    const repos = file ? [owner ?? ""] : this.repos ?? [];
    if (!repos.length) { this.code = { query: q, rows: [], note: "No git repos in this folder to search. Open a terminal or a file inside a project.", busy: false, more: false }; cx.notify(); return; }
    const args = (rel) => {
      const a = ["grep", "-n", "-I", "--no-color", "-m", "200"];
      if (file && owner == null) a.push("--no-index");
      else if (!file) a.push("--untracked");
      if (!this.matchCase) a.push("-i");
      a.push(this.regex ? "-E" : "-F", "-e", q, "--");
      if (file) a.push(rel ? file.slice(rel.length + 1) : file);
      return a;
    };
    this.code = { ...this.code, busy: true };
    const ask = (this.codeAsk = (this.codeAsk ?? 0) + 1);
    cx.spawn(async (cx) => {
      const out = await this.eachRepo(repos, args, 30000);
      if (ask !== this.codeAsk) return;
      const lines = [];
      for (const r of out) for (const l of r.stdout.split("\n")) if (l) lines.push(r.rel ? `${r.rel}/${l}` : l);
      const r = out.find((x) => x.code > 1) ?? { code: 0, stderr: "" };
      const rows = [];
      let last = null, files = 0;
      for (const l of lines.slice(0, MAX_LINES)) {
        const m = /^(.*?):(\d+):(.*)$/.exec(l);
        if (!m) continue;
        const [, path, line, text] = m;
        if (path !== last) { rows.push({ kind: "codefile", title: baseName(path), detail: dirName(path), path }); last = path; files++; }
        rows.push({ kind: "match", path, line: Number(line), text: text.replace(/\t/g, "  ").slice(0, 400) });
      }
      const note = r.code > 1 ? (r.stderr.trim().split("\n")[0] || "git grep failed") : !rows.length ? `Nothing matches “${q}”${file ? ` in ${baseName(file)}` : ""}.` : null;
      this.code = { query: q, rows, note, busy: false, more: lines.length > MAX_LINES, count: Math.min(lines.length, MAX_LINES), files };
      this.at = Math.min(this.at, Math.max(0, rows.length - 1));
      cx.notify();
    });
  }

  items() {
    return this.mode === "code" ? this.code.rows : this.allItems();
  }

  // ---- actions ----------------------------------------------------------

  close() { setShared("search.open", null); closeOverlay(props()?.overlay); }

  // An input keeps the hint it was made with, so another hint is another input, with what you wrote.
  hint() {
    const input = InputState.new({ placeholder: this.placeholder(), value: this.input?.value() ?? "" });
    input.on("change", (_e, cx) => { if (input !== this.input) return; this.query = input.value(); this.at = 0; this.schedule(cx); cx.notify(); });
    input.on("submit", (_e, cx) => this.enter(cx));
    this.input = input;
  }

  setMode(mode, cx) {
    this.mode = mode;
    this.at = 0;
    this.hint();
    if (mode === "code") this.runCode(cx);
    this.input.focus();
    cx.notify();
  }

  enter(cx) {
    const list = this.items().filter((it) => !it.head);
    const it = list[this.at];
    if (it) this.pick(it, cx);
  }

  pick(it, cx) {
    if (it.kind === "code") { this.setMode("code", cx); return; }
    this.close();
    if (it.kind === "session") run("tab.select", { id: it.tab });
    else if (it.kind === "file" || it.kind === "codefile") this.openFile(it.path, null);
    else if (it.kind === "match") this.openFile(it.path, it.line);
    else if (it.kind === "command") run(it.command.command, it.command.args ?? {});
    else if (it.kind === "setting") run("app.settings", { section: it.section });
    else if (it.kind === "note") { if (it.note.tab) run("tab.select", { id: it.note.tab }); else run("review-tabs.inbox"); }
  }

  // In the layout's code view (shown if hidden), else one beside the terminal.
  openFile(path, line) {
    const file = { root: this.root, path, on: this.on, isGit: this.isGit };
    const block = (function find(node) {
      if (node?.id === "code" && node.content?.mod === "review-file") return node;
      for (const child of node?.children ?? []) { const found = find(child); if (found) return found; }
      return null;
    })(layout());
    const tab = focused()?.tab, view = tab && panes().find((p) => p.tab === tab && p.mod === "review-file");
    const at = Date.now();
    if (block) {
      if (block.hidden) run("layout.show", { id: "code" });
      setShared("review-file.goto", { ...file, target: "layout", pin: true, line: line ?? undefined, at });
    } else if (view) setShared("review-file.goto", { ...file, tab, pin: true, line: line ?? undefined, at });
    else run("pane.split", { direction: "right", mod: "review-file", props: { ...file, line } });
  }

  move(by, list, cx) {
    const pickable = list.filter((it) => !it.head).length;
    this.at = Math.max(0, Math.min(pickable - 1, this.at + by));
    // The child index of the selected row (group titles are children too).
    let n = -1, child = 0;
    for (let i = 0; i < list.length; i++) { if (!list[i].head) n++; if (n === this.at) { child = i; break; } }
    this.scroll.scroll_to_item(child);
    cx.notify();
  }

  // ---- view -------------------------------------------------------------

  highlight(text, t) {
    const q = this.code.query ?? "";
    let start = -1, len = 0;
    if (this.regex) {
      try { const m = new RegExp(q, this.matchCase ? "" : "i").exec(text); if (m) { start = m.index; len = m[0].length; } } catch { /* no highlight */ }
    } else {
      start = (this.matchCase ? text : text.toLowerCase()).indexOf(this.matchCase ? q : q.toLowerCase());
      len = q.length;
    }
    const trimmed = text.trimStart(), cut = text.length - trimmed.length;
    if (start < 0 || !len) return h_flex().min_w(0).child(div().truncate().child(trimmed));
    const s = Math.max(0, start - cut), lead = trimmed.slice(0, s);
    // Long lines keep the match in view.
    const before = lead.length > 60 ? "…" + lead.slice(-50) : lead;
    return h_flex().min_w(0).overflow_hidden()
      .child(div().flex_none().child(before))
      .child(div().flex_none().rounded(3).bg(t.accent + "40").text_color(t.foreground).child(trimmed.slice(s, s + len)))
      .child(div().truncate().child(trimmed.slice(s + len)));
  }

  // A small switch beside the box: white when on.
  chip(t, id, label, on, tip, action) {
    return h_flex().id(id).role("button").aria_selected(on).h(30).px(10).flex_none().items_center().rounded(CONTROL).text_size(12.5).font_semibold().cursor_pointer().tooltip(tip)
      .border_1().border_color(on ? t.solid : t.input).bg(on ? t.solid : "#00000000").text_color(on ? t.solid_foreground : t.muted)
      .when(!on, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground))).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => action(cx)).child(label);
  }

  render(cx) {
    const t = theme(), mono = settings().font_family ?? "JetBrains Mono";
    const list = this.items();
    const pickable = list.filter((it) => !it.head).length;
    this.at = Math.min(this.at, Math.max(0, pickable - 1));
    let n = -1;
    const fileName = this.current?.path ? baseName(this.current.path) : null;
    const row = (it, i) => {
      if (it.head) return div().flex_none().px(12).pt(14).pb(6).text_size(13).font_semibold().text_color(t.muted).child(it.head);
      const idx = ++n, on = idx === this.at;
      const base = h_flex().id(`srch-${i}`).w_full().flex_none().px(12).gap(12).items_center().rounded(CONTROL + 2).cursor_pointer()
        .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(on ? t.selected : t.hover))
        .on_click((_e, cx) => this.pick(it, cx));
      if (it.kind === "match") {
        return base.h(30).pl(38).font_family(mono).text_size(12.5)
          .child(div().w(42).flex_none().text_color(t.dim).child(String(it.line)))
          .child(div().flex_1().min_w(0).text_color(t.muted).child(this.highlight(it.text, t)));
      }
      let glyph, color = t.muted;
      if (it.kind === "session") { glyph = ICON("terminal"); color = it.status === "blocked" ? t.blocked : it.status === "working" ? t.working ?? t.accent : it.status === "done" ? t.done ?? t.accent : t.muted; }
      else if (it.kind === "file" || it.kind === "codefile") { const f = fileIcon(it.path); glyph = f.icon; color = f.color; }
      else if (it.kind === "command") glyph = ICON("keyboard");
      else if (it.kind === "setting") glyph = ICON("gear");
      else if (it.kind === "note") glyph = "mods/review-tabs/bell.svg";
      else if (it.kind === "code") { glyph = ICON("search"); color = t.accent; }
      return base.h(it.kind === "codefile" ? 36 : 44)
        .child(it.kind === "codefile" ? svg(glyph).size(16).flex_none().text_color(color) : tile(t, it.kind === "session" ? pic(t, it.program, 16) : svg(glyph).size(15).text_color(color), 30))
        .child(h_flex().flex_1().min_w(0).gap(9).items_center()
          .child(div().flex_none().max_w(340).truncate().text_size(14).font_medium().text_color(t.foreground).when(it.kind === "codefile", (el) => el.font_semibold()).child(it.title))
          .when(Boolean(it.detail), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.dim).child(it.detail))))
        .when(Boolean(WORDS[it.status]), (el) => el.child(state(t, it.status)))
        .when(on, (el) => el.child(svg("mods/workspace-chrome/chevron-right.svg").size(13).flex_none().text_color(t.dim)));
    };
    const codeInfo = this.mode !== "code" ? null
      : this.code.busy ? "Searching…"
      : this.code.note ? this.code.note
      : this.code.rows.length ? `${this.code.count}${this.code.more ? "+" : ""} matches in ${this.code.files} file${this.code.files === 1 ? "" : "s"}${this.code.more ? " (showing the first)" : ""}`
      : this.root ? `In ${baseName(this.root) || this.root}${this.isGit ? "" : ` · ${this.repos?.length ?? 0} repos`}${this.scope === "file" && fileName ? ` · ${fileName}` : ""}` : "Open a terminal or a file in a folder to search its code.";
    return v_flex().id("search").track_focus(this.handle).size_full().min_h(0).rounded(15).bg(t.popover).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "escape") this.close();
        else if (e.key === "down") this.move(1, list, cx);
        else if (e.key === "up") this.move(-1, list, cx);
        else if (e.key === "pagedown") this.move(10, list, cx);
        else if (e.key === "pageup") this.move(-10, list, cx);
        else if (e.key === "enter") this.enter(cx);
        else if (e.key === "tab") this.setMode(this.mode === "code" ? "all" : "code", cx);
        else if (e.keystroke === "alt-c" && this.mode === "code") { this.matchCase = !this.matchCase; this.runCode(cx); }
        else if (e.keystroke === "alt-r" && this.mode === "code") { this.regex = !this.regex; this.runCode(cx); }
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      // What to search: everything, or the code
      .child(h_flex().flex_none().px(20).pt(18).pb(12).gap(8).items_center()
        .child(textTabs(t, "srch-mode", [{ id: "all", label: "Everything" }, { id: "code", label: "Code" }], this.mode, (m, cx) => this.setMode(m, cx)))
        .child(div().flex_1())
        .when(this.mode === "code", (el) => el
          .when(Boolean(fileName), (el) => el
            .child(this.chip(t, "srch-scope-file", "This file", this.scope === "file", `Search only ${fileName}`, (cx) => { this.scope = this.scope === "file" ? "repo" : "file"; this.runCode(cx); cx.notify(); })))
          .child(this.chip(t, "srch-case", "Aa", this.matchCase, "Match case (Alt+C)", (cx) => { this.matchCase = !this.matchCase; this.runCode(cx); cx.notify(); }))
          .child(this.chip(t, "srch-regex", ".*", this.regex, "Regular expression (Alt+R)", (cx) => { this.regex = !this.regex; this.runCode(cx); cx.notify(); }))))
      // Box
      .child(div().flex_none().px(16).pb(8)
        .child(well(t, "srch-box", this.input, { focused: true, height: 44, size: 15, icon: ICON(this.mode === "code" ? "code" : "search"), extra: this.code.busy && this.mode === "code" ? spinner(t, 15) : null })))
      .when(Boolean(codeInfo), (el) => el.child(div().px(20).pb(6).text_size(12.5).text_color(this.code.note && this.mode === "code" ? t.muted : t.dim).child(codeInfo)))
      // Results
      .child(v_flex().id("srch-list").flex_1().min_h(0).overflow_y_scroll().track_scroll(this.scroll).px(10).pb(6)
        .when(this.mode === "code" && this.code.busy && !this.code.rows.length, (el) => el.children(Array.from({ length: 7 }, (_, i) => h_flex().h(32).px(12).gap(14).items_center()
          .child(bone(t, `srch-b${i}`, 22, 9, i)).child(bone(t, `srch-c${i}`, 180 + (i * 73) % 220, 9, i)))))
        .children(list.map(row))
        .when(!list.length && this.mode === "all", (el) => el.child(empty(t, ICON("search"), this.query.trim() ? "Nothing matches" : "Search everything",
          this.query.trim() ? "Try fewer or other words, or search the code with Tab." : "Type to search your sessions, files, commands and settings."))))
      // Footer
      .child(h_flex().h(38).flex_none().px(20).gap(16).items_center().text_size(12).text_color(t.dim)
        .child("↑↓ Move").child("Enter Open").child("Tab " + (this.mode === "code" ? "Everything" : "Code")).child(div().flex_1())
        .child(this.root ? baseName(this.root) : ""));
  }
}
