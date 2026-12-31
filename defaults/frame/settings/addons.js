// Settings → Claude tools and Settings → Add-ons: mods from the herdr gallery that Zendr
// ships switched off. Each lives in addons/<id>/ (its mods, the author's LICENSE, a NOTICE
// and a preview), listed in addons/catalog.json; ones added from the gallery (gallery.js) are the
// same, in gallery/. Turning one on copies its mods into mods/
// and shows it (mod.dock); turning it off takes it out of the layout and deletes the copy.
// settings.json `addons.<id>: true` remembers which are on, and `addon_permissions.<id>` what
// the person let it do when they turned it on: an add-on gets only that (src/addon_grants.rs).

import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exists } from "fs/promises";
import { exec, run, appHome, readTextFile, writeTextFile, notify, window } from "herdr";

const I = (name) => `frame/settings/${name}.svg`;
const MARK = ".zendr-addon"; // in every copied mod folder: only those are ever deleted

const WHERE = {
  open: "Opens from its button here, or from the command palette (Ctrl+Shift+P)",
  side: "Shows in the right-hand panel, beside Hub and Notifications",
  status: "Sits in the status bar along the bottom of the window",
  tab: "Opens in a tab of its own",
  pane: "Opens beside the terminal you're in",
  place: "Sits along the edge of the window",
};

// What an add-on may do (catalog.json `permissions`), in words.
const PERMS = {
  exec: "run programs",
  network: "use the network",
  read: "read your files",
  write: "write files",
  terminals: "read and type into your terminals",
};
export const words = (list) => list.map((p) => PERMS[p] ?? p).join(", ");

export const windows = () => window()?.platform === "windows";
export const native = (p) => (windows() ? p.replace(/\//g, "\\") : p);

export async function copyDir(from, to) {
  if (windows()) {
    // robocopy exits 0-7 when it worked.
    const r = await exec("robocopy", [native(from), native(to), "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"], { timeout: 60000 });
    if (r.code >= 8) throw new Error(r.stdout.trim() || r.stderr.trim() || `robocopy ${r.code}`);
  } else {
    const r = await exec("cp", ["-R", `${from}/.`, to], { timeout: 60000 });
    if (r.code !== 0) throw new Error(r.stderr.trim() || "cp failed");
  }
}

export async function removeDir(path) {
  if (!(await exists(path))) return;
  const r = windows()
    ? await exec("cmd", ["/c", "rmdir", "/s", "/q", native(path)], { timeout: 60000 })
    : await exec("rm", ["-rf", path], { timeout: 60000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "could not delete the folder");
}

export function openLink(url) {
  if (windows()) exec("rundll32", ["url.dll,FileProtocolHandler", url]);
  else exec(window()?.platform === "macos" ? "open" : "xdg-open", [url]);
}

export const addonMethods = {
  async loadAddons() {
    this.hasVscode = await exists(`${appHome()}/mods/vscode/main.js`).catch(() => false);
    await this.loadInstalled();
    try {
      const text = await readTextFile(`${appHome()}/addons/catalog.json`);
      this.addons = text ? JSON.parse(text).addons ?? [] : [];
      this.addonsError = text ? null : "No add-ons are installed. Run Zendr's config\\install.ps1 to add them.";
    } catch (e) {
      this.addons = [];
      this.addonsError = `addons/catalog.json: ${e?.message ?? e}`;
    }
  },

  addonOn(a) {
    return this.person.addons?.[a.id] === true;
  },

  async enableAddon(a) {
    const home = appHome();
    for (const m of a.mods) {
      const to = `${home}/mods/${m}`;
      const there = await readTextFile(`${to}/mod.json`).catch(() => null);
      const ours = await readTextFile(`${to}/${MARK}`).catch(() => null);
      if (there && ours === null) throw new Error(`You already have a mod called "${m}". Rename or remove it first.`);
      await copyDir(`${home}/${a.source ? "gallery" : "addons"}/${a.id}/mods/${m}`, to);
      await writeTextFile(`${to}/${MARK}`, `${a.id}\n`);
    }
    this.showAddon(a);
  },

  showAddon(a) {
    const name = a.main ?? a.id;
    if (a.show === "side") run("mod.dock", { name, into: "side" });
    else if (a.show === "status") run("mod.dock", { name, into: "status", size: a.size ?? 320 });
    else if (a.show === "place") run("mod.dock", { name });
  },

  // What it may do now, and what it asks for beyond that (an update that needs more).
  addonGrant(a) {
    const declared = a.permissions ?? [];
    const allowed = this.person.addon_permissions?.[a.id] ?? declared;
    return { declared, allowed: declared.filter((p) => allowed.includes(p)), more: declared.filter((p) => !allowed.includes(p)) };
  },

  // Lets an add-on do what it now asks for, and loads it again so that applies.
  allowAddon(a, cx) {
    cx.spawn(async (cx) => {
      const failed = await this.save((p) => {
        p.addon_permissions = { ...(p.addon_permissions ?? {}), [a.id]: [...(a.permissions ?? [])] };
      });
      if (failed) notify({ ...failed, level: "error" });
      else {
        for (const m of a.mods) run("mod.undock", { name: m });
        this.showAddon(a);
      }
      cx.notify();
    });
  },

  async disableAddon(a) {
    const home = appHome();
    for (const m of a.mods) run("mod.undock", { name: m });
    for (const m of a.mods) {
      const to = `${home}/mods/${m}`;
      const ours = await readTextFile(`${to}/${MARK}`).catch(() => null);
      if (ours !== null) await removeDir(to);
    }
  },

  setAddon(a, on, cx) {
    if (this.addonBusy[a.id]) return;
    this.addonBusy[a.id] = on ? "Turning on…" : "Turning off…";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (on) await this.turnOn(a);
        else { await this.disableAddon(a); await this.forget(a); }
      } catch (e) {
        notify({ title: `${a.title}: ${on ? "not turned on" : "not turned off"}`, body: String(e?.message ?? e), level: "error" });
      }
      delete this.addonBusy[a.id];
      cx.notify();
    });
  },

  // Turning it on, with what it may do on the card, is the person's yes to that. Said first, so
  // the mod already has it when it loads.
  async turnOn(a) {
    await this.keep((p) => { p.addons[a.id] = true; p.addon_permissions[a.id] = [...(a.permissions ?? [])]; });
    try { await this.enableAddon(a); }
    catch (e) { await this.forget(a).catch(() => {}); throw e; }
  },

  forget(a) { return this.keep((p) => { delete p.addons[a.id]; delete p.addon_permissions[a.id]; }); },

  async keep(edit) {
    const failed = await this.save((p) => {
      p.addons = { ...(p.addons ?? {}) };
      p.addon_permissions = { ...(p.addon_permissions ?? {}) };
      edit(p);
    });
    if (failed) throw new Error([failed.title, failed.body].filter(Boolean).join(": "));
  },

  // A layout that was put back or changed since may not have it: it goes in again (once).
  openAddon(a) {
    const name = a.main ?? a.id;
    if (a.show === "open") run("mod.open", { name });
    else if (a.show === "side") { this.showAddon(a); run("layout.show", { id: "side" }); run("layout.select", { stack: "side", child: name }); }
    else if (a.show === "tab") run("tab.new", { mod: name, name: a.title });
    else if (a.show === "pane") run("pane.split", { direction: "right", mod: name });
  },

  // One add-on: its preview, what it does, who made it, and its switch.
  addonCard(t, a, extra = null) {
    const on = this.addonOn(a), busy = this.addonBusy[a.id] ?? (a.source && this.gallery.busy[a.source] ? "Working…" : null), grant = this.addonGrant(a);
    const canOpen = on && !busy && ["open", "side", "tab", "pane"].includes(a.show);
    const link = (id, label, url) => this.textLink(t, id, label, () => openLink(url));
    const picture = a.source ? (a.pic && this.gallery.pics.has(a.pic) ? this.picFile(a) : null) : a.preview ? `addons/${a.id}/${a.preview}` : null;
    return v_flex().id(`st-a-card-${a.id}`).flex_1().min_w(0).rounded(14).overflow_hidden().border_1().border_color(on ? t.accent + "80" : t.border).bg(t.raised)
      .child(div().w_full().h(156).flex_none().overflow_hidden().rounded_t(13).bg(t.background)
        .when(Boolean(picture), (el) => el.child(image(picture).size_full().rounded_t(13)))
        .when(!picture, (el) => el.flex().items_center().justify_center().child(svg("frame/settings/blocks.svg").size(26).text_color(t.dim))))
      .child(v_flex().flex_1().p(14).gap(6)
        .child(h_flex().gap(8).items_center()
          .child(div().min_w(0).truncate().text_size(14.5).font_semibold().text_color(t.foreground).child(a.title))
          .when(on, (el) => el.child(div().flex_none().px(8).py(1).rounded(8).bg(t.done + "2b").text_size(12).font_semibold().text_color(t.done).child("On")))
          .child(div().flex_1())
          .when(Boolean(busy), (el) => el.child(div().flex_none().text_size(12).text_color(t.muted).child(busy)))
          .child(this.toggle(t, `st-a-${a.id}`, on, (_e, cx) => this.setAddon(a, !on, cx))))
        .child(div().id(`st-a-about-${a.id}`).text_size(12.5).line_height("18px").text_color(t.muted).tooltip(a.about).child(a.about.length > 170 ? a.about.slice(0, 165).replace(/\s+\S*$/, "") + "…" : a.about))
        .child(div().text_size(12).line_height("16px").text_color(t.dim)
          .child([WHERE[a.show] ? `${WHERE[a.show].replace(/\.$/, "")}.` : null, a.needs ? `Needs ${a.needs}.` : null, grant.declared.length ? `${on ? "May" : "Will be able to"} ${words(on ? grant.allowed : grant.declared)}.` : "Asks for no special access."].filter(Boolean).join(" ")))
        .when(on && grant.more.length > 0, (el) => el.child(h_flex().gap(10).items_center()
          .child(div().flex_1().min_w(0).text_size(12).text_color(t.blocked).child(`This version also asks to ${words(grant.more)}.`))
          .child(this.button(t, `st-a-allow-${a.id}`, "Allow", (_e, cx) => this.allowAddon(a, cx)))))
        .child(div().flex_1())
        .child(h_flex().h(32).gap(12).items_center()
          .child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(`By ${a.author} · ${a.license}`))
          .child(link(`st-a-repo-${a.id}`, "Source", a.repo))
          .child(link(`st-a-gal-${a.id}`, "Gallery", a.gallery))
          .child(div().flex_1())
          .when(Boolean(a.source) && !busy, (el) => el.child(this.textLink(t, `st-a-rm-${a.id}`, "Remove", (_e, cx) => this.removeFromGallery(a, cx))))
          .when(Boolean(extra), (el) => el.child(extra))
          .when(canOpen, (el) => el.child(this.button(t, `st-a-open-${a.id}`, "Open", () => { this.openAddon(a); if (a.show !== "open") this.leave(); })))));
  },

  // Cards two by two, each pair as tall as its taller one.
  addonPairs(t, list, extra = () => null) {
    const pairs = [];
    for (let i = 0; i < list.length; i += 2) pairs.push(list.slice(i, i + 2));
    return pairs.map((pair) => h_flex().w_full().gap(14).mb(14).items_stretch().children(pair.map((a) => this.addonCard(t, a, extra(a)))).when(pair.length < 2, (el) => el.child(div().flex_1())));
  },

  // The add-ons Zendr comes with, or the whole gallery.
  addonTabs(t) {
    return h_flex().gap(20).children([["included", "Comes with Zendr"], ["gallery", "Gallery"], ["vscode", "VS Code"]].filter(([id]) => id !== "vscode" || this.hasVscode).map(([id, label]) => div().id(`st-at-${id}`).role("tab").aria_selected(this.addonTab === id)
      .text_size(16).font_bold().cursor_pointer().text_color(this.addonTab === id ? t.foreground : t.dim + "b0").hover((s) => s.text_color(this.addonTab === id ? t.foreground : t.muted))
      .on_click((_e, cx) => { if (id === "vscode") return void run("mod.open", { name: "vscode" }); this.addonTab = id; if (id === "gallery") cx.spawn((cx) => this.loadGallery(cx)); cx.notify(); }).child(label)));
  },

  // What a page's search box and filters are set to, kept per page.
  addonView(kind, cx) {
    this.addonViews ??= {};
    let v = this.addonViews[kind];
    if (!v) {
      const input = InputState.new({ placeholder: kind === "claude" ? "Search Claude tools: usage, review, prompts…" : "Search add-ons: notes, run, git, games…" });
      v = this.addonViews[kind] = { input, q: "", state: "all", group: null, where: null };
      input.on("change", (_e, cx) => { v.q = input.value().trim().toLowerCase(); cx.notify(); });
    }
    return v;
  },

  addonMatches(a, v) {
    if (v.state === "on" && !this.addonOn(a)) return false;
    if (v.state === "off" && this.addonOn(a)) return false;
    if (v.group && a.group !== v.group) return false;
    if (v.where && a.show !== v.where) return false;
    if (!v.q) return true;
    const text = `${a.title} ${a.about} ${a.author} ${a.group} ${a.needs ?? ""} ${a.id}`.toLowerCase();
    return v.q.split(/\s+/).every((w) => text.includes(w));
  },

  // The search box and the rows of filter chips above the cards.
  addonFilters(t, kind, list, v) {
    const chip = (id, label, active, onClick, count) => this.pill(t, id, label, active, (_e, cx) => { onClick(); cx.notify(); }, count);
    const onN = list.filter((a) => this.addonOn(a)).length;
    const groups = [...new Set(list.map((a) => a.group))];
    const wheres = [...new Set(list.map((a) => a.show))];
    const WHERE_SHORT = { open: "Popup", side: "Side panel", status: "Status bar", tab: "Own tab", pane: "Beside terminal", place: "Window edge" };
    const row = (label, chips) => h_flex().w_full().gap(6).items_start()
      .child(div().w(54).h(30).flex_none().flex().items_center().text_size(11).text_color(t.dim).child(label))
      .child(h_flex().flex_1().min_w(0).gap(6).flex_wrap().children(chips));
    const busy = Boolean(v.q || v.state !== "all" || v.group || v.where);
    return v_flex().w_full().gap(8).pb(16)
      .child(h_flex().w_full().h(40).px(13).gap(10).items_center().rounded(10).bg(t.background).border_1().border_color(v.q ? t.accent : t.background === t.raised ? t.border : t.background)
        .child(svg(I("search")).size(14).flex_none().text_color(t.dim))
        .child(Input.new(v.input).flex_1().min_w(0).h_full().text_size(13).text_color(t.foreground))
        .when(busy, (el) => el.child(div().id(`st-af-clear-${kind}`).flex_none().text_size(12).text_color(t.accent).cursor_pointer().hover((s) => s.underline())
          .on_click((_e, cx) => { v.input.set_value(""); v.q = ""; v.state = "all"; v.group = null; v.where = null; cx.notify(); }).child("Clear"))))
      .child(row("Show", [
        chip(`st-af-all-${kind}`, "All", v.state === "all", () => (v.state = "all"), list.length),
        chip(`st-af-on-${kind}`, "On", v.state === "on", () => (v.state = "on"), onN),
        chip(`st-af-off-${kind}`, "Off", v.state === "off", () => (v.state = "off"), list.length - onN),
      ]))
      .child(row("Topic", groups.map((g, i) => chip(`st-af-g${i}-${kind}`, g, v.group === g, () => (v.group = v.group === g ? null : g), list.filter((a) => a.group === g).length))))
      .child(row("Shows", wheres.map((w) => chip(`st-af-w-${w}-${kind}`, WHERE_SHORT[w] ?? w, v.where === w, () => (v.where = v.where === w ? null : w), list.filter((a) => a.show === w).length))));
  },

  // The page: what add-ons are, how to turn one on, then each group.
  addonsPage(t, kind) {
    const all = (this.addons ?? []).filter((a) => a.kind === kind);
    const v = this.addonView(kind);
    const list = all.filter((a) => this.addonMatches(a, v));
    const onCount = all.filter((a) => this.addonOn(a)).length;
    const claude = kind === "claude";
    const intro = claude
      ? "Tools for working with Claude Code, made by people in the Herdr community. Flip a switch and it's there at once."
      : "More tools from the Herdr community gallery: runners, finders, notes, monitors and a few games. Flip a switch and it's there at once.";
    if (!claude && this.addonTab === "gallery") return v_flex().w_full().gap(16).child(this.addonTabs(t)).child(this.galleryPage(t));
    const head = v_flex().w_full().gap(14).pb(16)
      .when(!claude, (el) => el.child(this.addonTabs(t)))
      .child(div().w_full().min_w(0).pr(12).text_size(13).line_height("19px").text_color(t.muted).child(`${intro} ${onCount} of ${all.length} on.`));
    const foot = div().text_size(12).line_height("17px").text_color(t.dim)
      .child("Each add-on is its author's work, shipped unchanged with their licence (addons/<name>/LICENSE and NOTICE.md). Turning one off removes it again; nothing else of yours is touched.");
    if (!this.addons) return v_flex().w_full().child(head).child(div().py(12).text_size(13).text_color(t.dim).child("Reading the add-ons…"));
    if (this.addonsError) return v_flex().w_full().child(head).child(div().py(12).text_size(13).text_color(t.blocked).child(this.addonsError));
    const groups = [...new Set(list.map((a) => a.group))];
    return v_flex().w_full().child(head).child(this.addonFilters(t, kind, all, v))
      .when(!list.length, (el) => el.child(div().py(24).text_size(13).text_color(t.dim).child("Nothing matches. Try other words, or Clear.")))
      .children(groups.map((g) =>
      v_flex().w_full().pb(18).child(this.heading(t, g)).children(this.addonPairs(t, list.filter((a) => a.group === g)))))
      .child(foot);
  },
};
