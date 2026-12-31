// Settings → Add-ons → Gallery: every mod people share on herdr.dev, to search and add from here.
// The list is read from the gallery's page and kept in data/gallery/ (read again after a day, or
// with Refresh). Adding one downloads its repository from GitHub, reads what its code asks for,
// and says so; it's only added once the person agrees. What was agreed is all it gets
// (src/addon_grants.rs), as with the add-ons Zendr ships.
//   gallery/<id>/mods/<name>/   the author's files, unchanged
//   gallery/installed.json      each one's entry: { id, mods, permissions, source, ... }
// From there on it's an add-on like the others: its switch copies it into mods/.

import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { readdir, readFile, mkdir, exists } from "fs/promises";
import { exec, appHome, readTextFile, writeTextFile, notify } from "herdr";
import { native, copyDir, removeDir, openLink, windows, words } from "./addons.js";

const SITE = "https://herdr.dev", LIST = `${SITE}/gallery/?type=mods`;
const DAY = 86400000, PAGE = 12, MAX_FILES = 1500, MAX_BYTES = "31457280";
const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
const SORTS = [["popular", "Most starred"], ["new", "Newly updated"], ["name", "A to Z"]];
const TOPICS = [
  ["agents", "Agents", /\b(agent|claude|codex|session|prompt|token|usage|limit)/], ["git", "Git and review", /\b(git|github|diff|review|commit|branch|pull request|worktree)/],
  ["files", "Files", /\b(file|folder|markdown|editor|explorer|preview|search)/], ["run", "Run and watch", /\b(run|script|task|port|server|docker|log|cpu|memory|monitor|ci|deploy)/],
  ["notes", "Notes and to-dos", /\b(note|todo|to-do|kanban|issue|task list|jira|linear)/], ["fun", "Fun", /\b(game|pet|music|spotify|chess|weather|fun|cat)\b/],
];

const unescape = (s) => s.replace(/&(amp|lt|gt|quot|#39|#x27|#(\d+));/g, (_m, name, code) => (code ? String.fromCodePoint(Number(code)) : { amp: "&", lt: "<", gt: ">", quot: "\"" }[name] ?? "'"));
const short = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

// owner, repository, ref and folder of a gallery entry's GitHub link; null for anything else.
export function parseSource(url) {
  const m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([\w.-]+)(?:\/(.*?))?)?\/?$/.exec(String(url ?? "").split(/[?#]/)[0]);
  if (!m) return null;
  let path;
  try { path = decodeURIComponent(m[4] ?? ""); } catch { return null; }
  if (path.split("/").some((part) => part === ".." || part === "." || /[\\:*?"<>|\x00-\x1f]/.test(part))) return null;
  return { owner: m[1], repo: m[2], ref: m[3] ?? "HEAD", path };
}

// The page's cards. In pieces, so reading 5 MB of it doesn't hold the window up.
export async function readCards(html, pause) {
  const items = [], parts = html.split("<div class=\"card\"");
  for (let i = 1; i < parts.length; i++) {
    if (i % 120 === 0) await pause();
    const a = {};
    for (const m of parts[i].matchAll(/data-(type|name|owner|blurb|gh|page|pic|stars|updated)="([^"]*)"/g)) a[m[1]] = unescape(m[2]);
    if (a.type !== "mods" || !a.name || !parseSource(a.gh)) continue;
    items.push({ name: short(a.name, 60), owner: a.owner ?? "", about: short(a.blurb ?? "", 260), gh: a.gh, page: a.page ?? "", pic: /^https:\/\/assets\.herdr\.dev\/[\w./-]+$/.test(a.pic ?? "") ? a.pic : null, stars: Number(a.stars) || 0, at: Date.parse(a.updated) || 0 });
  }
  return items;
}

// What code asks for: the same reading as scripts/addon_permissions.py. An add-on that hides a
// call from it is refused that call when it runs.
const CALL = (name) => new RegExp(`(?<![.\\w$])${name}\\s*\\(`);
const ASKS = {
  exec: [CALL("exec"), /\bargv\b/],
  network: [CALL("fetch"), /\bnew\s+WebSocket\b/, /exec\(\s*["'`](curl|wget)\b/],
  read: [CALL("readTextFile"), CALL("watchFolder"), /from\s+["']fs(\/promises)?["']/],
  write: [CALL("writeTextFile")],
  terminals: [CALL("hc"), /exec\(\s*["'`]hc["'`]/],
};
export function asksFor(sources) {
  const code = sources.map((s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/[^\n]*/g, "$1"));
  return Object.keys(ASKS).filter((p) => ASKS[p].some((re) => code.some((s) => re.test(s))));
}

// Every file under `root`, as paths from it.
async function walk(root) {
  const out = [];
  const go = async (rel, depth) => {
    for (const e of await readdir(rel ? `${root}/${rel}` : root, { withFileTypes: true })) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (e.name === ".git" || e.name === "node_modules" || depth > 8) continue;
        await go(path, depth + 1);
      } else out.push(path);
      if (out.length > MAX_FILES) throw new Error("It has too many files.");
    }
  };
  await go("", 0);
  return out;
}

// The mods in a download: a folder with a mod.json at `path`, else the ones inside it.
function modFolders(files, path) {
  const base = path ? `${path}/` : "";
  if (files.includes(`${base}mod.json`)) return [path];
  const found = files.filter((f) => f.startsWith(base) && f.endsWith("/mod.json")).map((f) => f.slice(0, -"/mod.json".length)).filter((d) => !/(^|\/)(tests?|examples?|fixtures|\.[^/]+)(\/|$)/.test(d.slice(base.length)));
  const top = Math.min(...found.map((d) => d.split("/").length));
  return found.filter((d) => d.split("/").length === top).slice(0, 12);
}

// A mod's name is the folder its own pictures are asked from ("mods/<name>/icon.svg"), since
// they only show under that one; without any, its folder's, or its repository's.
function modName(folder, repo, sources, known) {
  const plain = repo.replace(/^herdr[-_]/i, "").replace(/[-_]herdr$/i, "").toLowerCase();
  const own = folder.split("/").pop(), votes = new Map();
  for (const s of sources) for (const m of s.matchAll(/["'`]mods\/([a-zA-Z0-9][\w.-]*)\//g)) if (!known.has(m[1])) votes.set(m[1], (votes.get(m[1]) ?? 0) + 1);
  if (own && votes.has(own)) return own;
  for (const name of [plain, repo]) if (votes.has(name)) return name;
  const most = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
  return most ?? (own || plain);
}

const WAITS = { download: "Downloading…", read: "Reading its code…", add: "Adding…", remove: "Removing…", update: "Updating…" };

export const galleryMethods = {
  galleryInit() {
    this.gallery = { items: null, at: 0, error: null, loading: false, q: "", sort: "popular", topic: null, shown: PAGE, offer: null, busy: {}, pics: new Set(), failed: new Set(), updates: {}, checked: 0 };
    this.addonTab = "included";
    const input = InputState.new({ placeholder: "Search the gallery: git, usage, notes, docker…" });
    input.on("change", (_e, cx) => { this.gallery.q = input.value().trim().toLowerCase(); this.gallery.shown = PAGE; this.morePics(cx); cx.notify(); });
    this.gallery.input = input;
  },

  // ---- the list ----
  async loadGallery(cx, again = false) {
    const g = this.gallery, file = `${appHome()}/data/gallery/list.json`;
    if (g.loading) return;
    g.loading = true; g.error = null; cx.notify();
    try {
      if (!g.items) {
        try { const kept = JSON.parse(await readFile(file, "utf8")); if (Array.isArray(kept?.items)) { g.items = kept.items; g.at = kept.at; } } catch { /* read it again */ }
        cx.notify();
      }
      if (again || !g.items || Date.now() - g.at > DAY) {
        const r = await fetch(LIST);
        if (!r.ok) throw new Error(`herdr.dev answered ${r.status}`);
        const items = await readCards(await r.text(), () => cx.sleep(1));
        if (!items.length) throw new Error("The gallery's page couldn't be read. It may have changed.");
        g.items = items; g.at = Date.now();
        await mkdir(`${appHome()}/data/gallery/pics`, { recursive: true }).catch(() => {});
        await writeTextFile(file, JSON.stringify({ at: g.at, items })).catch(() => {});
      }
    } catch (e) { g.error = String(e?.message ?? e); }
    g.loading = false;
    this.loadPics(cx);
    cx.notify();
  },

  galleryList() {
    const g = this.gallery, asked = g.q.split(/\s+/).filter(Boolean), topic = TOPICS.find(([id]) => id === g.topic)?.[2];
    const key = `${g.at}|${g.q}|${g.sort}|${g.topic}`;
    if (g.key === key) return g.list;
    const list = (g.items ?? []).filter((a) => {
      const text = `${a.name} ${a.about} ${a.owner}`.toLowerCase();
      return asked.every((w) => text.includes(w)) && (!topic || topic.test(text));
    });
    list.sort(g.sort === "name" ? (a, b) => a.name.localeCompare(b.name) : g.sort === "new" ? (a, b) => b.at - a.at : (a, b) => b.stars - a.stars || b.at - a.at);
    if (g.items) g.key = key;
    return (g.list = list);
  },

  picFile(a) { return a.pic ? `data/gallery/pics/${a.pic.split("/").pop()}` : null; },

  morePics(cx) { cx.spawn((cx) => this.loadPics(cx)); },

  // The pictures of the cards that show, a few at a time, kept for the next visit.
  async loadPics(cx) {
    const g = this.gallery;
    if (g.picking) { g.pickAgain = true; return; }
    g.picking = true;
    try {
      do {
        g.pickAgain = false;
        const want = [...(this.installed ?? []), ...this.galleryList().slice(0, g.shown)].filter((a) => a.pic && !g.pics.has(a.pic) && !g.failed.has(a.pic));
        for (let i = 0; i < want.length && !g.pickAgain; i += 4) {
          await Promise.all(want.slice(i, i + 4).map(async (a) => {
            const to = `${appHome()}/${this.picFile(a)}`;
            if (!(await exists(to))) await exec("curl", ["-sSfL", "--remove-on-error", "--max-time", "25", "--max-filesize", "6000000", "--create-dirs", "-o", native(to), a.pic], { timeout: 30000 }).catch(() => null);
            ((await exists(to)) ? g.pics : g.failed).add(a.pic);
          }));
          cx.notify();
        }
      } while (g.pickAgain);
    } finally { g.picking = false; }
  },

  // ---- what's installed ----
  installedFile() { return `${appHome()}/gallery/installed.json`; },

  async loadInstalled() {
    try { this.installed = JSON.parse((await readTextFile(this.installedFile())) ?? "{}").addons ?? []; } catch { this.installed = []; }
  },

  async writeInstalled(edit) {
    const raw = await readTextFile(this.installedFile()).catch(() => null);
    let list = [];
    try { list = JSON.parse(raw ?? "{}").addons ?? []; } catch { /* start over: the folders are what counts */ }
    list = edit(list);
    await mkdir(`${appHome()}/gallery`, { recursive: true }).catch(() => {});
    await writeTextFile(this.installedFile(), JSON.stringify({ addons: list }, null, 1) + "\n", raw);
    this.installed = list;
  },

  fromGallery(a) { return (this.installed ?? []).find((x) => x.source === a.gh); },

  // The newest commit that touched a folder on GitHub (its public feed: no account, no limit).
  async newestCommit(s) {
    const r = await fetch(`https://github.com/${s.owner}/${s.repo}/commits/${s.ref}${s.path ? `/${s.path.split("/").map(encodeURIComponent).join("/")}` : ""}.atom`);
    if (!r.ok) throw new Error(r.status === 404 ? "Its repository isn't on GitHub any more." : `GitHub answered ${r.status}`);
    const sha = /Grit::Commit\/([0-9a-f]{40})/.exec(await r.text())?.[1];
    if (!sha) throw new Error("GitHub didn't say which version is newest.");
    return sha;
  },

  // Downloads it beside the others and reads it: what it would be, before anything runs.
  async stage(a, cx, say) {
    const s = parseSource(a.gh), home = appHome();
    const id = `gh-${s.owner}-${s.path ? s.path.split("/").pop() : s.repo}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
    const work = `${home}/gallery/.new/${id}`;
    say("download");
    const commit = await this.newestCommit(s);
    await removeDir(work).catch(() => {});
    await mkdir(`${work}/files`, { recursive: true });
    const got = await exec("curl", ["-sSfL", "--proto", "=https", "--max-time", "90", "--max-filesize", MAX_BYTES, "-o", "pkg.tgz", `https://codeload.github.com/${s.owner}/${s.repo}/tar.gz/${commit}`], { cwd: native(work), timeout: 100000 });
    if (got.code !== 0) throw new Error(got.code === 63 ? "It's bigger than 30 MB." : got.stderr.trim() || "The download failed.");
    // Relative names only: a tar that isn't Windows' own takes "C:" for a computer.
    const tar = windows() ? "C:\\Windows\\System32\\tar.exe" : "tar";
    const inside = await exec(tar, ["-tvzf", "pkg.tgz"], { cwd: native(work), timeout: 60000 });
    if (inside.code !== 0) throw new Error("The download couldn't be read.");
    // A link could lead out of the folder, and so could "..": neither is unpacked.
    const lines = inside.stdout.split("\n");
    if (lines.some((l) => /^[lh]/.test(l) || / link to /.test(l))) throw new Error("It has links in it, which Zendr doesn't follow.");
    if (lines.some((l) => /(^|[\s/\\])\.\.([/\\]|$)/.test(l))) throw new Error("It has files that would land outside its folder.");
    const un = await exec(tar, ["-xzf", "pkg.tgz", "-C", "files", "--strip-components=1"], { cwd: native(work), timeout: 60000 });
    if (un.code !== 0) throw new Error(un.stderr.trim().split("\n")[0] || "The download couldn't be unpacked.");
    say("read");
    const files = await walk(`${work}/files`), folders = modFolders(files, s.path);
    if (!folders.length) throw new Error("There is no mod in it that Zendr can add. Its page may say how to add it by hand.");
    const known = new Set(await readdir(`${home}/mods`).catch(() => []));
    for (const x of this.installed ?? []) for (const m of x.mods) if (x.source === a.gh) known.delete(m);
    const mods = [], all = [];
    for (const folder of folders) {
      const base = folder ? `${folder}/` : "";
      const inside = files.filter((f) => f.startsWith(base) && !folders.some((o) => o !== folder && o.length > folder.length && f.startsWith(`${o}/`)));
      const code = [];
      for (const f of inside.filter((f) => /\.(m?js)$/.test(f))) { const t = await readFile(`${work}/files/${f}`, "utf8").catch(() => null); if (t === null) throw new Error(`${f} can't be read.`); code.push(t); }
      let spec = {};
      try { spec = JSON.parse((await readTextFile(`${work}/files/${base}mod.json`)) ?? "{}"); } catch { throw new Error(`${base}mod.json has errors.`); }
      if (!inside.includes(`${base}main.js`)) throw new Error(`${base || "It"} has no main.js.`);
      const name = modName(folder, s.repo, code, known);
      if (!/^[a-zA-Z0-9][\w.-]*$/.test(name)) throw new Error("Its folder's name can't be used for a mod.");
      if (mods.some((m) => m.name === name)) continue;
      mods.push({ name, folder, spec, count: inside.length });
      all.push(...code);
    }
    const lead = mods.find((m) => m.spec.overlay) ?? mods[0], place = lead.spec.place;
    const licence = files.find((f) => /^(LICEN[CS]E|COPYING)(\.\w+)?$/i.test(f) || (s.path && f.toLowerCase().startsWith(`${s.path.toLowerCase()}/licen`)));
    const licenceText = licence ? (await readTextFile(`${work}/files/${licence}`).catch(() => "")) ?? "" : "";
    const kind = /MIT License|Permission is hereby granted, free of charge/i.test(licenceText) ? "MIT" : /Apache License/i.test(licenceText) ? "Apache 2.0" : /GNU AFFERO/i.test(licenceText) ? "AGPL" : /GNU GENERAL PUBLIC/i.test(licenceText) ? "GPL" : /Mozilla Public/i.test(licenceText) ? "MPL 2.0" : /ISC License/i.test(licenceText) ? "ISC" : /BSD/.test(licenceText) ? "BSD" : licence ? "its own licence" : "no licence given";
    return {
      work, folders: mods.map((m) => ({ name: m.name, from: m.folder })), licence,
      entry: { id, title: a.name, about: a.about, author: a.owner, license: kind, repo: a.gh, gallery: `${SITE}${a.page}`, source: a.gh, page: a.page, pic: a.pic, commit, added: Date.now(), kind: "gallery", group: "From the gallery",
        mods: mods.map((m) => m.name), main: lead.name, show: lead.spec.overlay ? "open" : ["left", "right", "top", "bottom"].includes(place) ? "place" : "side", permissions: asksFor(all) },
    };
  },

  galleryTask(a, start, cx, work) {
    const g = this.gallery;
    if (g.busy[a.gh]) return;
    g.busy[a.gh] = start; cx.notify();
    cx.spawn(async (cx) => {
      try { await work(cx, (what) => { g.busy[a.gh] = what; cx.notify(); }); }
      catch (e) { notify({ title: `${a.name ?? a.title}: not done`, body: String(e?.message ?? e), level: "error" }); }
      delete g.busy[a.gh];
      cx.notify();
    });
  },

  // First press: downloaded and read, then said what it may do. Nothing of it has run.
  offerFromGallery(a, cx) {
    this.galleryTask(a, "download", cx, async (cx, say) => { this.gallery.offer = { gh: a.gh, ...(await this.stage(a, cx, say)) }; });
  },

  dropOffer() {
    const o = this.gallery.offer;
    this.gallery.offer = null;
    if (o) removeDir(o.work).catch(() => {});
  },

  // Puts a read download in place of what was there.
  async place(offer) {
    const home = appHome(), to = `${home}/gallery/${offer.entry.id}`;
    await removeDir(to);
    for (const m of offer.folders) await copyDir(`${offer.work}/files${m.from ? `/${m.from}` : ""}`, `${to}/mods/${m.name}`);
    if (offer.licence) { const text = await readTextFile(`${offer.work}/files/${offer.licence}`).catch(() => null); if (text) await writeTextFile(`${to}/LICENSE`, text); }
    await this.writeInstalled((list) => [offer.entry, ...list.filter((x) => x.id !== offer.entry.id)]);
    await removeDir(offer.work).catch(() => {});
  },

  // Second press: the person agreed to what the card says.
  addFromGallery(a, cx) {
    const offer = this.gallery.offer;
    if (offer?.gh !== a.gh) return;
    this.galleryTask(a, "add", cx, async (cx) => {
      const had = this.fromGallery(a);
      if (had && this.addonOn(had)) await this.disableAddon(had);
      await this.place(offer);
      this.gallery.offer = null;
      delete this.gallery.updates[a.gh];
      await this.turnOn(offer.entry);
    });
  },

  removeFromGallery(entry, cx) {
    this.galleryTask({ ...entry, gh: entry.source }, "remove", cx, async () => {
      if (this.addonOn(entry)) { await this.disableAddon(entry); await this.forget(entry); }
      await this.writeInstalled((list) => list.filter((x) => x.id !== entry.id));
      await removeDir(`${appHome()}/gallery/${entry.id}`).catch(() => {});
    });
  },

  // Which installed ones have something newer.
  checkGallery(cx) {
    const g = this.gallery;
    if (g.checking || !(this.installed ?? []).length) return;
    g.checking = true; cx.notify();
    cx.spawn(async (cx) => {
      await Promise.all(this.installed.map(async (x) => {
        const newest = await this.newestCommit(parseSource(x.source)).catch(() => null);
        if (newest && newest !== x.commit) g.updates[x.source] = newest; else delete g.updates[x.source];
      }));
      g.checking = false; g.checked = Date.now(); cx.notify();
    });
  },

  // ---- drawing ----
  bone(t, id, w, h, i = 0) {
    return div().id(id).h(h).rounded(6).bg(t.foreground + "1c").flex_none().when(typeof w === "number", (el) => el.w(w)).when(w === "full", (el) => el.w_full())
      .loop("opacity", { from: 0.35, to: 1, period: 1300 + i * 90 });
  },

  // What it may do, and yes or no. Shown in the card's own place.
  offerView(t, a, offer) {
    const asks = offer.entry.permissions, had = this.fromGallery(a);
    return v_flex().size_full().p(16).gap(10).enter("opacity", 200)
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child(had ? `Update ${a.name}?` : `Add ${a.name}?`))
      .child(asks.length
        ? v_flex().gap(6).child(div().text_size(12.5).text_color(t.muted).child("It will be able to:"))
          .children(asks.map((p) => h_flex().gap(8).items_center().text_size(13).text_color(p === "exec" || p === "terminals" ? t.working : t.foreground).child(svg(ICON("check")).size(13)).child(words([p]))))
        : div().text_size(13).text_color(t.foreground).child("It asks for no special access."))
      .child(div().text_size(12).line_height("17px").text_color(t.dim).child(`By ${a.owner}, not checked by Zendr or Herdr. ${offer.entry.license === "no licence given" ? "It comes with no licence." : `Licence: ${offer.entry.license}.`} Version ${offer.entry.commit.slice(0, 7)}.`))
      .child(div().flex_1())
      .child(h_flex().gap(8).items_center()
        .child(this.mainButton(t, `st-g-yes-${a.gh}`, had ? "Update" : "Add it", (_e, cx) => this.addFromGallery(a, cx)))
        .child(this.button(t, `st-g-no-${a.gh}`, "Not now", (_e, cx) => { this.dropOffer(); cx.notify(); }))
        .child(div().flex_1())
        .child(this.textLink(t, `st-g-src-${a.gh}`, "Read its code", () => openLink(a.gh))));
  },

  galleryCard(t, a, i) {
    const g = this.gallery, busy = g.busy[a.gh], had = this.fromGallery(a), offer = g.offer?.gh === a.gh ? g.offer : null;
    const ready = a.pic && g.pics.has(a.pic);
    const box = v_flex().id(`st-g-${a.gh}`).flex_1().min_w(0).h(330).rounded(14).overflow_hidden().border_1().border_color(offer ? t.accent : t.border).bg(t.raised);
    if (offer && !busy) return box.child(this.offerView(t, a, offer));
    return box
      .child(div().w_full().h(168).flex_none().bg(t.background).overflow_hidden().rounded_t(13)
        .when(Boolean(ready), (el) => el.child(image(this.picFile(a)).size_full().rounded_t(13)))
        .when(Boolean(a.pic) && !ready && !g.failed.has(a.pic), (el) => el.child(this.bone(t, `st-g-b-${a.gh}`, "full", 168, i % 6)))
        .when(!a.pic || g.failed.has(a.pic), (el) => el.flex().items_center().justify_center().child(svg("frame/settings/blocks.svg").size(26).text_color(t.dim))))
      .child(v_flex().flex_1().min_h(0).p(14).gap(6)
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(14.5).font_semibold().text_color(t.foreground).child(a.name))
          .child(div().flex_none().text_size(12).text_color(t.muted).child(`★ ${a.stars}`)))
        .child(div().flex_1().min_h(0).overflow_hidden().text_size(12.5).line_height("17px").text_color(t.muted).child(short(a.about, 118)))
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(a.owner))
          .child(this.textLink(t, `st-g-p-${a.gh}`, "Details", () => openLink(`${SITE}${a.page}`)))
          .child(busy ? h_flex().h(30).gap(7).items_center().text_size(12.5).text_color(t.muted).child(this.spin(t)).child(WAITS[busy])
            : had && !g.updates[a.gh] ? h_flex().h(30).gap(6).items_center().text_size(12.5).font_semibold().text_color(t.done).child(svg(ICON("check")).size(14)).child("Added")
            : this.button(t, `st-g-get-${a.gh}`, had ? "Update" : "Get", (_e, cx) => this.offerFromGallery(a, cx)))));
  },

  galleryPage(t) {
    const g = this.gallery, list = this.galleryList(), shown = list.slice(0, g.shown);
    const yours = this.installed ?? [];
    const pairs = [];
    for (let i = 0; i < shown.length; i += 2) pairs.push(shown.slice(i, i + 2));
    const chip = (id, label, on, pick) => this.pill(t, id, label, on, (_e, cx) => { pick(); g.shown = PAGE; this.morePics(cx); cx.notify(); });
    return v_flex().w_full().gap(14)
      .child(h_flex().w_full().gap(8).items_center()
        .child(h_flex().flex_1().min_w(0).h(40).px(13).gap(10).items_center().rounded(10).bg(t.background).border_1().border_color(g.q ? t.accent : t.background === t.raised ? t.border : t.background)
          .child(svg("frame/settings/search.svg").size(15).flex_none().text_color(t.dim)).child(Input.new(g.input).flex_1().min_w(0).h_full().text_size(13.5).text_color(t.foreground)))
        .child(this.choice(t, "st-g-sort", SORTS, g.sort, (id, cx) => { g.sort = id; g.shown = PAGE; this.morePics(cx); cx.notify(); })))
      .child(h_flex().w_full().gap(6).flex_wrap().children(TOPICS.map(([id, label]) => chip(`st-g-t-${id}`, label, g.topic === id, () => { g.topic = g.topic === id ? null : id; })))
        .child(div().flex_1()).child(h_flex().h(30).items_center().child(this.textLink(t, "st-g-again", g.loading ? "Reading the gallery…" : g.items ? `${g.items.length.toLocaleString()} add-ons. Refresh` : "", (_e, cx) => { cx.spawn((cx) => this.loadGallery(cx, true)); }))))
      .when(yours.length > 0 && !g.q && !g.topic, (el) => el.child(v_flex().w_full().pt(6)
        .child(h_flex().items_center().child(div().flex_1().child(this.heading(t, "Added from the gallery", yours.length)))
          .child(this.textLink(t, "st-g-check", g.checking ? "Checking…" : g.checked && !Object.keys(g.updates).length ? "All up to date" : "Check for updates", (_e, cx) => this.checkGallery(cx))))
        .children(this.addonPairs(t, yours, (x) => g.updates[x.source] ? this.button(t, `st-g-up-${x.id}`, "Update", (_e, cx) => { const a = (g.items ?? []).find((y) => y.gh === x.source) ?? { name: x.title, owner: x.author, about: x.about, gh: x.source, page: x.page ?? "", pic: x.pic, stars: 0 }; this.offerFromGallery(a, cx); }) : null)))
        .when(Boolean(g.offer) && !shown.some((a) => a.gh === g.offer.gh), (el) => el.child(v_flex().h(300).w_full().rounded(14).border_1().border_color(t.accent).bg(t.raised)
          .child(this.offerView(t, { name: g.offer.entry.title, owner: g.offer.entry.author, gh: g.offer.gh }, g.offer)))))
      .when(Boolean(g.error), (el) => el.child(v_flex().w_full().p(16).gap(6).rounded(12).bg(t.blocked + "1f")
        .child(div().text_size(13.5).font_semibold().text_color(t.foreground).child("The gallery couldn't be read")).child(div().text_size(12.5).text_color(t.muted).child(`${g.error}${g.items ? " Showing the list from last time." : ""}`))))
      .when(!g.items && !g.error, (el) => el.children([0, 1, 2].map((r) => h_flex().w_full().gap(14).children([0, 1].map((c) => v_flex().flex_1().min_w(0).h(330).rounded(14).overflow_hidden().bg(t.raised)
        .child(this.bone(t, `st-g-w${r}${c}`, "full", 168, r + c)).child(v_flex().p(14).gap(10).child(this.bone(t, `st-g-x${r}${c}`, 140, 13, r)).child(this.bone(t, `st-g-y${r}${c}`, 260, 9, c)).child(this.bone(t, `st-g-z${r}${c}`, 210, 9, r + 1))))))))
      .children(pairs.map((pair, r) => h_flex().id(`st-g-row-${r}`).w_full().gap(14).children(pair.map((a, i) => this.galleryCard(t, a, r * 2 + i))).when(pair.length < 2, (el) => el.child(div().flex_1()))))
      .when(Boolean(g.items) && !list.length, (el) => el.child(div().py(30).text_size(13.5).text_color(t.muted).child("Nothing matches. Try other words, or another topic.")))
      .when(list.length > shown.length, (el) => el.child(this.button(t, "st-g-more", `Show more (${(list.length - shown.length).toLocaleString()} left)`, (_e, cx) => { g.shown += PAGE; this.morePics(cx); cx.notify(); })))
      .child(div().text_size(12).line_height("17px").text_color(t.dim).child("From herdr.dev/gallery, where people share mods for Herdr. Zendr doesn't check them: it says what each asks for before you add it, and lets it do nothing else."));
  },
};
