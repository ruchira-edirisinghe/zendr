// Small drawings of what a thing looks like, for its card: a theme as a little window in its
// own colours, and the Claude mods as what they add. Drawn, so they're sharp at any size and
// cost no download. The same file is in the app's frame/settings.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";

const line = (w, color, h = 4) => div().w(w).h(h).rounded(h / 2).flex_none().bg(color);

// A theme's colours, by what they're for, from what themes() gives.
export const fromTheme = (c) => ({ bg: c.background, side: c.chrome ?? c.raised ?? c.background, fg: c.terminal_foreground ?? c.foreground, dim: c.ansi8 ?? c.muted, accent: c.accent, line: c.border,
  keyword: c.ansi5, string: c.ansi2, func: c.ansi4, type: c.ansi3, number: c.ansi1, comment: c.ansi8 ?? c.muted });

// Lines of code: [indent, [width, kind]…].
const CODE = [
  [0, [22, "keyword"], [40, "func"], [16, "fg"]],
  [10, [18, "keyword"], [26, "fg"], [34, "string"]],
  [10, [58, "comment"]],
  [10, [14, "keyword"], [30, "type"], [14, "number"], [22, "fg"]],
  [20, [34, "func"], [44, "string"]],
  [20, [16, "keyword"], [20, "fg"]],
  [0, [10, "fg"]],
  [0, [22, "keyword"], [32, "type"], [26, "func"]],
  [10, [28, "fg"], [18, "number"]],
];
// A window in a theme's colours. scale: how large its lines are; lines: how many fit; round: its
// top corners, to sit in a card's.
export function themeThumb(c, { side = true, scale = 1, lines = 7, round = [0, 0] } = {}) {
  const k = (n) => Math.round(n * scale);
  return h_flex().size_full().items_start().overflow_hidden().bg(c.bg).rounded_tl(round[0]).rounded_tr(round[1])
    .when(side, (el) => el.child(v_flex().w("24%").h_full().flex_none().px(k(8)).py(k(10)).gap(k(8)).bg(c.side).rounded_tl(round[0]).border_r(1).border_color(c.line ?? c.side)
      .child(line(k(24), c.fg, k(4)))
      .child(div().w_full().h(k(13)).rounded(k(4)).bg((c.accent ?? c.fg) + "38").px(k(4)).flex().items_center().child(line(k(20), c.accent ?? c.fg, k(4))))
      .children([18, 26, 14].map((w) => line(k(w), c.dim, k(4))))))
    .child(v_flex().flex_1().min_w(0).h_full().px(k(12)).py(k(10)).gap(k(8)).overflow_hidden()
      .children(CODE.slice(0, lines).map(([indent, ...parts]) => h_flex().flex_none().gap(k(5)).pl(k(indent)).children(parts.map(([w, kind]) => line(k(w), c[kind] ?? c.fg, k(4))))))
      .child(div().w(k(5)).h(k(9)).flex_none().bg(c.accent ?? c.fg)));
}

// What each Claude mod adds, in the window's own colours.
const pill = (color, w, n = null) => h_flex().h(13).w(w).px(4).gap(3).rounded(5).items_center().flex_none().border_1().border_color(color + "90").bg(color + "26").when(Boolean(n), (el) => el.child(div().size(4).rounded(2).bg(color))).child(line(w - (n ? 20 : 12), color, 3));
const DRAW = {
  "next-steps": (t) => v_flex().size_full().p(12).gap(7).justify_end().child(line(96, t.muted)).child(line(70, t.muted)).child(div().flex_1())
    .child(h_flex().gap(4).child(pill(t.ansi4, 38, 1)).child(pill(t.ansi5, 34, 2)).child(pill(t.ansi6, 40, 3)))
    .child(h_flex().w_full().h(18).px(6).gap(4).items_center().rounded(5).border_1().border_color(t.accent).child(line(4, t.accent, 9)).child(line(44, t.dim))),
  "session-bridge": (t) => h_flex().size_full().px(12).items_center().children([t.ansi6, null, t.ansi5].map((c) => c
    ? v_flex().flex_1().h(56).p(7).gap(6).rounded(6).border_1().border_color(c + "a0").bg(c + "1c").child(line(22, c)).child(line(30, t.dim, 3)).child(line(24, t.dim, 3)).child(line(28, t.dim, 3))
    : v_flex().w(26).flex_none().gap(8).items_center().child(line(18, t.ansi6, 3)).child(div().size(7).rounded(4).bg(t.foreground)).child(line(18, t.ansi5, 3)))),
  "model-router": (t) => v_flex().size_full().px(14).justify_center().gap(9).children([[t.ansi2, 34], [t.ansi3, 66], [t.ansi1, 104]].map(([c, w]) => h_flex().gap(8).items_center().child(div().size(8).rounded(4).flex_none().bg(c)).child(line(w, c, 7)))),
};
export const modThumb = (t, name) => DRAW[name]?.(t) ?? null;
