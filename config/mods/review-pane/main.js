// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "review-pane" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.
// Like cmux's attention ring, a pane whose agent needs you (or just finished) gets a
// tinted header with a coloured edge until it moves on.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, shared } from "herdr";
import { hue, state, pic } from "./ui.js";

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Pane extends View {
  init() { this.hovered = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, tip, command, args) {
    return div()
      .id(id)
      .size(24)
      .flex().items_center().justify_center()
      .rounded(7)
      .text_color(t.dim)
      .tooltip(tip)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/review-pane/${icon}.svg`).size(14));
  }

  render(cx) {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "Terminal";
    const st = p.status;
    const pane = p.pane;
    // Done rings only until the pane is focused (Herdr then turns it idle).
    // Settings → Notifications can turn rings off.
    const ring = (st === "blocked" || st === "done") && (shared("notify.prefs") ?? {}).rings !== false ? st : null;
    const tint = hue((shared("agent.colors") ?? {})[p.terminal]);
    // What keys do here, when it isn't the usual: said on the pane, since a wrong guess types.
    const mark = (id, color, text, tip) => div().id(id).flex_none().h(20).px(8).flex().items_center().rounded(10).bg(color + "2b").text_size(11).font_semibold().text_color(color).tooltip(tip).child(text);
    return h_flex()
      .id(`pane-head-${pane}`)
      .relative()
      .size_full()
      .pl(16).pr(8)
      .gap(9)
      .items_center()
      .bg(t.background)
      .text_size(13)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(ring), (el) => el.child(div().id(`pane-ring-${pane}`).absolute().inset_0().bg(t[ring] + "24").enter("opacity", 240)))
      .when(Boolean(tint), (el) => el.child(div().size(9).flex_none().rounded(3).bg(tint)))
      .child(pic(t, p.program, 15))
      .child(div().flex_none().truncate().max_w(280).font_semibold().text_color(p.focused ? t.foreground : t.muted).child(name))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(folder(p.cwd)))
      .when(Boolean(p.broadcast), (el) => el.child(mark(`ph-b-${pane}`, t.working, "Typing everywhere", "What you type goes to every pane of this tab")))
      .when(Boolean(p.read_only), (el) => el.child(mark(`ph-ro-${pane}`, t.muted, "Read only", "Keys don't reach this program")))
      .when(Boolean(st) && st !== "idle", (el) => el.child(state(t, st, 12)))
      .when(this.hovered || (shared("zendr.features") ?? {}).pane_buttons === true, el => el.child(h_flex().gap(1)
        .child(this.button(t, `ph-r-${pane}`, "split-right", "New terminal to the right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "New terminal below", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", p.zoomed ? "Back to its size" : "Fill the tab", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "Close", "pane.close", { pane }))));
  }
}
