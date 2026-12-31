// Notifications, as a drawer on the right (the layout's "side" stack, beside the hub).
// What needs you is pinned on top as cards with Go to it / Dismiss; everything else is a
// quiet timeline below, by day. The log is shared("inbox.log"), written by review-tabs
// (agents, the session bridge) and review-toast (other toasts). Preferences: Settings →
// Notifications (shared("notify.prefs")). Opened by the toolbar's Notifications toggle
// (Ctrl+Shift+I); without a "side" drawer in the layout it opens as a popup instead.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, shared, setShared, appHome, readTextFile, writeTextFile, hc } from "herdr";
import { row, tile, chips, primary, outline, iconButton as roundButton, panelHead, section, empty, arrive } from "./ui.js";

const icon = (name) => `mods/inbox/${name}.svg`;
// Every kind says itself in words and an icon, not by colour alone.
const KINDS = {
  blocked: { label: "Needs you", icon: "alert", color: "blocked" },
  done: { label: "Finished", icon: "done", color: "done" },
  command: { label: "Finished", icon: "done", color: "done" },
  bridge: { label: "Message", icon: "message", color: "accent" },
  error: { label: "Error", icon: "alert", color: "blocked" },
  warning: { label: "Warning", icon: "alert", color: "working" },
  other: { label: "Notice", icon: "info", color: "accent" },
};
const FOREVER = 9e12;

export function kindOf(e) {
  if (e.kind === "agent") return e.status === "blocked" ? "blocked" : "done";
  if (e.kind === "bridge") return "bridge";
  if (e.kind === "command") return "command";
  if (e.kind === "toast" && (e.note === "blocked" || e.note === "done" || e.note === "bridge" || e.note === "command")) return e.note;
  // The app's agent toasts from before they were named: "<agent> needs you" / "finished".
  if (e.kind === "toast" && !e.note && e.action?.name === "agent.focus") return e.level === "error" ? "blocked" : "done";
  return e.level === "error" ? "error" : e.level === "warning" ? "warning" : "other";
}

function ago(at) {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
}
const clock = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
function day(at) {
  const d = new Date(at), today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return at >= start ? "Earlier today" : at >= start - 86400000 ? "Yesterday" : `${d.getDate()} ${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getMonth()]}`;
}

// What a notification says, in one line, and who it's from.
function headline(e) {
  if (e.kind !== "agent") return e.title || "Notification";
  const said = e.body && e.body.toLowerCase() !== (e.app ?? "").toLowerCase() && !/^(claude|codex|gemini|opencode|amp)$/i.test(e.body) ? e.body : null;
  return said ?? `${e.space_name ?? "An agent"} ${kindOf(e) === "blocked" ? "needs you" : "finished"}`;
}
const who = (e) => [e.space_name || (e.kind === "bridge" ? "Session bridge" : null), e.kind === "agent" ? e.app : null].filter(Boolean).join(" · ");
const detail = (e) => (e.kind === "agent" ? null : e.body || null);
const cut = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + "…" : s);

const setLog = (fn) => setShared("inbox.log", fn(shared("inbox.log") ?? []));

// Goes to where a notification came from and marks it read.
export function open(entry) {
  if (!entry) return;
  setLog((log) => log.map((e) => (e.id === entry.id ? { ...e, read: true } : e)));
  if (entry.terminal) {
    if (entry.space) run("space.select", { id: entry.space });
    if (entry.tab) run("tab.select", { id: entry.tab });
    run("pane.focus", { terminal: entry.terminal });
  } else if (entry.action?.name) run(entry.action.name, entry.action.args ?? {});
}

// Changes settings.json's `notifications` the way the Settings screen does: only if
// nobody changed the file meanwhile.
async function changeNotes(edit) {
  const file = `${appHome()}/settings.json`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const raw = await readTextFile(file).catch(() => null);
    let person;
    try { person = raw ? JSON.parse(raw) : {}; } catch { return false; }
    if (!person || typeof person !== "object" || Array.isArray(person)) return false;
    person.notifications = { ...(person.notifications ?? {}) };
    edit(person.notifications);
    try { await writeTextFile(file, JSON.stringify(person, null, 2) + "\n", raw); return true; } catch {}
  }
  return false;
}

export default class Inbox extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    if (props()?.overlay) this.handle.focus();
    cx.timer.every(30000, (cx) => cx.notify()); // "5m" keeps moving.
  }

  close() {
    if (props()?.overlay) closeOverlay(props().overlay);
    else run("layout.hide", { id: "side" });
  }

  // Something waiting on you: a card you act on, with the answers it offers.
  card(t, e, i) {
    const k = KINDS[kindOf(e)], color = t[k.color] ?? t.accent, more = detail(e);
    const replies = e.terminal ? (shared("agents.answers") ?? {})[e.terminal] ?? [] : [];
    const ask = (shared("agents.summaries") ?? {})[e.terminal];
    const read = () => setLog((log) => log.map((x) => (x.id === e.id ? { ...x, read: true } : x)));
    return arrive(row(t, `inbox-card-${e.id}`).p(14).gap(12).bg(t.selected).border_color(color + "b0")
      .child(h_flex().gap(11).items_center()
        .child(tile(t, svg(icon(k.icon)).size(19).text_color(color), 38, color + "26"))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().gap(8).child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(t.foreground).child(headline(e))).child(div().flex_none().text_size(11.5).text_color(t.dim).child(ago(e.at))))
          .child(div().truncate().text_size(12).text_color(color).child([k.label, who(e)].filter(Boolean).join(" · ")))))
      .when(Boolean(more || ask), (el) => el.child(div().text_size(12.5).line_height("18px").text_color(t.muted).child(cut(more || ask, 200))))
      .when(replies.length > 0, (el) => el.child(chips(t, `inbox-answer-${e.id}`, replies.map((o) => ({ id: o.id, label: o.label, tip: o.text })), null, (id) => { hc(["keys", e.terminal, id]).catch(() => {}); read(); })))
      .child(h_flex().gap(8)
        .child(div().flex_1().child(primary(t, `inbox-go-${e.id}`, "Go to it", () => open(e), { height: 36 })))
        .child(outline(t, `inbox-dismiss-${e.id}`, "Dismiss", read, { height: 36, tip: "Mark it read and move it down" }))), i);
  }

  // Everything else: one quiet line each.
  line(t, e) {
    const k = KINDS[kindOf(e)], color = t[k.color] ?? t.accent, from = who(e);
    return h_flex().id(`inbox-${e.id}`).w_full().flex_none().px(8).py(9).gap(12).items_center().rounded(12).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(`${k.label}. Click to go there.`)
      .on_click(() => open(e))
      .child(div().relative().flex_none().child(tile(t, svg(icon(k.icon)).size(16).text_color(e.read ? t.dim : color), 32, t.raised))
        .when(!e.read, (el) => el.child(div().absolute().top(-2).right(-2).size(9).rounded(5).bg(t.accent))))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(13).font_medium().text_color(e.read ? t.muted : t.foreground).child(headline(e)))
        .child(div().truncate().text_size(12).text_color(t.dim).child([k.label, from].filter(Boolean).join(" · "))))
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child(ago(e.at)))
      .child(roundButton(t, `inbox-x-${e.id}`, icon("x"), "Remove", () => setLog((log) => log.filter((x) => x.id !== e.id)), { size: 24, glyph: 12 }));
  }

  render(cx) {
    const t = theme(), log = shared("inbox.log") ?? [], prefs = shared("notify.prefs") ?? {};
    const unread = log.filter((e) => !e.read).length;
    const quiet = (prefs.quiet_until ?? 0) > Date.now();
    const waiting = log.filter((e) => !e.read && kindOf(e) === "blocked");
    const rest = log.filter((e) => !waiting.includes(e));
    const timeline = [];
    let last = null;
    for (const e of rest) {
      const d = day(e.at);
      if (d !== last) { timeline.push(section(t, d)); last = d; }
      timeline.push(this.line(t, e));
    }

    const all = () => setLog((l) => l.map((e) => ({ ...e, read: true })));
    return v_flex().id("inbox").track_focus(this.handle).size_full().min_h(0).text_color(t.foreground).text_size(13)
      .when(Boolean(props()?.overlay), (el) => el.bg(t.canvas))
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } })
      .child(panelHead(t, "Alerts", quiet ? (prefs.quiet_until >= FOREVER ? "Do not disturb is on" : `Quiet until ${clock(prefs.quiet_until)}`) : unread ? `${unread} new` : "Nothing new", [
        roundButton(t, "inbox-dnd", icon("moon"), quiet ? "Show pop-ups and play sounds again" : "Do not disturb: hold pop-ups and sounds for an hour",
          () => changeNotes((x) => { if (quiet) { delete x.quiet_until; delete x.quiet_mode; } else { x.quiet_until = Date.now() + 3600000; x.quiet_mode = "hour"; } }), { on: quiet }),
        roundButton(t, "inbox-settings", icon("settings"), "Notification settings", () => run("app.settings", { section: "alerts" })),
        roundButton(t, "inbox-close", icon("x"), "Close (Esc)", () => this.close())]))
      .child(v_flex().id("inbox-list").flex_1().min_h(0).overflow_y_scroll().px(4).pb(12)
        .when(waiting.length > 0, (el) => el.child(v_flex().gap(8).children(waiting.map((e, i) => this.card(t, e, i)))))
        .children(timeline)
        .when(!log.length, (el) => el.child(empty(t, icon("bell"), "You're all caught up", "When an agent needs you or finishes, it shows up here."))))
      .when(log.length > 0, (el) => el.child(h_flex().flex_none().px(4).pt(8).pb(4).gap(8).items_center()
        .child(div().flex_1().child(primary(t, "inbox-read", unread ? "Mark all read" : "All read", all, { height: 40, off: !unread })))
        .child(outline(t, "inbox-clear", null, () => setLog(() => []), { height: 40, icon: icon("trash"), tip: "Clear all notifications" }))));
  }
}
