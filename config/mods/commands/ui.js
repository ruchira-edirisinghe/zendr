// Zendr's look, shared by its mods: one charcoal surface, large plain titles, dark wells
// for typing, outlined cards that fill blue when picked, white for the main button.
// The master copy is config/ui/ui.js; scripts/sync_ui.py copies it into each mod
// (a mod can't import another's files).
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { exec, hc, home, sessionBridgeDir, setShared, shared, window, writeTextFile } from "herdr";

// Corners: a card, a control inside one, a small mark.
export const CARD = 14, CONTROL = 10, MARK = 8;

// The named session and space colours (mods/session-color), as hexes.
export const HUES = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
export const hue = (c) => (c ? HUES[c] ?? (String(c).startsWith("#") ? c : null) : null);

// Text that reads on a colour: near-black on a light one, white on a dark one.
export function ink(hex) {
  const n = parseInt(String(hex).slice(1, 7), 16);
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 140 ? "#0b0b0d" : "#ffffff";
}

// Settings → Features: each on unless turned off.
export const feature = (id) => (shared("zendr.features") ?? {})[id] !== false;

// The title a Windows shell leaves behind says nothing about the agent running in it.
export const shellTitle = (title) => /^(powershell|pwsh|cmd)$/i.test(String(title ?? "").trim());

// Narrower than this, the sidebar is a strip of icons: its lists have no room to be read.
export const STRIP = 250;

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export function since(ms) {
  const m = Math.floor(Math.max(0, Date.now() - ms) / 60000);
  return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

// How things arrive: up a little and in, each a moment after the one before.
export const arrive = (el, i = 0, from = 10) => el.relative()
  .enter("opacity", { duration: 200, delay: Math.min(i, 10) * 28 })
  .enter("top", { from, duration: 260, delay: Math.min(i, 10) * 28 });

export const heading = (t, text, size = 20) => div().flex_none().text_size(size).font_bold().text_color(t.foreground).child(text);

// Big words to switch between: the one you're on is white, the others grey.
// items: [{ id, label, count? }]
export function textTabs(t, id, items, on, pick, size = 20, gap = 20) {
  return h_flex().gap(gap).items_end().flex_none().children(items.map((it) => h_flex().id(`${id}-${it.id}`).role("tab").aria_selected(it.id === on)
    .gap(6).items_center().flex_none().cursor_pointer().text_size(size).font_bold()
    .text_color(it.id === on ? t.foreground : t.dim + "b0").hover((s) => s.text_color(it.id === on ? t.foreground : t.muted))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { pick(it.id, cx); cx.notify(); })
    .child(it.label)
    .when(Boolean(it.count), (el) => el.child(count(t, it.count, it.tone)))));
}

// A number beside a word. tone: a theme colour name when it matters ("blocked").
export const count = (t, n, tone) => div().flex_none().min_w(20).h(20).px(6).rounded(10).flex().items_center().justify_center()
  .bg(tone ? t[tone] : t.raised).text_size(11.5).font_semibold().text_color(tone ? ink(t[tone]) : t.muted).child(n > 99 ? "99+" : String(n));

// Where you type: a dark well. `extra` goes at its end (a shortcut, a clear button).
export function well(t, id, input, { icon = "mods/workspace-chrome/search.svg", focused = false, height = 40, size = 13.5, extra = null } = {}) {
  return h_flex().id(id).w_full().min_w(0).h(height).px(13).gap(10).items_center().rounded(CONTROL).bg(t.background)
    .border_1().border_color(focused ? t.accent : t.background === t.raised ? t.border : t.background)
    .cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .when(Boolean(icon), (el) => el.child(svg(icon).size(16).flex_none().text_color(t.dim)))
    .child(div().flex_1().min_w(0).child(Input.new(input).h_full().text_size(size).text_color(t.foreground)))
    .when(Boolean(extra), (el) => el.child(extra));
}

// A card you pick. on: blue (it washes in) with near-black text; else an outline on the surface.
export const card = (t, id, on = false) => v_flex().id(id).relative().rounded(CARD).border_1().cursor_pointer()
  .border_color(on ? t.accent : t.border).text_color(on ? t.accent_foreground : t.foreground)
  .child(div().id(`${id}-fill`).absolute().inset_0().rounded(CARD - 1).bg(t.accent).opacity(on ? 1 : 0).transition("opacity", 160))
  .when(!on, (el) => el.hover((s) => s.bg(t.hover).border_color(t.input)));

// A filled card in a stack. on: lighter, with a blue edge.
export const row = (t, id, on = false) => v_flex().id(id).relative().w_full().flex_none().rounded(CARD).border_1()
  .bg(on ? t.selected : t.raised).border_color(on ? t.accent : t.raised)
  .when(!on, (el) => el.hover((s) => s.bg(t.selected)));

// A square holding an icon or a letter.
export const tile = (t, inner, size = 36, fill = null) => h_flex().size(size).flex_none().rounded(Math.round(size * 0.28)).items_center().justify_center()
  .bg(fill ?? t.background).child(inner);
export const pic = (t, program, size = 18) => program?.icon
  ? (program.tint ? svg(program.icon).size(size).flex_none().text_color(t.foreground) : image(program.icon).w(size).h(size).flex_none())
  : svg("mods/workspace-chrome/terminal.svg").size(size - 1).flex_none().text_color(t.muted);

// Small choices in a line; the picked one is white. items: [{ id, label, icon?, tip?, tone? }]
// tone: a hex the choice is tinted with, quietly. fit: a longer one takes more of the line.
export const chips = (t, id, items, on, pick, height = 34, fit = false) => h_flex().gap(6).w_full().min_w(0).children(items.map((it) => {
  const picked = it.id === on;
  return h_flex().id(`${id}-${it.id}`)[fit ? "flex_auto" : "flex_1"]().min_w(0).h(height).px(5).gap(6).items_center().justify_center().rounded(CONTROL).border_1().cursor_pointer()
    .text_size(12.5).font_semibold().bg(picked ? t.solid : it.tone ? it.tone + "24" : "#00000000").border_color(picked ? t.solid : it.tone ? it.tone + "5c" : t.input).text_color(picked ? t.solid_foreground : it.tone ?? t.foreground)
    .when(!picked, (el) => el.hover((s) => s.bg(it.tone ? it.tone + "40" : t.hover)))
    .when(Boolean(it.tip), (el) => el.tooltip(it.tip))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); pick(it.id, cx); cx.notify(); })
    .when(Boolean(it.icon), (el) => el.child(svg(it.icon).size(14).flex_none()))
    .child(div().min_w(0).truncate().child(it.label));
}));

// The answers an agent waits for, each tinted by what it means: green goes ahead, blue goes
// ahead from now on, red doesn't. Others (a choice between options) take a hue each.
const REPLY_HUES = ["ansi5", "ansi6", "ansi3", "ansi4"];
export function replyTone(t, text, i = 0) {
  const s = String(text ?? "").toLowerCase();
  if (/^(no|deny|reject|cancel|stop|decline|abort)\b/.test(s)) return t.ansi1;
  if (/always|don.?t ask|do not ask|allow all|this session|auto-accept|\btrust\b/.test(s)) return t.ansi4;
  if (/^(yes|allow|approve|accept|proceed|continue|ok|run)\b/.test(s)) return t.ansi2;
  return t[REPLY_HUES[i % REPLY_HUES.length]];
}
export const replyChips = (t, id, options, pick, height = 34) => chips(t, id,
  options.map((o, i) => ({ id: o.id, label: o.label, tip: `${o.text} (${String(o.id).startsWith("menu:") ? "chooses it" : `presses ${o.id}`} in the terminal)`, tone: replyTone(t, o.text, i) })), null, pick, height, true);

// What an agent asks, off its screen: what it says above the choices, and the choices. Some are
// numbered (their digit answers); others only have a mark on one, moved with the arrows.
const CHOICE = /^([\s│|]*)([❯›▶]\s+)?(?:([1-9])[.)]\s+)?(\S.*?)[\s│|]*$/u, RULE = /[─━╌]{12,}/;
export function askOf(screen) {
  const lines = String(screen).split(/\r?\n/).map((l) => l.trimEnd()).slice(-60);
  let mark = -1;
  lines.forEach((l, i) => { if (/^[\s│|]*[❯›▶]\s+\S/u.test(l) && (/^[\s│|]*[❯›▶]\s+[1-9][.)]\s/u.test(l) || lines.slice(i + 1, i + 12).some((x) => /enter to (confirm|select)|esc to (cancel|exit)/i.test(x)))) mark = i; });
  if (mark < 0) return null;
  const column = (l) => { const m = CHOICE.exec(l); return m ? m[1].length + (m[2]?.length ?? 0) : -1; }, at = column(lines[mark]);
  const options = [];
  let top = mark, selected = 0;
  while (top > 0 && lines[top - 1].trim() && !RULE.test(lines[top - 1]) && column(lines[top - 1]) >= at) top--;
  for (let i = top; i < lines.length && lines[i].trim() && !RULE.test(lines[i]); i++) {
    if (column(lines[i]) !== at) continue; // a choice's own second line
    const m = CHOICE.exec(lines[i]);
    if (i === mark) selected = options.length;
    options.push({ id: m[3] ?? `menu:${m[4]}`, text: m[4] });
  }
  if (options.length < 2) return null;
  let from = top;
  while (from > 0 && top - from < 24 && !RULE.test(lines[from - 1])) from--;
  const said = lines.slice(from, top).map((l) => l.replace(/^[\s│|]+|[\s│|]+$/gu, "")).filter(Boolean);
  return { title: said[0] ?? null, lines: said.slice(1, 13), options: options.slice(0, 6), selected };
}
// The answers an agent waits for, whichever way it lists them (mods/review-spaces reads them).
export const repliesOf = (address) => (address && ((shared("agents.answers") ?? {})[address] ?? (shared("agents.asks") ?? {})[address]?.options)) || [];
// Gives one. A choice without a number is reached with the arrows, and entered only once the
// screen shows the mark on it.
export async function giveAnswer(address, id) {
  if (!String(id).startsWith("menu:")) return (await hc(["keys", address, String(id)])).code === 0;
  for (let tries = 0, moved = null; tries < 14; tries++) {
    const r = await hc(["read", address, "--lines", "60"]), ask = r.code === 0 ? askOf(r.stdout) : null;
    const to = ask?.options.findIndex((o) => o.id === id) ?? -1;
    if (to < 0) return false;
    if (to === ask.selected) return (await hc(["keys", address, "enter"])).code === 0;
    // Pressed already and not drawn yet: look again before pressing more.
    if (moved === ask.selected && tries % 4) continue;
    moved = ask.selected;
    await hc(["keys", address, ...Array(Math.abs(to - ask.selected)).fill(to > ask.selected ? "down" : "up")]);
  }
  return false;
}

// The one main button of a place: white, the full width unless told otherwise.
export const primary = (t, id, label, fn, { height = 42, off = false, icon = null, busy = false } = {}) => h_flex().id(id).role("button").h(height).px(18).gap(8).items_center().justify_center().rounded(CONTROL)
  .text_size(14).font_semibold().bg(off ? t.selected : t.solid).text_color(off ? t.dim : t.solid_foreground)
  .when(!off && !busy, (el) => el.cursor_pointer().hover((s) => s.opacity(0.9)).active((s) => s.opacity(0.78)))
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); if (!off && !busy) { fn(cx); cx.notify(); } })
  .when(busy, (el) => el.child(spinner(t, 15, t.solid_foreground)))
  .when(!busy && Boolean(icon), (el) => el.child(svg(icon).size(16)))
  .child(label);

export const outline = (t, id, label, fn, { height = 34, icon = null, tip = null, tone = null } = {}) => h_flex().id(id).role("button").h(height).px(13).gap(7).flex_none().items_center().justify_center().rounded(CONTROL)
  .border_1().border_color(tone ? t[tone] + "80" : t.input).text_size(12.5).font_semibold().text_color(tone ? t[tone] : t.foreground).cursor_pointer().hover((s) => s.bg(t.hover))
  .when(Boolean(tip), (el) => el.tooltip(tip))
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); cx.notify(); })
  .when(Boolean(icon), (el) => el.child(svg(icon).size(14)))
  .when(Boolean(label), (el) => el.child(label));

export const iconButton = (t, id, icon, tip, fn, { size = 34, glyph = 17, on = false } = {}) => h_flex().id(id).role("button").size(size).flex_none().items_center().justify_center().rounded(CONTROL)
  .cursor_pointer().bg(on ? t.selected : "#00000000").text_color(on ? t.foreground : t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
  .when(Boolean(tip), (el) => el.tooltip(tip))
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); cx.notify(); })
  .child(svg(icon).size(glyph));

export const spinner = (t, size = 13, color = null) => svg("mods/workspace-chrome/spinner.svg").size(size).flex_none().text_color(color ?? t.working).spin(900);

// What something is doing: always a word, never a colour alone.
export const WORDS = { working: "Working", blocked: "Needs you", done: "Done", idle: "Idle" };
export function state(t, status, size = 12) {
  if (!WORDS[status]) return null;
  return h_flex().flex_none().gap(5).items_center().text_size(size).font_medium().text_color(status === "idle" ? t.dim : t[status])
    .child(status === "working" ? spinner(t, size) : div().size(7).rounded(4).bg(status === "idle" ? t.dim : t[status]).when(status === "blocked", (el) => el.loop("opacity", { from: 0.35, to: 1, period: 1400 })))
    .child(WORDS[status]);
}

// A name and its value, as on a receipt.
export const fact = (t, name, value, color = null) => h_flex().gap(12).items_center().text_size(12.5)
  .child(div().flex_none().text_color(t.muted).child(name)).child(div().flex_1())
  .child(typeof value === "string" ? div().min_w(0).truncate().text_color(color ?? t.foreground).child(value) : value);

// Stand-ins for what's still loading: soft bars that breathe, one after the other.
export const bone = (t, id, w, h, i = 0, round = 6) => div().id(id).h(h).rounded(round).bg(t.foreground + "1c").flex_none()
  .when(typeof w === "number", (el) => el.w(w)).when(w === "full", (el) => el.w_full())
  .loop("opacity", { from: 0.35, to: 1, period: 1300 + i * 90 });
export const boneRows = (t, id, n, { tiles = true, height = 58, fill = null } = {}) => v_flex().id(id).w_full().gap(8).children(Array.from({ length: n }, (_, i) =>
  h_flex().w_full().h(height).px(12).gap(12).items_center().rounded(CARD).bg(fill ?? t.raised)
    .when(tiles, (el) => el.child(bone(t, `${id}-t${i}`, 34, 34, i, 10)))
    .child(v_flex().flex_1().gap(8).child(bone(t, `${id}-a${i}`, 90 + ((i * 47) % 70), 10, i)).child(bone(t, `${id}-b${i}`, 130 + ((i * 31) % 60), 8, i)))));

// Nothing here yet: what it's for, and how to start.
export const empty = (t, icon, title, text, action = null) => v_flex().w_full().px(18).py(28).gap(8).items_center()
  .child(tile(t, svg(icon).size(20).text_color(t.muted), 44))
  .child(div().mt(4).text_size(14.5).font_semibold().text_color(t.foreground).child(title))
  .child(div().text_size(12.5).line_height("18px").text_color(t.muted).text_center().child(text))
  .when(Boolean(action), (el) => el.child(div().mt(6).child(action)));

// A panel's top: its name in large type, a line under it, its buttons.
export const panelHead = (t, title, note, buttons = []) => h_flex().flex_none().pl(16).pr(10).pt(12).pb(10).gap(4).items_center()
  .child(v_flex().flex_1().min_w(0).gap(1).child(heading(t, title)).when(Boolean(note), (el) => el.child(div().truncate().text_size(12).text_color(t.dim).child(note))))
  .children(buttons);
export const section = (t, label, extra = null) => h_flex().px(4).pt(16).pb(8).gap(7).items_center().text_size(13).font_semibold().text_color(t.muted).child(label).when(Boolean(extra), (el) => el.child(extra));
// The box at a panel's foot. It stands clear of what's above it and of the edges.
export const sheet = (t, id) => v_flex().id(id).w_full().flex_none().bg(t.raised).rounded(18).p(14).gap(12);

export const toggle = (t, id, on, fn) => div().id(id).role("switch").aria_selected(on).relative().w(42).h(24).flex_none().rounded(12).cursor_pointer().bg(on ? t.accent : t.input)
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); fn(!on, cx); cx.notify(); })
  .child(div().id(`${id}-knob`).absolute().top(3).left(on ? 21 : 3).size(18).rounded(9).bg("#ffffff").transition("left", 160));

// How Claude Code starts, as the New session box is set: through TeamClaude (`tclaude`) or as
// itself, and with or without asking before it acts. `argv`: how it would start otherwise.
export const claudeLaunch = () => shared("claude.launch") ?? {};
export function claudeArgv(argv, { machine = null } = {}) {
  if (!Array.isArray(argv) || !/(^|[\\/])claude(\.exe|\.cmd)?$/i.test(argv[0] ?? "")) return argv;
  const { team, skip } = claudeLaunch();
  // TeamClaude is this computer's: another machine starts plain Claude Code.
  return [team && !machine ? "tclaude" : argv[0], ...argv.slice(1), ...(skip && !argv.includes("--dangerously-skip-permissions") ? ["--dangerously-skip-permissions"] : [])];
}

// ---- the session bridge's folder (mods/review-tabs/chat.js reads it, the Hub writes to it)
const slashed = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
export const bridgeRoot = () => slashed(sessionBridgeDir());
// Who the person at the keyboard (or the phone) is on the bridge.
export const ME = { id: "hub", name: "user", role: "human" };

export async function listDir(path) {
  const r = window()?.platform === "windows"
    ? await exec("cmd", ["/d", "/c", "dir", "/b", path.replace(/\//g, "\\")], { timeout: 5000 }).catch(() => null)
    : await exec("ls", ["-1", path], { timeout: 5000 }).catch(() => null);
  return r?.code === 0 ? r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
}

async function makeDir(path) {
  if (window()?.platform === "windows") await exec("cmd", ["/d", "/c", "mkdir", path.replace(/\//g, "\\")], { timeout: 5000 }).catch(() => null);
  else await exec("mkdir", ["-p", path], { timeout: 5000 }).catch(() => null);
}

// Writes a message into each one's inbox, as the bridge itself queues one, and a record of it,
// which the chat shows.
export async function bridgeSend(names, body, kind = "message") {
  const dir = bridgeRoot(), at = Date.now(), newId = () => `${Date.now()}-${Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, "0")}`;
  for (const name of names) {
    if (!/^[\w.-]+$/.test(name)) throw new Error(`"${name}" isn't a name on the bridge`);
    const message = { id: newId(), kind, from: { ...ME, cwd: slashed(home()) }, to: name, body, createdAt: at };
    await makeDir(`${dir}/inbox/${name}`);
    await writeTextFile(`${dir}/inbox/${name}/${message.id}.json`, JSON.stringify(message), null);
  }
  const flat = body.replace(/\s+/g, " ").trim(), event = { v: 1, id: newId(), at, kind, from: { id: ME.id, name: ME.name }, to: names, preview: flat.length <= 80 ? flat : `${flat.slice(0, 79)}…` };
  const entry = { id: event.id, at, kind, from: ME.name, session: ME.id, to: names, text: body };
  setShared("bridge.chat", [...(shared("bridge.chat") ?? []), entry].slice(-120));
  await makeDir(`${dir}/events`);
  await writeTextFile(`${dir}/events/${event.id}.json`, JSON.stringify(event), null).catch(() => null);
}
