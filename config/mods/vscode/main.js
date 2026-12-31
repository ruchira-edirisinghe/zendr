// VS Code extensions in Zendr: the parts an extension declares, used without VS Code.
//   Themes     A colour theme becomes a Zendr theme (themes/vscode-<name>.json): the window,
//              the terminal's 16 colours, and the code view's syntax colours (vscode/syntax.json).
//   Languages  Languages and file associations (vscode/languages.json) teach the code view
//              new file types, for its language picker, status bar and icons.
// Extensions that run code (commands, language servers, debuggers, views) need VS Code's
// extension host, a Node.js runtime with the whole VS Code API, which Zendr doesn't have;
// they're listed, marked as such, and can be opened in VS Code.
// Found in: ~/.vscode/extensions (and Insiders, VSCodium, Cursor), VS Code's built-ins, and
// the ones added here from Open VSX (store.js).
// Opened with `mod.open vscode` (the palette's "VS Code extensions", the code view's button).
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, InputState } from "gpui-base";
import { readdir } from "fs/promises";
import { props, closeOverlay, exec, readTextFile, writeTextFile, home, appHome, theme, run } from "herdr";
import { CARD, CONTROL, arrive, bone, boneRows, chips, empty, feature, heading, iconButton, ink, outline, row, spinner, textTabs, toggle, well } from "./ui.js";
import * as store from "./store.js";
import { themeThumb } from "./thumbs.js";

const windows = store.windows;

const ICON = name => `mods/review-file/icons/${name}.svg`;
const CHECK = "mods/workspace-chrome/check.svg";
const MAX_EXTENSIONS = 400, MAX_INCLUDES = 4;
const TOPIC_CHIPS = store.TOPICS.map(([id, label]) => ({ id: id || "all", label })), SORT_CHIPS = store.SORTS.map(([id, label]) => ({ id, label }));
const note = (t, text) => div().flex_none().pt(4).text_size(12).line_height("17px").text_color(t.dim).child(text);
function openLink(url) {
  if (windows()) exec("rundll32", ["url.dll,FileProtocolHandler", url]);
  else exec("sh", ["-c", 'command -v open >/dev/null && open "$1" || xdg-open "$1"', "open", url]);
}

// JSON with comments and trailing commas (VS Code's own files), as plain JSON.
function parseJsonc(text) {
  let out = "", i = 0, inString = false;
  while (i < text.length) {
    const ch = text[i], next = text[i + 1];
    if (inString) {
      out += ch;
      if (ch === "\\") { out += next ?? ""; i += 2; continue; }
      if (ch === "\"") inString = false;
      i++; continue;
    }
    if (ch === "\"") { inString = true; out += ch; i++; continue; }
    if (ch === "/" && next === "/") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (ch === "/" && next === "*") { const end = text.indexOf("*/", i + 2); i = end < 0 ? text.length : end + 2; continue; }
    out += ch; i++;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}
const join = (...parts) => parts.join("/").replace(/\\/g, "/").replace(/\/+/g, "/");
const dirname = p => p.replace(/\\/g, "/").replace(/\/[^/]*$/, "");
// A theme file's include (relative to `from`), kept inside its extension's folder `base`.
function inside(base, rel, from = base) {
  const parts = [];
  for (const seg of join(from, rel).split("/")) {
    if (seg === "..") parts.pop(); else if (seg !== ".") parts.push(seg);
  }
  const path = parts.join("/"), root = base.replace(/\\/g, "/").replace(/\/+$/, "") + "/";
  return path.startsWith(root) ? path : null;
}
const hex6 = v => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const hexAny = v => typeof v === "string" && /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v);
function expand(v) {
  if (!hexAny(v)) return null;
  let h = v.slice(1);
  if (h.length <= 4) h = [...h].map(c => c + c).join("");
  return "#" + h.toLowerCase();
}
// #rrggbbaa over a background, as #rrggbb.
function solid(v, bg) {
  const h = expand(v);
  if (!h) return null;
  if (h.length === 7) return h;
  const a = parseInt(h.slice(7, 9), 16) / 255, b = expand(bg) ?? "#000000";
  const mix = i => Math.round(parseInt(h.slice(i, i + 2), 16) * a + parseInt(b.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, "0");
  return "#" + mix(1) + mix(3) + mix(5);
}
const DARK = ["#1e1e1e", "#f14c4c", "#23d18b", "#f5f543", "#3b8eea", "#d670d6", "#29b8db", "#cccccc", "#666666", "#f14c4c", "#23d18b", "#f5f543", "#3b8eea", "#d670d6", "#29b8db", "#e5e5e5"];
const LIGHT = ["#000000", "#cd3131", "#00bc00", "#949800", "#0451a5", "#bc05bc", "#0598bc", "#555555", "#666666", "#cd3131", "#14ce14", "#b5ba00", "#0451a5", "#bc05bc", "#0598bc", "#a5a5a5"];
const ANSI = ["Black", "Red", "Green", "Yellow", "Blue", "Magenta", "Cyan", "White"];

// The syntax colour for each kind of token: the first scope a rule colours, most specific first.
const SCOPES = {
  keyword: ["keyword.control", "keyword", "storage.modifier", "storage"],
  string: ["string.quoted", "string"],
  comment: ["comment.line", "comment"],
  function: ["entity.name.function", "support.function", "meta.function-call"],
  type: ["entity.name.type", "entity.name.class", "support.type", "support.class", "storage.type"],
  number: ["constant.numeric", "constant"],
  constant: ["constant.language", "support.constant", "constant"],
  boolean: ["constant.language.boolean", "constant.language"],
  variable: ["variable.other", "variable"],
  operator: ["keyword.operator"],
};
function syntaxColors(tokenColors, fg) {
  const rules = [];
  for (const r of Array.isArray(tokenColors) ? tokenColors : []) {
    const color = expand(r?.settings?.foreground);
    if (!color) continue;
    const scopes = Array.isArray(r.scope) ? r.scope : typeof r.scope === "string" ? r.scope.split(",") : [];
    for (const s of scopes) rules.push([s.trim(), color.slice(0, 7)]);
  }
  const out = {};
  for (const [kind, wanted] of Object.entries(SCOPES)) {
    for (const scope of wanted) {
      // An exact rule, else one for a parent scope ("keyword" covers "keyword.control").
      const hit = rules.find(([s]) => s === scope) ?? rules.find(([s]) => scope.startsWith(s + ".") && !s.includes(" "));
      if (hit && hit[1] !== fg) { out[kind] = hit[1]; break; }
    }
  }
  return out;
}

// A VS Code theme's colours as a Zendr theme's: { out, light, fg }.
function zendrTheme(k, type, ui) {
  const light = (type ?? (ui === "vs" || ui === "hc-light" ? "light" : "dark")) === "light";
  const fallback = light ? LIGHT : DARK;
  const bg = solid(k["editor.background"], light ? "#ffffff" : "#000000") ?? solid(k["terminal.background"], "#000000") ?? (light ? "#ffffff" : "#1e1e1e");
  const fg = solid(k["editor.foreground"], bg) ?? solid(k.foreground, bg) ?? solid(k["terminal.foreground"], bg) ?? (light ? "#333333" : "#d4d4d4");
  const ansi = [];
  for (let i = 0; i < 16; i++) ansi.push(solid(k[`terminal.ansi${i < 8 ? "" : "Bright"}${ANSI[i % 8]}`], bg) ?? fallback[i]);
  const out = {
    background: bg, foreground: fg,
    selection: solid(k["editor.selectionBackground"], bg) ?? solid(k["terminal.selectionBackground"], bg) ?? (light ? "#add6ff" : "#264f78"),
    cursor: solid(k["editorCursor.foreground"], bg) ?? solid(k["terminalCursor.foreground"], bg) ?? fg,
    ansi, colors: {},
  };
  // The window's own colours, where the theme sets them.
  const pick = (key, ...names) => { for (const n of names) { const v = expand(k[n]); if (v) { out.colors[key] = v; return; } } };
  pick("accent", "focusBorder", "button.background", "activityBarBadge.background");
  pick("chrome", "sideBar.background", "titleBar.activeBackground");
  pick("border", "panel.border", "sideBar.border", "editorGroup.border", "contrastBorder");
  pick("selected", "list.activeSelectionBackground", "list.inactiveSelectionBackground");
  pick("hover", "list.hoverBackground");
  for (const key of Object.keys(out.colors)) if (out.colors[key].length === 9 && key === "chrome") out.colors[key] = solid(out.colors[key], bg);
  return { out, light, fg };
}
// The same colours by what they're for, for a drawing of it (thumbs.js).
function drawing(k, tokens, type, ui) {
  const { out, light, fg } = zendrTheme(k ?? {}, type, ui), code = syntaxColors(tokens, fg), a = out.ansi;
  return { bg: out.background, side: solid(out.colors.chrome, out.background) ?? out.background, fg, dim: solid(fg + "66", out.background), line: solid(out.colors.border, out.background), accent: solid(out.colors.accent, out.background) ?? a[4], light,
    keyword: code.keyword ?? a[5], string: code.string ?? a[2], func: code.function ?? a[4], type: code.type ?? a[3], number: code.number ?? a[1], comment: code.comment ?? solid(fg + "80", out.background) };
}
const readTheme = (text, ui) => { const d = parseJsonc(text); return drawing(d.colors, d.tokenColors, d.type, ui); };

export default class VsCode extends View {
  init(_props, cx) {
    this.extensions = []; this.tab = props()?.tab ?? "find"; this.busy = null; this.message = null; this.loading = true;
    this.query = ""; this.pics = {}; this.looks = {}; this.drawn = {}; this.doing = {}; this.said = {}; this.updates = {}; this.needsCode = new Set(); this.code = null; this.sure = null;
    this.find = { q: "", topic: "Themes", sort: "downloadCount", items: null, total: 0, next: 0, loading: false, error: null };
    this.input = InputState.new({ placeholder: "Search by name, colour or language" });
    this.input.on("change", (_e, cx) => {
      this.query = this.input.value();
      const q = this.query.trim();
      // Asked once the typing pauses.
      if (this.tab === "find" && q !== this.find.q) cx.timer.after(350, (cx) => { if (this.query.trim() === q && this.find.q !== q && this.tab === "find") { this.find.q = q; this.look(cx); } });
      cx.notify();
    });
    this.handle = cx.focus_handle();
    this.input.focus();
    this.windows = windows();
    if (this.tab === "find") this.look(cx);
    cx.spawn(async cx => {
      try { [this.code] = await Promise.all([store.codeCommand().catch(() => null), this.scan()]); } catch (e) { this.message = { error: true, text: String(e?.message ?? e) }; }
      this.loading = false;
      const saved = await readTextFile(`${appHome()}/vscode/languages.json`).catch(() => null);
      try { const d = saved && JSON.parse(saved); this.languagesOn = Boolean(d && d.enabled !== false); this.languageCount = d?.languages?.length ?? 0; } catch { this.languagesOn = false; }
      const syn = await readTextFile(`${appHome()}/vscode/syntax.json`).catch(() => null);
      try { const d = syn && JSON.parse(syn); this.syntaxFrom = d?.enabled !== false ? d?.name ?? null : null; } catch { this.syntaxFrom = null; }
      if (this.tab === "yours") this.check(cx);
      cx.notify();
    });
  }

  // Folders holding extensions: the user's (several VS Code builds) and VS Code's built-ins.
  async roots() {
    const h = home().replace(/\\/g, "/");
    const out = [".vscode", ".vscode-insiders", ".vscode-oss", ".cursor", ".windsurf"].map(d => ({ path: `${h}/${d}/extensions`, builtin: false, vscode: d === ".vscode" }));
    out.unshift({ path: store.ownRoot(), builtin: false, own: true });
    if (this.windows) {
      const local = h + "/AppData/Local/Programs";
      const bases = [`${local}/Microsoft VS Code`, `${local}/Microsoft VS Code Insiders`, "C:/Program Files/Microsoft VS Code"];
      const inside = await Promise.all(bases.map((base) => this.list(base)));
      for (const [i, base] of bases.entries()) {
        // Newer installs keep the app in a folder named after the build.
        for (const d of inside[i]) out.push({ path: d === "resources" ? `${base}/resources/app/extensions` : `${base}/${d}/resources/app/extensions`, builtin: true });
      }
    } else {
      for (const p of ["/Applications/Visual Studio Code.app/Contents/Resources/app/extensions", "/usr/share/code/resources/app/extensions", "/opt/visual-studio-code/resources/app/extensions", "/usr/lib/code/extensions"]) out.push({ path: p, builtin: true });
    }
    return out;
  }

  // A folder's sub-folders. PowerShell gets the path as a single-quoted literal (its quotes,
  // curly ones included, doubled), the way the Files panel passes paths; sh as an argument.
  async list(path) {
    // Straight away where this window may read (then a failure means it isn't there), else
    // through the system's own listing.
    try { return (await readdir(path)).slice(0, 2000); } catch (e) { if (!/outside every granted/.test(String(e?.message ?? e))) return []; }
    try {
      const literal = "'" + path.replace(/['‘’‚‛]/g, "$&$&") + "'";
      const r = this.windows
        ? await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) if (Test-Path -LiteralPath $p -PathType Container) { Get-ChildItem -LiteralPath $p -Directory -Name } } " + literal], { timeout: 15000 })
        : await exec("sh", ["-c", 'for d in "$1"/*/; do [ -d "$d" ] && basename "$d"; done', "list", path], { timeout: 15000 });
      return r.code === 0 ? r.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 2000) : [];
    } catch { return []; }
  }

  // justOwn: only the ones added here changed, so the others stay as they were read.
  scan(justOwn = false) {
    // One after another: two at once would each keep what it saw at its start.
    const next = (this.scanning ?? Promise.resolve()).catch(() => {}).then(() => this.scanNow(justOwn));
    this.scanning = next;
    return next;
  }
  async scanNow(justOwn) {
    const found = new Map(justOwn ? this.extensions.filter((e) => !e.own).map((e) => [e.id, e]) : []);
    const roots = justOwn ? [{ path: store.ownRoot(), builtin: false, own: true }] : await this.roots(), dirs = await Promise.all(roots.map((r) => this.list(r.path)));
    for (const [i, root] of roots.entries()) {
      for (const dir of dirs[i]) {
        if (found.size >= MAX_EXTENSIONS) break;
        if (dir.startsWith(".")) continue;
        const folder = `${root.path}/${dir}${root.own ? "/extension" : ""}`;
        const text = await readTextFile(`${folder}/package.json`).catch(() => null);
        if (!text) continue;
        let pkg;
        try { pkg = JSON.parse(text); } catch { continue; }
        const c = pkg.contributes ?? {};
        const themes = (Array.isArray(c.themes) ? c.themes : []).filter(t => t && typeof t.path === "string");
        const languages = (Array.isArray(c.languages) ? c.languages : []).filter(l => l && typeof l.id === "string");
        // Built-ins with nothing for Zendr are noise.
        if (root.builtin && !themes.length && !languages.length) continue;
        let nls = null;
        if (JSON.stringify(pkg).includes("\"%")) {
          const n = await readTextFile(`${folder}/package.nls.json`).catch(() => null);
          try { nls = n ? JSON.parse(n) : null; } catch { nls = null; }
        }
        const word = v => typeof v === "string" && /^%.+%$/.test(v) ? (nls?.[v.slice(1, -1)]?.message ?? nls?.[v.slice(1, -1)] ?? v) : v;
        const id = `${pkg.publisher ?? "vscode"}.${pkg.name ?? dir}`.toLowerCase();
        const ext = {
          id, folder, builtin: root.builtin, own: Boolean(root.own), vscode: Boolean(root.vscode), at: [pkg.publisher, pkg.name], version: String(pkg.version ?? ""),
          name: String(word(pkg.displayName) || pkg.name || dir), publisher: String(pkg.publisher ?? (root.builtin ? "Built in" : "")),
          description: String(word(pkg.description) ?? ""),
          icon: !root.own && /\.(png|jpe?g|webp)$/i.test(pkg.icon ?? "") ? inside(folder, pkg.icon) : null,
          themes: themes.map(t => ({ label: String(word(t.label) || t.id || t.path), ui: t.uiTheme ?? "vs-dark", path: t.path })),
          languages: languages.map(l => ({ id: l.id, name: String(word(l.aliases?.[0]) || l.id), extensions: l.extensions ?? [], filenames: l.filenames ?? [] })),
          grammars: Array.isArray(c.grammars) ? c.grammars.length : 0, snippets: Array.isArray(c.snippets) ? c.snippets.length : 0,
          runs: Boolean(pkg.main || pkg.browser), commands: Array.isArray(c.commands) ? c.commands.length : 0,
        };
        // Several versions of one extension: keep the newest.
        const old = found.get(id);
        if (!old || (!ext.builtin && old.builtin) || ext.version.localeCompare(old.version, undefined, { numeric: true }) > 0) found.set(id, ext);
      }
    }
    this.extensions = [...found.values()].sort((a, b) => Number(a.builtin) - Number(b.builtin) || a.name.localeCompare(b.name));
  }

  // Reads a theme file, following its "include" chain (inside the extension's folder).
  async loadTheme(ext, rel) {
    let colors = {}, tokens = [], type = null, path = inside(ext.folder, rel), depth = 0;
    const chain = [];
    while (path && depth++ < MAX_INCLUDES) {
      const text = await readTextFile(path);
      if (text === null) throw new Error(`Can't read ${rel}`);
      const data = parseJsonc(text);
      chain.unshift(data);
      path = typeof data.include === "string" ? inside(ext.folder, data.include, dirname(path)) : null;
    }
    for (const d of chain) {
      colors = { ...colors, ...(d.colors ?? {}) };
      tokens = [...tokens, ...(Array.isArray(d.tokenColors) ? d.tokenColors : [])];
      type = d.type ?? type;
    }
    return { colors, tokens, type };
  }

  // A VS Code theme, as a Zendr theme plus code colours, and switches to it.
  async applyTheme(ext, t) {
    const { colors: k, tokens, type } = await this.loadTheme(ext, t.path);
    const { out, light, fg } = zendrTheme(k, type, t.ui);
    const slug = ("vscode-" + t.label).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
    const dir = appHome();
    await this.write(`${dir}/themes/${slug}.json`, JSON.stringify(out, null, 2) + "\n");
    await this.write(`${dir}/vscode/syntax.json`, JSON.stringify({ name: t.label, from: ext.id, enabled: true, colors: syntaxColors(tokens, fg) }, null, 2) + "\n");
    run("app.theme", { name: slug });
    // Zendr keeps a light and a dark theme and shows one by appearance: show the one just picked.
    await this.setAppearance(light ? "light" : "dark");
    this.syntaxFrom = t.label;
    return slug;
  }

  async setAppearance(want) {
    const path = `${appHome()}/settings.json`, text = await readTextFile(path).catch(() => null);
    if (text === null) return;
    let data;
    try { data = JSON.parse(text); } catch { return; }
    if (data.appearance === want) return;
    data.appearance = want;
    await writeTextFile(path, JSON.stringify(data, null, 2) + "\n", text).catch(() => null);
  }

  // Writes a file of ours, whatever was there (these are generated).
  async write(path, text) {
    const old = await readTextFile(path).catch(() => null);
    await writeTextFile(path, text, old);
  }

  async setLanguages(on) {
    const languages = [];
    if (on) for (const ext of this.extensions) for (const l of ext.languages) {
      if (!l.extensions.length && !l.filenames.length && ext.builtin) continue;
      languages.push({ id: l.id, name: l.name, extensions: l.extensions.slice(0, 50), filenames: l.filenames.slice(0, 50), from: ext.id });
    }
    await this.write(`${appHome()}/vscode/languages.json`, JSON.stringify({ enabled: on, languages }, null, 2) + "\n");
    this.languagesOn = on; this.languageCount = languages.length;
  }

  async resetSyntax() {
    await this.write(`${appHome()}/vscode/syntax.json`, JSON.stringify({ enabled: false }, null, 2) + "\n");
    this.syntaxFrom = null;
  }

  // ---- Open VSX ----
  // Reads the list again from its start, or its next page. A slow answer to an older question
  // is dropped.
  look(cx, more = false) {
    const f = this.find, asked = `${f.q}|${f.topic}|${f.sort}`;
    if (more && f.loading) return;
    f.loading = true; f.error = null; f.asked = asked;
    if (!more) { f.items = null; f.total = 0; f.next = 0; }
    cx.spawn(async (cx) => {
      try {
        const r = await store.search({ q: f.q, topic: f.topic, sort: f.sort, offset: f.next });
        if (f.asked !== asked) return;
        const had = new Set((f.items ?? []).map((e) => e.id));
        f.items = [...(f.items ?? []), ...r.items.filter((e) => !had.has(e.id))];
        f.next += store.PAGE; f.total = r.total;
      } catch (e) { if (f.asked !== asked) return; f.error = String(e?.message ?? e); }
      f.loading = false;
      cx.notify();
      for (let i = 0; i < (f.items?.length ?? 0) && f.asked === asked; i += 6) {
        const some = f.items.slice(i, i + 6).filter((e) => !(e.id in this.looks));
        if (!some.length) continue;
        await Promise.all(some.map(async (e) => {
          [this.pics[e.id], this.looks[e.id]] = await Promise.all([store.picture(e).catch(() => null), store.look(e, readTheme).catch(() => null)]);
        }));
        cx.notify();
      }
      store.keepLooks().catch(() => {});
    });
  }

  // One thing at a time per extension; what it's doing shows on its card.
  task(id, start, cx, work) {
    if (this.doing[id]) return;
    this.doing[id] = start; delete this.said[id];
    cx.spawn(async (cx) => {
      try { const text = await work((what) => { this.doing[id] = what; cx.notify(); }); if (text) this.said[id] = { text }; }
      catch (e) { this.said[id] = { error: true, text: String(e?.message ?? e).slice(0, 220) }; }
      delete this.doing[id];
      cx.notify();
    });
  }
  async again(justOwn = true) {
    await this.scan(justOwn);
    if (this.languagesOn) await this.setLanguages(true);
  }
  getOne(e, cx) {
    this.task(e.id, "Reading…", cx, async (say) => {
      const r = await store.get(e.space, e.key, say);
      if (r.code) { this.needsCode.add(e.id); return this.code ? "All it has is code, which VS Code runs." : "All it has is code, which needs VS Code. It isn't on this computer."; }
      delete this.updates[e.id];
      say("Reading…");
      await this.again();
      return null;
    });
  }
  removeOne(ext, cx) {
    this.sure = null;
    this.task(ext.id, "Removing…", cx, async () => {
      if (ext.own) await store.remove(ext.id); else await store.inCode(this.code, ["--uninstall-extension", ext.id]);
      await this.again(ext.own);
      return null;
    });
  }
  installInCode(id, cx) {
    this.task(id, "VS Code is adding it…", cx, async () => { await store.inCode(this.code, ["--install-extension", id]); await this.again(false); return this.has(id) ? null : "Added to VS Code."; });
  }
  updateCode(cx) {
    this.act("code", async () => { const out = await store.inCode(this.code, ["--update-extensions"]); await this.again(false); return out.trim().split("\n").pop() || "VS Code's extensions are up to date."; }, cx);
  }
  // Which of the ones added here have a newer version.
  check(cx) {
    const own = this.extensions.filter((e) => e.own);
    this.checking = true; cx.notify();
    cx.spawn(async (cx) => {
      for (const e of this.extensions) if (e.icon) this.pics[e.id] ??= await store.pictureFrom(e.id, e.icon).catch(() => null);
      cx.notify();
      await Promise.all(own.map(async (e) => {
        try { const d = await store.newest(...e.at); this.pics[e.id] ??= await store.picture({ id: e.id, icon: d.files?.icon }).catch(() => null); if (store.newer(d.version, e.version)) this.updates[e.id] = String(d.version); else delete this.updates[e.id]; } catch { /* next time */ }
      }));
      this.checking = false; this.checked = true;
      cx.notify();
    });
  }
  has(id) { return this.extensions.find((e) => e.id === id && !e.builtin); }

  act(label, fn, cx) {
    if (this.busy) return;
    this.busy = label; this.message = null;
    cx.spawn(async cx => {
      try { const text = await fn(); if (text) this.message = { text }; }
      catch (e) { this.message = { error: true, text: String(e?.message ?? e).slice(0, 300) }; }
      finally { this.busy = null; cx.notify(); }
    });
    cx.notify();
  }
  use(ext, th, cx) {
    this.act(th.label, async () => { await this.applyTheme(ext, th); return `${th.label} is on: the window, the terminal, and code you open from now on.`; }, cx);
  }

  leave() { const id = props()?.overlay; if (id) closeOverlay(id); }

  // ---- drawing ----
  tag(t, text, tone = null) {
    return div().flex_none().h(20).px(8).rounded(10).flex().items_center().text_size(11).font_semibold().bg(tone ? tone + "24" : t.background).text_color(tone ?? t.muted).child(text);
  }
  icon(t, id, name, size = 40) {
    const p = this.pics[id];
    return h_flex().size(size).flex_none().rounded(10).overflow_hidden().items_center().justify_center().bg(t.background)
      .child(p ? image(p).size(size - 8) : div().text_size(size * 0.42).font_bold().text_color(t.muted).child((name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase()));
  }
  doingLine(t, id) { return h_flex().h(32).gap(8).items_center().text_size(12.5).text_color(t.muted).child(spinner(t, 13)).child(this.doing[id]); }
  saidLine(t, id) {
    const s = this.said[id];
    return div().text_size(12).line_height("17px").text_color(s.error ? t.blocked : t.muted).child(s.text);
  }

  // What it looks like: its themes drawn in their own colours, else its picture on its banner.
  banner(t, e) {
    const l = this.looks[e.id], tint = l?.banner ?? t.background;
    if (l === undefined) return div().w_full().h(124).flex_none().p(12).child(bone(t, `vs-n-${e.id}`, "full", 100, 0, 8));
    const themes = l?.themes ?? [], pair = themes.length > 1 && themes[0].bg !== themes[1].bg;
    if (themes.length) return h_flex().w_full().h(124).flex_none().overflow_hidden().enter("opacity", 220)
      .children(themes.slice(0, pair ? 2 : 1).map((c, i, all) => div().flex_1().min_w(0).h_full().child(themeThumb(c, { side: !pair, scale: pair ? 1 : 1.15, lines: 6, round: [i ? 0 : CARD - 1, i === all.length - 1 ? CARD - 1 : 0] }))));
    const p = this.pics[e.id];
    return h_flex().w_full().h(124).flex_none().overflow_hidden().items_center().justify_center().gap(16).bg(tint).rounded_t(CARD - 1).enter("opacity", 220)
      .child(p ? image(p).size(68) : svg(ICON("puzzle")).size(34).text_color(ink(tint)))
      .when((l?.kinds.length ?? 0) > 0, (el) => el.child(h_flex().max_w(190).flex_wrap().gap(5).children(l.kinds.map((x) => div().h(22).px(8).rounded(6).flex().items_center().text_size(12).font_semibold().bg(ink(tint) + "1f").text_color(ink(tint)).child(x)))));
  }
  findCard(t, e, i) {
    const had = this.has(e.id), code = this.needsCode.has(e.id), many = e.downloads >= 1e6 ? `${(e.downloads / 1e6).toFixed(1)}M` : e.downloads >= 1000 ? `${Math.round(e.downloads / 1000)}k` : String(e.downloads);
    const theme1 = had?.themes[0];
    return arrive(v_flex().id(`vs-f-${e.id}`).flex_1().min_w(0).h(284).rounded(CARD).overflow_hidden().border_1().border_color(t.border).bg(t.raised)
      .child(this.banner(t, e))
      .child(v_flex().flex_1().min_h(0).p(14).gap(8)
      .child(h_flex().gap(11).items_center()
        .child(this.icon(t, e.id, e.name, 36))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().truncate().text_size(14).font_semibold().child(e.name))
          .child(div().truncate().text_size(12).text_color(t.muted).child(`${e.publisher} · ${many} downloads${e.rating ? ` · ★ ${e.rating.toFixed(1)}` : ""}`))))
      .child(div().flex_1().min_h(0).overflow_hidden().text_size(12.5).line_height("17px").text_color(t.muted).child(this.said[e.id] ? this.saidLine(t, e.id) : e.about.length > 130 ? e.about.slice(0, 129).trimEnd() + "…" : e.about))
      .child(h_flex().h(32).flex_none().gap(8).items_center()
        .children(this.doing[e.id] ? [this.doingLine(t, e.id)]
          : code ? [this.code ? outline(t, `vs-f-c-${e.id}`, "Add to VS Code", (cx) => this.installInCode(e.id, cx), { height: 32 }) : this.tag(t, "Needs VS Code", t.working)]
          : had ? [theme1 && this.syntaxFrom !== theme1.label ? outline(t, `vs-f-u-${e.id}`, this.busy === theme1.label ? "Turning on…" : had.themes.length > 1 ? "See its themes" : "Use it", (cx) => { if (had.themes.length > 1) { this.tab = "themes"; this.input.set_value(e.name); } else this.use(had, theme1, cx); }, { height: 32 }) : null,
              h_flex().gap(6).items_center().text_size(12.5).font_semibold().text_color(t.done).child(svg(CHECK).size(14)).child(theme1 && this.syntaxFrom === theme1.label ? "In use" : "Added")].filter(Boolean)
          : [outline(t, `vs-f-g-${e.id}`, "Get", (cx) => this.getOne(e, cx), { height: 32 })])
        .child(div().flex_1())
        .child(div().id(`vs-f-p-${e.id}`).text_size(12).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click(() => openLink(`https://open-vsx.org/extension/${e.space}/${e.key}`)).child("Details")))), i % store.PAGE);
  }
  findPage(t) {
    const f = this.find, items = f.items ?? [], pairs = [];
    for (let i = 0; i < items.length; i += 2) pairs.push(items.slice(i, i + 2));
    const bones = (n) => Array.from({ length: n }, (_, r) => h_flex().w_full().gap(12).flex_none().children([0, 1].map((c) => v_flex().flex_1().h(284).p(14).gap(12).rounded(CARD).bg(t.background).child(bone(t, `vs-a-${r}${c}`, "full", 110, r + c, 8))
      .child(h_flex().gap(11).items_center().child(bone(t, `vs-b-${r}${c}`, 40, 40, r + c, 10)).child(v_flex().gap(8).child(bone(t, `vs-c-${r}${c}`, 130, 11, c)).child(bone(t, `vs-d-${r}${c}`, 90, 9, r))))
      .child(bone(t, `vs-e-${r}${c}`, "full", 9, c)).child(bone(t, `vs-g-${r}${c}`, 200, 9, r)))));
    return [
      h_flex().w_full().flex_none().gap(16).items_center()
        .child(div().w(330).child(chips(t, "vs-topic", TOPIC_CHIPS, f.topic || "all", (id, cx) => { f.topic = id === "all" ? "" : id; this.look(cx); }, 32)))
        .child(div().flex_1()).child(div().w(300).child(chips(t, "vs-sort", SORT_CHIPS, f.sort, (id, cx) => { f.sort = id; this.look(cx); }, 32))),
      ...pairs.map((pair, r) => h_flex().id(`vs-row-${r}`).w_full().flex_none().gap(12).children(pair.map((e, c) => this.findCard(t, e, r * 2 + c))).when(pair.length < 2, (el) => el.child(div().flex_1()))),
      ...(f.loading ? bones(items.length ? 1 : 3) : []),
      ...(f.error ? [empty(t, ICON("puzzle"), "Open VSX couldn't be read", f.error, outline(t, "vs-again", "Try again", (cx) => this.look(cx, items.length > 0)))] : []),
      ...(!f.loading && !f.error && !items.length ? [empty(t, ICON("search"), "Nothing matches", "Try other words, or look in Everything.")] : []),
      ...(!f.loading && f.next < f.total && items.length ? [outline(t, "vs-more", `Show more (${(f.total - f.next).toLocaleString()} left)`, (cx) => this.look(cx, true))] : []),
      note(t, "From open-vsx.org, where people publish extensions for VS Code. Zendr checks each download against the registry and unpacks only its themes and file types, never its code."),
    ];
  }

  themesPage(t, match) {
    const rows = this.extensions.flatMap((ext) => ext.themes.filter((th) => match(th.label, ext.name)).map((th) => [ext, th]));
    if (!rows.length) return [empty(t, ICON("css"), this.extensions.length ? "No theme matches" : "No themes yet", "Find thousands of them under Find.", outline(t, "vs-go-find", "Find themes", (cx) => this.go("find", cx)))];
    const some = rows.slice(0, 120), lines = [];
    this.draw(some);
    for (let i = 0; i < some.length; i += 3) lines.push(some.slice(i, i + 3));
    return lines.map((line, r) => h_flex().w_full().flex_none().gap(12).children(line.map(([ext, th], c) => {
      const i = r * 3 + c, d = this.drawn[`${ext.id}|${th.path}`], on = this.syntaxFrom === th.label;
      return v_flex().id(`vs-t-${i}`).role("button").aria_selected(on).flex_1().min_w(0).rounded(CARD).overflow_hidden().border_1().border_color(on ? t.accent : t.border).bg(t.raised).cursor_pointer().hover((s) => s.border_color(on ? t.accent : t.input))
        .tooltip(on ? "In use" : `Use ${th.label}`).on_click((_e, cx) => { if (!on) this.use(ext, th, cx); })
        .child(div().w_full().h(112).flex_none().overflow_hidden().child(d ? div().size_full().enter("opacity", 200).child(themeThumb(d, { lines: 6, round: [CARD - 1, CARD - 1] })) : d === null ? h_flex().size_full().items_center().justify_center().bg(t.background).child(svg(ICON("css")).size(24).text_color(t.dim)) : div().p(10).child(bone(t, `vs-tb-${i}`, "full", 92, c, 8))))
        .child(h_flex().px(12).py(10).gap(8).items_center()
          .child(v_flex().flex_1().min_w(0).gap(1).child(div().truncate().text_size(13).font_semibold().child(th.label))
            .child(div().truncate().text_size(12).text_color(t.muted).child(`${ext.name}${ext.builtin ? ", part of VS Code" : ""}`)))
          .when(this.busy === th.label, (el) => el.child(spinner(t, 14)))
          .when(on && this.busy !== th.label, (el) => el.child(svg(CHECK).size(16).flex_none().text_color(t.done))));
    })).when(line.length < 3, (el) => el.children(Array.from({ length: 3 - line.length }, () => div().flex_1()))));
  }

  // Reads the colours of the themes that show, a few at a time.
  draw(rows) {
    if (this.drawing) return;
    const want = rows.filter(([ext, th]) => !(`${ext.id}|${th.path}` in this.drawn));
    if (!want.length) return;
    this.drawing = true;
    this.later(async (cx) => {
      for (let i = 0; i < want.length; i += 6) {
        await Promise.all(want.slice(i, i + 6).map(async ([ext, th]) => {
          let d = null;
          try { const { colors, tokens, type } = await this.loadTheme(ext, th.path); d = drawing(colors, tokens, type, th.ui); } catch { /* a kind it can't read */ }
          this.drawn[`${ext.id}|${th.path}`] = d;
        }));
        cx.notify();
      }
      this.drawing = false;
    });
  }

  languagesPage(t, match) {
    const rows = this.extensions.flatMap((ext) => ext.languages.filter((l) => (l.extensions.length || l.filenames.length) && match(l.name, l.id, ext.name, ...l.extensions)).map((l) => [ext, l]));
    return [
      h_flex().w_full().flex_none().p(16).gap(14).items_center().rounded(CARD).border_1().border_color(t.border).bg(t.raised)
        .child(v_flex().flex_1().min_w(0).gap(3).child(div().text_size(14).font_semibold().child("Use these file types"))
          .child(div().text_size(12.5).line_height("18px").text_color(t.muted).child(this.languagesOn ? `On: the code view knows ${this.languageCount} languages by name and icon. It colours those it has a grammar for.` : "The code view learns their names, file endings and icons. It colours those it has a grammar for.")))
        .child(this.busy === "languages" ? spinner(t, 15) : toggle(t, "vs-languages", Boolean(this.languagesOn), (cx) => this.act("languages", async () => { await this.setLanguages(!this.languagesOn); return this.languagesOn ? "On, for files you open from now." : null; }, cx))),
      ...rows.slice(0, 200).map(([ext, l], i) => h_flex().id(`vs-l-${i}`).h(38).flex_none().px(14).gap(12).items_center().rounded(CONTROL).hover((s) => s.bg(t.hover))
        .child(svg(ICON("code")).size(15).flex_none().text_color(t.dim)).child(div().w(170).flex_none().truncate().text_size(13).font_semibold().child(l.name))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child([...l.extensions, ...l.filenames].slice(0, 8).join("  ")))
        .child(div().flex_none().max_w(180).truncate().text_size(12).text_color(t.dim).child(ext.name))),
      ...(rows.length ? [] : [empty(t, ICON("code"), "No language matches", "Find more under Find, in Languages.")]),
    ];
  }

  yoursPage(t, match) {
    const all = this.extensions.filter((e) => !e.builtin && match(e.name, e.publisher, e.description, e.id)), n = Object.keys(this.updates).length;
    const list = (title, items, extra) => items.length ? [h_flex().w_full().flex_none().pt(4).items_center().child(div().flex_1().text_size(13).font_semibold().text_color(t.muted).child(title)).when(Boolean(extra), (el) => el.child(extra)), ...items.map((e) => this.yourCard(t, e))] : [];
    const own = all.filter((e) => e.own), code = all.filter((e) => !e.own);
    if (!all.length) return [empty(t, ICON("puzzle"), "None yet", "Add one here, or install some in VS Code: they show up on their own.", outline(t, "vs-go-find", "Find extensions", (cx) => this.go("find", cx)))];
    return [
      ...list("Added here", own, this.checking ? h_flex().h(32).gap(8).items_center().text_size(12.5).text_color(t.muted).child(spinner(t, 13)).child("Checking…")
        : n > 1 ? outline(t, "vs-up-all", `Update all ${n}`, (cx) => own.filter((e) => this.updates[e.id]).forEach((e) => this.getOne({ id: e.id, space: e.at[0], key: e.at[1] }, cx)), { height: 32 })
        : outline(t, "vs-check", this.checked && !n ? "Up to date" : "Check for updates", (cx) => this.check(cx), { height: 32 })),
      ...list("From VS Code and other editors", code, this.code ? (this.busy === "code" ? h_flex().h(32).gap(8).items_center().text_size(12.5).text_color(t.muted).child(spinner(t, 13)).child("VS Code is updating…")
        : outline(t, "vs-code-up", "Update them all", (cx) => this.updateCode(cx), { height: 32, tip: "VS Code updates its own extensions" })) : null),
    ];
  }
  yourCard(t, e) {
    const sure = this.sure === e.id, canRemove = e.own || (this.code && e.vscode), up = this.updates[e.id];
    return row(t, `vs-y-${e.id}`).border_color(t.border).child(v_flex().px(14).py(12).gap(7)
      .child(h_flex().gap(12).items_center()
        .child(this.icon(t, e.id, e.name, 36))
        .child(v_flex().flex_1().min_w(0).gap(1).child(div().truncate().text_size(13.5).font_semibold().child(e.name)).child(div().truncate().text_size(12).text_color(t.dim).child(`${e.publisher} · ${e.version}`)))
        .when(e.themes.length > 0, (el) => el.child(this.tag(t, `${e.themes.length} theme${e.themes.length === 1 ? "" : "s"}`)))
        .when(e.languages.length > 0, (el) => el.child(this.tag(t, `${e.languages.length} language${e.languages.length === 1 ? "" : "s"}`)))
        .when(e.runs && !e.own, (el) => el.child(this.tag(t, "Works in VS Code", t.working)))
        .children(this.doing[e.id] ? [this.doingLine(t, e.id)]
          : sure ? [outline(t, `vs-y-yes-${e.id}`, e.own ? "Remove it" : "Remove from VS Code", (cx) => this.removeOne(e, cx), { height: 32, tone: "blocked" }), outline(t, `vs-y-no-${e.id}`, "Keep", () => { this.sure = null; }, { height: 32 })]
          : [up ? outline(t, `vs-y-up-${e.id}`, `Update to ${up}`, (cx) => this.getOne({ id: e.id, space: e.at[0], key: e.at[1] }, cx), { height: 32 }) : null,
             canRemove ? iconButton(t, `vs-y-rm-${e.id}`, "mods/queue/trash.svg", "Remove", () => { this.sure = e.id; }, { size: 32, glyph: 15 }) : null].filter(Boolean)))
      .when(Boolean(this.said[e.id]), (el) => el.child(this.saidLine(t, e.id)))
      .when(Boolean(e.description) && !this.said[e.id], (el) => el.child(div().text_size(12.5).line_height("17px").text_color(t.muted).child(e.description.slice(0, 200)))));
  }

  go(tab, cx) {
    this.tab = tab; this.sure = null; this.message = null;
    this.input.set_value("");
    if (tab === "find" && !this.find.items && !this.find.loading) this.look(cx);
    if (tab === "yours" && !this.checked && !this.checking) this.check(cx);
    this.input.focus();
  }

  render(cx) {
    // Work a drawing starts: after it, never during it.
    this.later = (work) => cx.timer.after(1, (cx) => { cx.spawn(work); });
    const t = theme(), q = this.query.trim().toLowerCase();
    const match = (...words) => !q || words.some((w) => String(w ?? "").toLowerCase().includes(q));
    // Settings → Features: VS Code extensions turned off.
    const off = !feature("vscode_ext");
    const body = off ? [empty(t, ICON("puzzle"), "VS Code extensions are turned off", "Zendr isn't using their themes, code colours or languages.", outline(t, "vs-on", "Open Settings", () => { this.leave(); run("app.settings", { section: "features" }); }))]
      : this.tab === "find" ? this.findPage(t)
      : this.loading ? [boneRows(t, "vs-wait", 6)]
      : this.tab === "themes" ? this.themesPage(t, match) : this.tab === "languages" ? this.languagesPage(t, match) : this.yoursPage(t, match);
    const n = Object.keys(this.updates).length;
    return v_flex().id("vscode").track_focus(this.handle).size_full().min_h(0).bg(t.popover).text_color(t.foreground).text_size(13).rounded(15).overflow_hidden()
      .on_key_down((e, cx) => { if (e.key === "escape") { this.leave(); cx.stop_propagation(); } })
      .child(h_flex().flex_none().pl(20).pr(12).pt(16).pb(4).items_center()
        .child(div().flex_1().child(heading(t, "VS Code extensions"))).child(iconButton(t, "vs-close", "mods/workspace-chrome/x.svg", "Close (Esc)", () => this.leave())))
      .child(div().flex_none().px(20).pb(14).text_size(13).line_height("19px").text_color(t.muted).child("Their themes, code colours and file types, used in Zendr. What runs code stays in VS Code."))
      .when(!off, (el) => el.child(v_flex().flex_none().px(20).pb(12).gap(14)
        .child(h_flex().items_center().child(textTabs(t, "vs-tab", [{ id: "find", label: "Find" }, { id: "themes", label: "Themes" }, { id: "languages", label: "Languages" }, { id: "yours", label: "Yours", count: n, tone: n ? "accent" : null }], this.tab, (id, cx) => this.go(id, cx), 16))
          .child(div().flex_1()).when(this.tab === "themes" && Boolean(this.syntaxFrom), (e) => e.child(outline(t, "vs-reset", "Default code colours", (cx) => this.act("reset", async () => { await this.resetSyntax(); return "Code you open from now on uses the theme's terminal colours."; }, cx), { height: 30, tip: `Code colours come from ${this.syntaxFrom}` }))))
        .child(well(t, "vs-q", this.input, { focused: true }))))
      .when(Boolean(this.message), (el) => el.child(div().flex_none().mx(20).mb(10).px(14).py(10).rounded(CONTROL).text_size(12.5).line_height("18px").bg((this.message.error ? t.blocked : t.done) + "1f").text_color(this.message.error ? t.blocked : t.foreground).enter("opacity", 180).child(this.message.text)))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id(`vs-list-${this.tab}`).absolute().inset_0().overflow_y_scroll().px(20).pb(20).gap(this.tab === "languages" ? 2 : 10).children(body))
        .child(Scrollbar.vertical(`vs-list-${this.tab}`).absolute().inset_0()));
  }
}
