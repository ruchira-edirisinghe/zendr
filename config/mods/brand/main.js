// The sidebar's top: Zendr's mark (it opens the overview), search, settings, and the fold button.
import { View, div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, run, window, shared, setShared, layout, updates } from "herdr";
import { find, iconButton, feature, STRIP } from "./ui.js";

const WIDTH = 296;
// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const width = () => find(layout(), "sidebar")?.size?.px ?? WIDTH;

// The strip's own width (on macOS the traffic lights need more).
const strip = () => (window()?.platform === "macos" ? 76 : 56);

function fold() {
  const narrow = width() < STRIP;
  if (!narrow) setShared("sidebar.width", width());
  setShared("sidebar.collapsed", !narrow);
  run("layout.resize", { id: "sidebar", px: narrow ? Math.max(WIDTH, shared("sidebar.width") ?? 0) : strip() });
}

// The gear carries a dot while an update waits for you.
function settings(t) {
  const { app, mode } = updates(), key = window()?.platform === "macos" ? "Cmd+," : "Ctrl+,";
  const fresh = Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading)));
  return div().relative().flex_none()
    .child(iconButton(t, "brand-settings", "mods/workspace-chrome/settings.svg", fresh ? `Settings (an update is ready)` : `Settings (${key})`, () => run("app.settings")))
    .when(fresh, (el) => el.child(div().absolute().top(6).right(6).size(7).rounded(4).bg(t.accent)));
}

export default class Brand extends View {
  // Dragged into a strip: once the edge rests, it takes the strip's own width.
  settle(cx) {
    const now = width();
    if (now >= STRIP || now === strip() || now === this.seen) return;
    this.seen = now;
    cx.timer.after(450, () => {
      this.seen = null;
      if (width() === now) run("layout.resize", { id: "sidebar", px: strip() });
    });
  }

  render(cx) {
    this.settle(cx);
    const t = theme(), narrow = width() < STRIP, mac = window()?.platform === "macos" && !window()?.fullscreen;
    const mark = image("frame/welcome/herdr.png").size(28).rounded(8);
    if (narrow) return h_flex().size_full().items_center().justify_center()
      .when(!mac, (el) => el.child(div().id("brand").cursor_pointer().tooltip("Show the sidebar").on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(fold).child(mark)));
    return h_flex().size_full().pl(mac ? 78 : 16).pr(10).gap(2).items_center()
      .child(h_flex().flex_1().min_w(0).child(h_flex().id("brand").gap(10).items_center().rounded(10).pr(10).cursor_pointer()
        .when(feature("overview"), (el) => el.tooltip("Overview: every session at a glance").on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => run("review-tabs.overview")))
        .child(mark).child(div().text_size(18).font_bold().text_color(t.foreground).child("Zendr"))))
      .child(iconButton(t, "brand-search", "mods/workspace-chrome/search.svg", "Search everything", () => run("review-tabs.search")))
      .child(settings(t))
      .child(iconButton(t, "brand-fold", "mods/workspace-chrome/sidebar.svg", "Fold the sidebar", fold));
  }
}
