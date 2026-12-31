// Settings → About: which Zendr this is, who makes it, what it's built from, and updates.

import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, updates, window, openOverlay } from "herdr";

const CREATOR = { name: "Ruchira Edirisinghe", site: "https://ruchiraedirisinghe.com", shown: "ruchiraedirisinghe.com" };
const REPO = "https://github.com/ruchira-edirisinghe/zendr";
const SYSTEMS = { windows: "Windows", macos: "macOS", linux: "Linux" };

const icon = (name) => `frame/settings/${name}.svg`;
// A button that leads out of Zendr: an icon in its owner's colour, and a word.
const chip = (t, id, label, glyph, hue, url) => h_flex().id(id).role("link").h(34).px(13).gap(8).items_center().flex_none().rounded(17).cursor_pointer()
  .bg(hue + "24").text_size(12.5).font_semibold().text_color(t.foreground).tooltip(url).hover((s) => s.bg(hue + "42")).on_click((_e, cx) => cx.open_url(url))
  .child(svg(icon(glyph)).size(15).flex_none().text_color(hue)).child(label);
const face = (letters, hue, size) => div().size(size).flex_none().rounded(size / 2).bg(hue).flex().items_center().justify_center().text_size(size * 0.36).font_bold().text_color("#ffffff").child(letters);
const badge = (t, text, hue) => div().flex_none().px(9).py(2).rounded(11).bg(hue + "2e").text_size(12).font_semibold().text_color(t.foreground).child(text);
const sheet = (t) => v_flex().rounded(16).border_1().border_color(t.border).bg(t.raised).overflow_hidden();
const small = (t, text) => div().text_size(12.5).line_height("18px").text_color(t.muted).child(text);

// Someone to thank: a band in their colour, their name, what they made, and the way to it.
const person = (t, id, name, letters, hue, about, page, made) => sheet(t).flex_grow(1).flex_basis(270).min_w(0)
  .child(div().w_full().h(46).flex_none().rounded_t(15).bg(hue + "38"))
  .child(v_flex().w_full().px(18).pb(18).gap(10)
    .child(div().mt(-27).flex_none().child(div().size(56).rounded(28).bg(t.raised).flex().items_center().justify_center().child(face(letters, hue, 50))))
    .child(h_flex().id(id).role("link").gap(5).items_center().cursor_pointer().tooltip(page).hover((s) => s.opacity(0.75)).on_click((_e, cx) => cx.open_url(page))
      .child(div().text_size(17).font_bold().text_color(t.foreground).child(name)).child(svg(icon("arrow-out")).size(15).text_color(t.muted)))
    .child(small(t, about))
    .child(h_flex().gap(8).flex_wrap().pt(2).children(made.map(([label, glyph, url], i) => chip(t, `${id}-${i}`, label, glyph, hue, url)))));

// One of the last few ways out: the whole tile is the button.
const tileLink = (t, id, title, about, glyph, hue, url) => v_flex().id(id).role("link").flex_grow(1).flex_basis(170).min_w(0).p(16).gap(12).rounded(16).border_1().border_color(t.border).bg(t.raised)
  .cursor_pointer().tooltip(url).hover((s) => s.bg(t.selected).border_color(hue)).on_click((_e, cx) => cx.open_url(url))
  .child(h_flex().w_full().items_center().justify_between()
    .child(div().size(36).rounded(11).bg(hue + "2b").flex().items_center().justify_center().child(svg(icon(glyph)).size(18).text_color(hue)))
    .child(svg(icon("arrow-out")).size(16).text_color(t.dim)))
  .child(v_flex().gap(3).child(div().text_size(14.5).font_semibold().text_color(t.foreground).child(title)).child(small(t, about)));

export const aboutMethods = {
  // Opens a page in the browser.
  link(t, id, label, url, { size = 13, weight = "font_medium" } = {}) {
    return h_flex().id(id).role("link").gap(5).items_center().cursor_pointer().text_size(size)[weight]().text_color(t.accent).tooltip(url)
      .hover((s) => s.opacity(0.8)).on_click((_e, cx) => cx.open_url(url))
      .child(label).child(svg("frame/settings/external.svg").size(size - 1).text_color(t.accent));
  },

  about(t) {
    const u = updates(), a = u.app, base = u.base ?? {};
    const initials = CREATOR.name.split(" ").map((w) => w[0]).join("");
    const news = u.off_because ? "Updates are turned off by HERDR_APP_NO_UPDATE."
      : a.ready ? `Zendr ${a.ready} is ready. Restart to use it; your terminals keep running.`
      : a.downloading ? "Downloading the new version…"
      : a.available ? `Zendr ${a.available} is available.`
      : u.checking ? "Checking…"
      : !a.updates ? "This copy was built from source, so it doesn't update itself."
      : u.checked ? "You have the newest version." : "Not checked yet.";
    const act = a.ready ? this.button(t, "ab-restart", "Restart to update", () => run("app.update"))
      : a.available && !a.downloading ? (a.installs === false ? this.link(t, "ab-page", "Get it", a.page) : this.button(t, "ab-get", "Download", () => run("app.download_update")))
      : a.updates && !u.checking && !a.downloading && !u.off_because ? this.button(t, "ab-check", "Check now", () => run("app.check_updates")) : div();

    return v_flex().w_full().gap(26)
      .child(h_flex().w_full().p(20).gap(18).items_center().flex_wrap().rounded(16).border_1().border_color(t.border).bg(t.raised)
        .child(image("frame/welcome/herdr.png").size(72).rounded(18).flex_none())
        .child(v_flex().flex_1().min_w(200).gap(4)
          .child(h_flex().gap(10).items_center().flex_wrap()
            .child(div().text_size(26).font_bold().text_color(t.foreground).child("Zendr"))
            .child(div().px(10).py(3).rounded(20).bg(t.accent + "2e").text_size(12.5).font_semibold().text_color(t.accent).child(`Version ${a.version}`)))
          .child(div().text_size(13.5).line_height("19px").text_color(t.muted).child("Terminals and coding agents that keep running, on your desk and on your phone."))))
      .child(v_flex().w_full().child(this.heading(t, "Made by"))
        .child(sheet(t).w_full()
          .child(div().w_full().h(46).flex_none().rounded_t(15).bg("#8b7cf638"))
          .child(h_flex().w_full().px(18).pb(16).gap(14).items_end().flex_wrap()
            .child(div().mt(-24).size(70).flex_none().rounded(35).bg(t.raised).flex().items_center().justify_center().child(face(initials, "#8b7cf6", 62)))
            .child(v_flex().flex_1().min_w(180).gap(2).pt(12)
              .child(h_flex().id("ab-creator").role("link").gap(5).items_center().cursor_pointer().tooltip(CREATOR.site).hover((s) => s.opacity(0.75)).on_click((_e, cx) => cx.open_url(CREATOR.site))
                .child(div().text_size(19).font_bold().text_color(t.foreground).child(CREATOR.name)).child(svg(icon("arrow-out")).size(16).text_color(t.muted)))
              .child(small(t, "Creator of Zendr")))
            .child(chip(t, "ab-site", CREATOR.shown, "globe", "#8b7cf6", CREATOR.site)))))
      .child(v_flex().w_full().child(this.heading(t, "Built on Herdr"))
        .child(sheet(t).w_full()
          .child(h_flex().w_full().p(18).gap(15).items_center().flex_wrap()
            .child(div().size(52).flex_none().rounded(15).bg(t.accent).flex().items_center().justify_center().child(svg(icon("terminal")).size(26).text_color("#ffffff")))
            .child(v_flex().flex_1().min_w(190).gap(3)
              .child(h_flex().gap(9).items_center().child(div().text_size(19).font_bold().text_color(t.foreground).child("Herdr")).child(badge(t, base.herdr ?? "", t.accent)))
              .child(small(t, "The original app, by the Herdr authors. Zendr grew from their work: thank you.")))
            .child(h_flex().gap(8).flex_none()
              .child(chip(t, "ab-herdr-site", "Website", "globe", t.accent, "https://herdr.dev"))
              .child(chip(t, "ab-herdr-src", "GitHub", "code", t.accent, "https://github.com/herdrdev/herdr-app"))))
          .child(h_flex().w_full().px(18).py(12).gap(10).items_center().flex_wrap().rounded_b(15).bg(t.background + "80")
            .child(div().size(8).flex_none().rounded(4).bg(t.done))
            .child(div().text_size(13).font_semibold().text_color(t.foreground).child("herdr-core")).child(badge(t, u.core?.version ?? base.core ?? "", t.done))
            .child(div().flex_1().min_w(150).text_size(12.5).text_color(t.muted).child("Also theirs. It keeps your terminals running."))
            .child(chip(t, "ab-core-src", "GitHub", "code", t.done, "https://github.com/herdrdev/herdr-core"))))
        .child(this.caption(t, "Apache License 2.0. Zendr is a separate build, not made or endorsed by the Herdr authors.")))
      .child(v_flex().w_full().child(this.heading(t, "Thanks to"))
        .child(h_flex().w_full().gap(12).items_stretch().flex_wrap()
          .child(person(t, "ab-iddhi", "Iddhi Sulakshana", "IS", "#22a99a", "The Claude mods, with the bridge the hub and the coordinator talk through, and the Telegram MCP.", "https://github.com/iddhi-sulakshana",
            [["Claude mods", "puzzle", "https://github.com/iddhi-sulakshana/claude-mods"], ["Telegram MCP", "send", "https://github.com/iddhi-sulakshana/telegram-mcp"]]))
          .child(person(t, "ab-leo", "Leo Felcianas", "LF", "#e3814f", "KV, the vault that lets agents use your keys without ever seeing them.", "https://github.com/DFanso",
            [["KV", "key", "https://github.com/DFanso/key-vault-for-llm"]])))
        .child(sheet(t).w_full().mt(12).child(h_flex().w_full().px(18).py(14).gap(14).items_center().flex_wrap()
          .child(div().size(40).flex_none().rounded(12).bg("#d9649a2b").flex().items_center().justify_center().child(svg(icon("bell")).size(19).text_color("#d9649a")))
          .child(v_flex().flex_1().min_w(190).gap(2)
            .child(h_flex().gap(6).items_center().child(div().text_size(15).font_bold().text_color(t.foreground).child("cmux")).child(small(t, "by Manaflow")))
            .child(small(t, "Inspired the inbox, the attention rings and the space details. No cmux code is used.")))
          .child(chip(t, "ab-cmux", "cmux.com", "globe", "#d9649a", "https://cmux.com")))))
      .child(this.group(t, "Updates", [
        this.row(t, "This version", news, act),
        this.row(t, "Update automatically", "Looks every hour, downloads a new version and installs it when you quit or restart. Off: Zendr still tells you when there's one.",
          this.toggle(t, "ab-auto", u.mode === "auto", (_e, cx) => this.change((p) => { if (u.mode === "auto") p.updates = "notify"; else delete p.updates; }, cx))),
        this.row(t, "What's new", "The changes in this version.", this.button(t, "ab-new", "Show", () => { this.leave(); run("app.whats_new"); })),
      ]))
      .child(v_flex().w_full().child(this.heading(t, "More"))
        .child(h_flex().w_full().gap(12).items_stretch().flex_wrap()
          .child(tileLink(t, "ab-src", "Source code", "Open source, on GitHub.", "code", "#5b8def", REPO))
          .child(tileLink(t, "ab-rel", "Every version", "For Windows, macOS and Android.", "download", "#3fae6a", `${REPO}/releases`))
          .child(tileLink(t, "ab-bug", "Report a problem", "Say what happened and how.", "bug", "#e3814f", `${REPO}/issues/new`)))
        .child(this.caption(t, `${SYSTEMS[window()?.platform] ?? window()?.platform ?? ""} · Zendr ${a.version} · herdr-core ${u.core?.version ?? "?"}`)));
  },
};
