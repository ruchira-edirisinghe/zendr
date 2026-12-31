// The coordinator, always at hand: a card at the top of the sidebar while "Always on" is set (the
// hub's switch, Settings → Features). What it's doing, the answers it waits for, and a box to tell
// it something. Its session runs in a space of its own, which the Sessions list leaves out.
// review-tabs starts it with Zendr and shows this block.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState } from "gpui-base";
import { agents, hc, layout, panes, run, settings, shared, spaces, theme } from "herdr";
import { CONTROL, find, outline, replyChips, row, state, tile, well } from "./ui.js";

const RAIL = 46;

export default class Coordinator extends View {
  init(_props, cx) {
    this.input = InputState.new({ placeholder: "Tell the coordinator…" });
    this.input.on("submit", (_e, cx) => this.send(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.note = null;
    this.asked = null;
  }

  now() {
    const id = shared("coordinator")?.space, space = spaces().find((s) => s.id === id) ?? null;
    const tabs = new Set((space?.tabs ?? []).map((x) => x.id)), all = panes().filter((p) => tabs.has(p.tab) && p.terminal);
    const pane = all.find((p) => p.program?.agent) ?? null;
    return { space, pane, agent: pane ? agents().find((a) => a.address === pane.terminal) ?? null : null };
  }

  async send(cx) {
    const text = this.input.value().trim(), { pane } = this.now();
    if (!text) return;
    if (!pane) { this.note = "It isn't running."; cx.notify(); return; }
    const r = await hc(["send", pane.terminal, text]).catch((e) => ({ code: 1, stderr: String(e) }));
    if (r.code === 0) { this.input.set_value(""); this.note = null; }
    else this.note = this.now().agent?.status === "blocked" ? "Answer its question first." : "It couldn't be told that just now.";
    cx.notify();
  }

  // The block is as tall as what's in it.
  fit(px) {
    const now = find(layout(), "coordinator")?.size?.px;
    if (now === px) this.asked = null;
    else if (this.asked !== px) { this.asked = px; run("layout.resize", { id: "coordinator", px }); }
  }

  render() {
    const t = theme(), narrow = (find(layout(), "sidebar")?.size?.px ?? 296) < 160;
    const { space, pane, agent } = this.now(), status = agent?.status ?? null;
    const crown = (size) => tile(t, svg("mods/hub/crown.svg").size(Math.round(size / 2)).text_color(pane ? "#ffffff" : t.muted), size, pane ? "#8b7cf6" : null);
    const show = () => { if (space) run("space.select", { id: space.id }); else run("review-tabs.coordinator"); };
    if (narrow) {
      this.fit(RAIL);
      return h_flex().size_full().justify_center().items_start().child(div().id("co-rail").relative().cursor_pointer().tooltip(`Coordinator${pane ? "" : ": not running"}`).on_click(show).child(crown(36))
        .when(status === "blocked" || status === "done", (el) => el.child(div().absolute().top(-2).right(-2).size(9).rounded(5).bg(t[status]))));
    }
    const replies = status === "blocked" ? (shared("agents.answers") ?? {})[pane.terminal] ?? [] : [];
    const said = pane ? (shared("agents.summaries") ?? {})[pane.terminal] ?? "Ready for work." : space ? "It stopped." : "Not running.";
    return div().size_full().child(v_flex().id("co-box").w_full().flex_none().px(12).pb(12)
      .on_size_change((size) => this.fit(Math.ceil(size.height / (settings().zoom || 1))))
      .child(row(t, "coordinator", Boolean(space?.active)).p(12).gap(10)
        .when(status === "blocked" && !space?.active, (el) => el.border_color(t.blocked + "99"))
        .child(h_flex().id("co-head").gap(11).items_center().cursor_pointer().tooltip("Show its terminal").on_click(show)
          .child(crown(36))
          .child(v_flex().flex_1().min_w(0).gap(2)
            .child(h_flex().gap(8).items_center().child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(t.foreground).child("Coordinator")).when(Boolean(status), (el) => el.child(state(t, status, 11.5))))
            .child(div().truncate().text_size(12).text_color(status === "blocked" ? t.blocked : t.muted).child(said))))
        .when(replies.length > 0, (el) => el.child(replyChips(t, "co-answer", replies, (id) => { hc(["keys", pane.terminal, id]).catch(() => {}); }, 32)))
        .when(!pane, (el) => el.child(outline(t, "co-start", "Start it", () => run("review-tabs.coordinator"))))
        .when(status === "blocked" && !replies.length, (el) => el.child(outline(t, "co-open", "Answer in its terminal", show)))
        .when(Boolean(pane) && status !== "blocked", (el) => el.child(h_flex().gap(7).items_center()
          .child(div().flex_1().min_w(0).child(well(t, "co-input", this.input, { icon: null, focused: this.typing, height: 36, size: 13 })))
          .child(h_flex().id("co-send").role("button").size(36).flex_none().items_center().justify_center().rounded(CONTROL).bg(t.accent).cursor_pointer().hover((s) => s.opacity(0.88)).tooltip("Send (Enter)")
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); this.send(cx); }).child(svg("mods/hub/send.svg").size(16).text_color("#ffffff")))))
        .when(Boolean(this.note), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.note)))));
  }
}
