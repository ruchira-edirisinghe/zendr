// Grab: the links, paths, commit ids and addresses on the focused terminal's screen, newest
// first. Type to narrow, Enter copies, Ctrl+Enter opens a link (or types a path into the
// terminal), a digit takes that line. Opened by review-tabs.grab with props { terminal }.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { props, closeOverlay, theme, hc, exec, window, notify } from "herdr";
import { CONTROL, well, boneRows, empty } from "./ui.js";

const KINDS = [
  ["Link", "mods/review-file/icons/html.svg", /\bhttps?:\/\/[^\s<>"'`|│]+[^\s<>"'`|│.,;:!?)\]}]/g],
  ["Path", "mods/workspace-chrome/folder.svg", /(?:[A-Za-z]:[\\/]|~[\\/]|\.{1,2}[\\/]|\/(?=[\w.-]+\/))[^\s<>"'`|│:*?]+(?::\d+)?/g],
  ["File", "mods/workspace-chrome/file-text.svg", /\b[\w@.-]+(?:[\\/][\w@.-]+)*\.(?:[cm]?[jt]sx?|rs|go|py|rb|java|kt|swift|cs?|cpp|h|md|json|ya?ml|toml|html?|s?css|sh|ps1|sql|txt|log|png|jpe?g|webp|svg)\b(?::\d+)?/g],
  ["Commit", "mods/workspace-chrome/git-branch.svg", /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/g],
  ["Address", "mods/workspace-chrome/server.svg", /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b|\blocalhost:\d+\b/g],
];

export function pick(screen) {
  const seen = new Map(), lines = screen.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    let line = lines[i];
    for (const [kind, icon, re] of KINDS) {
      line = line.replace(re, (text) => { if (!seen.has(text)) seen.set(text, { kind, icon, text }); return " ".repeat(text.length); });
    }
  }
  return [...seen.values()].slice(0, 200);
}

export default class Grab extends View {
  init(_props, cx) {
    this.list = null; this.at = 0; this.query = "";
    this.input = InputState.new({ placeholder: "Links, paths and ids on this screen" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value().trim().toLowerCase(); this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.take(this.shown()[this.at], cx));
    this.handle = cx.focus_handle();
    this.input.focus();
    cx.timer.after(200, () => this.input.focus());
    cx.spawn(async (cx) => {
      const r = await hc(["read", props()?.terminal ?? "", "--lines", "400"]).catch(() => null);
      this.list = r?.code === 0 ? pick(r.stdout) : [];
      cx.notify();
    });
  }

  shown() { return (this.list ?? []).filter((x) => !this.query || x.text.toLowerCase().includes(this.query) || x.kind.toLowerCase() === this.query); }

  take(x, cx, open = false) {
    if (!x) return;
    closeOverlay(props()?.overlay);
    if (open && x.kind === "Link") {
      const p = window()?.platform;
      // The address goes as one argument, never through a shell.
      exec(p === "windows" ? "rundll32" : p === "macos" ? "open" : "xdg-open", p === "windows" ? ["url.dll,FileProtocolHandler", x.text] : [x.text]).catch(() => {});
      return;
    }
    cx.write_to_clipboard(x.text);
    notify({ title: "Copied", body: x.text, level: "info", timeout: 1800 });
  }

  render(cx) {
    const t = theme(), list = this.shown();
    return v_flex().id("grab").track_focus(this.handle).size_full().min_h(0).p(12).gap(10).bg(t.popover).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = Math.min(list.length - 1, this.at + 1);
        else if (e.key === "up") this.at = Math.max(0, this.at - 1);
        else if (e.key === "enter" && (e.modifiers.control || e.modifiers.platform)) this.take(list[this.at], cx, true);
        else if (e.key === "escape") closeOverlay(props()?.overlay);
        else return;
        cx.stop_propagation(); cx.notify();
      })
      .child(well(t, "grab-find", this.input, { focused: true, height: 44 }))
      .child(v_flex().id("grab-list").flex_1().min_h(0).gap(2).overflow_y_scroll()
        .when(this.list === null, (el) => el.child(boneRows(t, "grab-bones", 4, { height: 44, fill: "#00000000" })))
        .when(this.list !== null && !list.length, (el) => el.child(empty(t, "mods/workspace-chrome/search.svg", "Nothing to grab", this.query ? "Nothing here matches that." : "No links, paths or ids on this screen.")))
        .children(list.slice(0, 60).map((x, i) => h_flex().id(`grab-${i}`).flex_none().h(42).px(12).gap(12).items_center().rounded(CONTROL).cursor_pointer()
          .when(i === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((e, cx) => this.take(x, cx, e.modifiers?.control || e.modifiers?.platform))
          .child(svg(x.icon).size(16).flex_none().text_color(t.muted))
          .child(div().flex_1().min_w(0).truncate().font_family("JetBrains Mono").text_size(12.5).child(x.text))
          .child(div().flex_none().text_size(12).text_color(t.dim).child(x.kind)))))
      .child(div().flex_none().px(4).text_size(12).text_color(t.dim).child("Enter copies, Ctrl+Enter opens a link"));
  }
}
