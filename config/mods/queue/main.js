// The queue: messages that wait until an agent is free, or until a time, and then go to it one
// after another. Write the next steps while it works. Prompts you use often can be saved and
// put back with a click (~/.config/herdr-app/prompts.json: [{ name, text }]).
// This is the window; review-tabs/queue.js sends them, whether this is open or not.
// Opened by review-tabs (review-tabs.queue) as a dialog with props { terminal }.
// Settings → Features: queue.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { props, closeOverlay, theme, agents, panes, spaces, shared, setShared, appHome, readTextFile, writeTextFile } from "herdr";
import { CARD, CONTROL, arrive, chips, count, empty, heading, iconButton, outline, pic, primary, row, state, tile, well } from "./ui.js";

const QUEUE = "agent.queue";
const icon = (name) => `mods/queue/${name}.svg`;
const two = (n) => String(n).padStart(2, "0");
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").trim();

// When a message goes. Each gives the time it waits for, or null: as soon as the agent is free.
const WHEN = [
  { id: "free", label: "When it's free", tip: "After what it's doing now, and after the messages before it", at: () => null },
  { id: "30", label: "In 30 min", at: () => Date.now() + 30 * 60000 },
  { id: "120", label: "In 2 hours", at: () => Date.now() + 120 * 60000 },
  { id: "morning", label: "At 9:00", tip: "The next 9:00", at: () => { const d = new Date(); if (d.getHours() >= 9) d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d.getTime(); } },
];
function clock(at) {
  const d = new Date(at), today = new Date().toDateString() === d.toDateString();
  return `${today ? "Today" : "Tomorrow"} at ${d.getHours()}:${two(d.getMinutes())}`;
}

// Every agent, with the name its tab shows.
function listAgents() {
  const tabs = spaces().flatMap((s) => (s.tabs ?? []).map((tab) => ({ ...tab, space: s })));
  return agents().map((a) => {
    const pane = panes().find((p) => p.terminal === a.address), tab = tabs.find((x) => x.id === pane?.tab);
    const named = tab?.named && tab.name !== a.program?.name ? tab.name : null;
    return { id: a.address, status: a.status, program: a.program, name: pane?.name || named || clean(pane?.title) || a.program?.name || "Agent", space: tab?.space?.name ?? "" };
  });
}

export default class Queue extends View {
  init(_props, cx) {
    const all = listAgents(), asked = props()?.terminal;
    this.to = all.some((a) => a.id === asked) ? asked : all.find((a) => a.status === "working")?.id ?? all[0]?.id ?? null;
    this.when = "free";
    this.text = "";
    this.note = null;
    this.saved = [];
    this.input = InputState.new({ placeholder: "What should it do next?" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.note = null; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.add(cx));
    this.input.focus();
    cx.timer.after(400, () => this.input.focus());
    cx.timer.every(5000, (cx) => cx.notify());
    this.handle = cx.focus_handle();
    cx.spawn(async (cx) => {
      try { const l = JSON.parse((await readTextFile(this.file())) ?? "[]"); this.saved = Array.isArray(l) ? l.filter((p) => typeof p?.text === "string") : []; } catch { this.saved = []; }
      cx.notify();
    });
  }

  file() { return `${appHome()}/prompts.json`; }
  close() {}
  leave() { closeOverlay(props()?.overlay); }
  waiting(id) { return shared(QUEUE)?.[id]?.items ?? []; }

  // Changes one agent's list.
  change(id, edit) {
    const all = { ...(shared(QUEUE) ?? {}) }, items = edit([...(all[id]?.items ?? [])]);
    if (items.length) all[id] = { ...all[id], name: listAgents().find((a) => a.id === id)?.name ?? all[id]?.name, items };
    else delete all[id];
    setShared(QUEUE, all);
  }

  add(cx) {
    const text = this.input.value().trim();
    if (!text || !this.to) return;
    const at = WHEN.find((w) => w.id === this.when).at();
    this.change(this.to, (items) => [...items, { id: `${Date.now()}-${items.length}`, text, ...(at ? { at } : {}) }]);
    this.input.set_value("");
    this.text = "";
    cx.notify();
  }

  async save(list, cx) {
    try {
      const raw = await readTextFile(this.file()).catch(() => null);
      await writeTextFile(this.file(), JSON.stringify(list, null, 2) + "\n", raw);
      this.saved = list;
    } catch (e) { this.note = `Couldn't save it: ${e?.message ?? e}`; }
    cx.notify();
  }

  agentRow(t, a) {
    const on = a.id === this.to, n = this.waiting(a.id).length;
    return h_flex().id(`q-a-${a.id}`).role("button").aria_selected(on).w_full().flex_none().h(50).px(10).gap(10).items_center().rounded(CONTROL + 2).cursor_pointer()
      .bg(on ? t.selected : "#00000000").when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { this.to = a.id; this.input.focus(); cx.notify(); })
      .child(tile(t, pic(t, a.program, 17), 32, t.canvas))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(13.5).font_semibold().child(a.name))
        .child(state(t, a.status, 11.5) ?? div().text_size(11.5).text_color(t.dim).child("Ready")))
      .when(n > 0, (el) => el.child(count(t, n)));
  }

  item(t, it, i, n) {
    return arrive(row(t, `q-i-${it.id}`).child(h_flex().pl(14).pr(8).py(11).gap(10).items_center()
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().text_size(13.5).line_height("19px").child(it.text.length > 220 ? it.text.slice(0, 219) + "…" : it.text))
        .child(div().text_size(12).text_color(it.failed ? t.blocked : t.muted).child(it.failed ? "Didn't go through. Trying again shortly." : it.at ? clock(it.at) : i === 0 ? "Next, when it's free" : "After the one before it")))
      .when(i > 0, (el) => el.child(iconButton(t, `q-up-${it.id}`, icon("up"), "Send it sooner", () => this.change(this.to, (l) => { [l[i - 1], l[i]] = [l[i], l[i - 1]]; return l; }), { size: 30, glyph: 15 })))
      .child(iconButton(t, `q-del-${it.id}`, icon("trash"), "Take it off the queue", () => this.change(this.to, (l) => l.filter((x) => x.id !== it.id)), { size: 30, glyph: 15 }))), Math.min(i, 6));
  }

  render(cx) {
    const t = theme(), all = listAgents();
    if (this.to && !all.some((a) => a.id === this.to)) this.to = all[0]?.id ?? null;
    const to = all.find((a) => a.id === this.to), items = to ? this.waiting(to.id) : [], typed = this.text.trim();
    const known = this.saved.some((p) => p.text === typed);
    return v_flex().id("queue").track_focus(this.handle).size_full().min_h(0).rounded(15).bg(t.popover).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.leave(); cx.stop_propagation(); } })
      .child(h_flex().flex_none().pl(20).pr(12).pt(16).pb(4).items_center()
        .child(div().flex_1().child(heading(t, "Queue"))).child(iconButton(t, "q-close", "mods/workspace-chrome/x.svg", "Close (Esc)", () => this.leave())))
      .child(div().flex_none().px(20).pb(14).text_size(13).line_height("19px").text_color(t.muted)
        .child("Write the next steps while an agent works. Each message waits until it's free, then goes in by itself."))
      .when(!all.length, (el) => el.child(empty(t, icon("queue"), "No agents running", "Start one, then queue messages for it here.")))
      .when(Boolean(to), (el) => el.child(h_flex().flex_1().min_h(0).items_start().px(16).pb(16).gap(16)
        .child(v_flex().id("q-agents").w(212).h_full().flex_none().gap(3).p(6).rounded(CARD).border_1().border_color(t.border).overflow_y_scroll().children(all.map((a) => this.agentRow(t, a))))
        .child(v_flex().flex_1().min_w(0).h_full().min_h(0).gap(10)
          .child(well(t, "q-text", this.input, { icon: null, focused: true, height: 48, size: 14.5,
            extra: typed && !known ? iconButton(t, "q-keep", icon("bookmark"), "Save this prompt to use again", (cx) => this.save([{ name: typed.slice(0, 40), text: typed }, ...this.saved], cx), { size: 30, glyph: 15 }) : null }))
          .when(this.saved.length > 0, (el) => el.child(h_flex().w_full().flex_wrap().gap(6).children(this.saved.slice(0, 8).map((p, i) => h_flex().id(`q-p-${i}`).h(28).pl(11).pr(4).gap(4).items_center().rounded(14).bg(t.raised).cursor_pointer().hover((s) => s.bg(t.selected))
            .tooltip(p.text).on_click((_e, cx) => { this.input.set_value(p.text); this.text = p.text; this.input.focus(); cx.notify(); })
            .child(div().max_w(150).truncate().text_size(12).text_color(t.muted).child(p.name || p.text))
            .child(iconButton(t, `q-px-${i}`, "mods/workspace-chrome/x.svg", "Forget this prompt", (cx) => this.save(this.saved.filter((x) => x !== p), cx), { size: 20, glyph: 11 }))))))
          .child(chips(t, "q-when", WHEN, this.when, (id) => { this.when = id; }))
          .child(primary(t, "q-add", `Queue it for ${to.name.length > 34 ? to.name.slice(0, 33) + "…" : to.name}`, (cx) => this.add(cx), { off: !typed }))
          .when(Boolean(this.note), (e) => e.child(div().text_size(12.5).text_color(t.blocked).child(this.note)))
          .child(h_flex().pt(6).px(2).gap(8).items_center().child(div().flex_1().text_size(14).font_semibold().child(items.length ? "Waiting" : "Nothing waiting"))
            .when(items.length > 1, (e) => e.child(outline(t, "q-clear", "Clear all", () => this.change(to.id, () => []), { height: 28 }))))
          .child(v_flex().id("q-list").flex_1().min_h(0).overflow_y_scroll().gap(8)
            .children(items.map((it, i) => this.item(t, it, i, items.length)))
            .when(!items.length, (e) => e.child(div().px(2).text_size(12.5).line_height("18px").text_color(t.dim).child(to.status === "blocked" ? "It's waiting for your answer now: what you queue goes in after that." : to.status === "working" ? "It's working. What you queue goes in when it's done." : "It's free: what you queue goes in right away.")))))));
  }
}
