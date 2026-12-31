// The close button's question: put Zendr away by the clock, or close it. And when something is
// still running, what to do with it. Opened by the app with props
// { step: "choose" | "running", tasks: [{ title, place, detail, busy, working }], tray }.
// Enter takes the first choice, Esc stays.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, theme, window } from "herdr";

const RED = "#e5605a";

export default class Close extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.remember = false;
  }

  leave() { closeOverlay(props().overlay); }

  pick(how) {
    this.leave();
    run("app.close", { how, remember: this.remember });
  }

  quit(stop) {
    this.leave();
    run("app.quit", stop ? { confirmed: true, stop: true } : { confirmed: true });
  }

  // What's running, a few by name.
  tasks(t, busy) {
    const shown = busy.slice(0, 4);
    return v_flex().w_full().rounded(13).border_1().border_color(t.border).bg(t.background).p(6)
      .children(shown.map((x, i) => h_flex().id(`cl-task-${i}`).w_full().h(42).px(10).gap(11).items_center()
        .enter("opacity", { duration: 180, delay: i * 40 })
        .child(x.working ? svg("mods/workspace-chrome/spinner.svg").size(15).flex_none().text_color(t.accent).spin(900)
          : svg("mods/workspace-chrome/terminal.svg").size(15).flex_none().text_color(t.done))
        .child(div().flex_1().min_w(0).truncate().text_size(13.5).font_semibold().text_color(t.foreground).child(x.title))
        .child(div().max_w(220).flex_none().truncate().text_size(12.5).text_color(t.muted).child(x.detail || x.place))))
      .when(busy.length > shown.length, (el) => el.child(div().px(10).py(7).text_size(12.5).text_color(t.muted).child(`and ${busy.length - shown.length} more`)));
  }

  // One of the two ways: a picture, what it's called, what happens then.
  way(t, id, hue, icon, title, about, pick, i) {
    return v_flex().id(id).role("button").flex_1().min_w(0).p(18).gap(13).rounded(16).border_1().border_color(hue + "70").bg(hue + "1c").cursor_pointer()
      .relative().enter("opacity", { duration: 200, delay: 40 + i * 50 }).enter("top", { from: 10, duration: 240, delay: 40 + i * 50 })
      .hover((s) => s.bg(hue + "33").border_color(hue)).on_click(pick)
      .child(div().size(44).rounded(14).bg(hue).flex().items_center().justify_center().child(svg(`frame/close/${icon}.svg`).size(22).text_color("#ffffff")))
      .child(v_flex().gap(5)
        .child(div().text_size(16).font_bold().text_color(t.foreground).child(title))
        .child(div().text_size(12.5).line_height("18px").text_color(t.muted).child(about)));
  }

  wide(t, id, label, onClick, look) {
    const el = h_flex().id(id).role("button").h(42).px(16).items_center().justify_center().rounded(12).cursor_pointer().text_size(13.5).font_semibold().on_click(onClick).child(label);
    return look === "solid" ? el.w_full().bg(t.solid).text_color(t.solid_foreground).hover((s) => s.opacity(0.88))
      : look === "stop" ? el.flex_1().bg(RED + "24").border_1().border_color(RED + "80").text_color(t.foreground).hover((s) => s.bg(RED + "40"))
      : el.flex_1().border_1().border_color(t.input).text_color(t.foreground).hover((s) => s.bg(t.hover));
  }

  render(cx) {
    const t = theme(), p = props() ?? {};
    const busy = (p.tasks ?? []).filter((x) => x.busy), running = p.step === "running";
    const mac = window()?.platform === "macos", where = p.tray ? (mac ? "the menu bar" : "the tray") : "the taskbar";
    const first = () => (running ? this.quit(false) : this.pick("tray"));
    const it = busy.length === 1 ? "it" : "them";
    const title = !running ? "Close Zendr?" : busy.length === 1 ? "Something is still running" : `${busy.length} things are still running`;
    const about = running ? "If you leave it running, it goes on without Zendr and is here when you open it again. You won't get alerts until then."
      : busy.length ? `${busy.length === 1 ? "One thing is" : `${busy.length} things are`} running right now.` : "Nothing is running right now.";
    return v_flex().id("close").track_focus(this.handle).size_full().min_h(0).p(22).gap(18).rounded(18).bg(t.popover)
      .on_key_down((e, cx) => {
        if (e.key === "enter") first();
        else if (e.key === "escape") this.leave();
        else return;
        cx.stop_propagation();
      })
      .child(v_flex().gap(6)
        .child(div().text_size(21).font_bold().text_color(t.foreground).child(title))
        .child(div().text_size(13.5).line_height("20px").text_color(t.muted).child(about)))
      .when(running, (el) => el.child(this.tasks(t, busy))
        .child(v_flex().w_full().gap(9)
          .child(this.wide(t, "cl-keep", `Close, and leave ${it} running`, () => this.quit(false), "solid"))
          .child(h_flex().w_full().gap(9)
            .child(this.wide(t, "cl-stop", `Stop ${it} and close`, () => this.quit(true), "stop"))
            .child(this.wide(t, "cl-cancel", "Cancel", () => this.leave())))))
      .when(!running, (el) => el
        .child(h_flex().w_full().gap(13).items_stretch()
          .child(this.way(t, "cl-tray", t.accent, "tray", `Keep it in ${where}`, "The window goes away. Agents, alerts and your phone stay connected.", () => this.pick("tray"), 0))
          .child(this.way(t, "cl-quit", RED, "power", "Close completely", "Alerts and the phone connection stop. Your terminals keep running in the background.", () => this.pick("quit"), 1)))
        .child(h_flex().w_full().items_center().justify_between()
          .child(h_flex().id("cl-remember").role("check_box").aria_selected(this.remember).gap(10).items_center().cursor_pointer().on_click((_e, cx) => { this.remember = !this.remember; cx.notify(); })
            .child(div().size(20).rounded(6).border_1().border_color(this.remember ? t.accent : t.input).bg(this.remember ? t.accent : t.background).flex().items_center().justify_center()
              .when(this.remember, (b) => b.child(svg("frame/close/check.svg").size(13).text_color("#ffffff"))))
            .child(div().text_size(13).text_color(t.foreground).child("Don't ask again")))
          .child(div().text_size(12).text_color(t.dim).child("Settings, Start and close changes it"))));
  }
}
