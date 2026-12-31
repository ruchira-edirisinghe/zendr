// Settings → KV and Telegram: the KV vault (by Leo Felcianas) and the Telegram MCP (by Iddhi
// Sulakshana), when they're on this computer. Zendr runs their own commands. KV only ever tells
// it names and rules, never a secret; a passphrase is typed into kv itself, in a terminal.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, run, shared } from "herdr";

const KV = "https://github.com/DFanso/key-vault-for-llm", TG = "https://github.com/iddhi-sulakshana/telegram-mcp";
const MODES = { ask: ["Asks you", "#e3a04f"], auto: ["Allowed", "#3fae6a"], allow: ["Allowed", "#3fae6a"], deny: ["Blocked", "#e5605a"] };
const missing = (e) => /ENOENT|not found|cannot find|No such file|program not found/i.test(String(e?.message ?? e));
const said = (r) => `${r.stdout ?? ""}\n${r.stderr ?? ""}`;

async function askKv() {
  let status;
  try { status = await exec("kv", ["status"], { timeout: 15000 }); } catch (e) { return missing(e) ? { here: false } : { here: true, error: String(e?.message ?? e).slice(0, 200) }; }
  const text = said(status), locked = /^\s*(locked|no vault)/im.test(text);
  const kv = { here: true, locked, none: /no vault|kv init/i.test(text), hello: /(Windows Hello|Touch ID) unlock is on/i.exec(text)?.[1] ?? null, handles: [] };
  if (!locked) try {
    const r = await exec("kv", ["list", "--json"], { timeout: 15000 });
    if (r.code === 0) kv.handles = JSON.parse(r.stdout).map((h) => ({ name: String(h.name), kind: String(h.kind ?? ""), about: String(h.description ?? ""), mode: String(h.mode ?? "") }));
  } catch { /* the list stays empty */ }
  return kv;
}

async function askTelegram() {
  let r;
  try { r = await exec("tgmcp", ["status"], { timeout: 15000 }); } catch (e) { return missing(e) ? { here: false } : { here: true, error: String(e?.message ?? e).slice(0, 200) }; }
  const line = (name) => new RegExp(`^${name}:\\s*(.+)$`, "im").exec(said(r))?.[1]?.trim() ?? "";
  const who = /connected as ([^,(]+)/i.exec(line("telegram"))?.[1]?.trim();
  return { here: true, running: /^pid/i.test(line("daemon")), who, tray: /^connected/i.test(line("tray app")) || /^connected/i.test(line("menu bar app")), sessions: Number.parseInt(line("sessions"), 10) || 0 };
}

export const connectMethods = {
  loadConnect(cx) {
    cx.spawn(async (cx) => {
      await Promise.all([askKv().then((k) => { this.kv = k; cx.notify(); }), askTelegram().then((x) => { this.telegram = x; cx.notify(); })]);
    });
  },

  // Runs one of their commands, says how it went, and looks again.
  connectDo(cx, command, args, done) {
    this.connectSaid = null;
    this.connecting = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec(command, args, { timeout: 60000 }), text = said(r).trim();
        const there = /already exists/i.test(text);
        this.connectSaid = r.code === 0 || there ? { ok: true, text: there ? "Claude Code is connected already." : done } : { ok: false, text: text.split("\n").pop().slice(0, 220) || "It didn't work." };
      } catch (e) { this.connectSaid = { ok: false, text: String(e?.message ?? e).slice(0, 220) }; }
      this.connecting = false;
      this.loadConnect(cx);
      cx.notify();
    });
    cx.notify();
  },

  // One of their own screens, in a terminal tab.
  connectOpen(name, argv) { this.leave(); run("tab.new", { name, argv }); },

  // Its name, how it is, and the buttons for it.
  connectHead(t, { icon, hue, title, by, about, tone, word, buttons }) {
    return v_flex().w_full().rounded(16).border_1().border_color(t.border).bg(t.raised).p(18).gap(15)
      .child(h_flex().w_full().gap(14).items_center().flex_wrap()
        .child(div().size(48).flex_none().rounded(14).bg(hue).flex().items_center().justify_center().child(svg(`frame/settings/${icon}.svg`).size(24).text_color("#ffffff")))
        .child(v_flex().flex_1().min_w(190).gap(3)
          .child(h_flex().gap(7).items_center().child(div().text_size(17).font_bold().text_color(t.foreground).child(title)).child(div().text_size(12.5).text_color(t.muted).child(by)))
          .child(div().text_size(12.5).line_height("18px").text_color(t.muted).child(about)))
        .child(h_flex().flex_none().gap(7).items_center().text_size(12.5).font_medium().text_color(tone).child(div().size(8).rounded(4).bg(tone)).child(word)))
      .when(buttons.length > 0, (el) => el.child(h_flex().w_full().gap(8).flex_wrap().children(buttons)));
  },

  connectBones(t) {
    return v_flex().w_full().gap(12).children([0, 1].map((i) => div().id(`cn-bone-${i}`).w_full().h(124).rounded(16).bg(t.raised).loop("opacity", { from: 0.45, to: 1, period: 1300 + i * 120 })));
  },

  connectPage(t) {
    if (!this.kv && !this.telegram) return this.connectBones(t);
    const kv = this.kv ?? {}, tg = this.telegram ?? {}, claude = shared("claude.launch")?.team ? "tclaude" : "claude";
    const act = (id, label, fn) => this.button(t, id, label, fn), n = this.person.notifications ?? {};
    const note = this.connectSaid;
    return v_flex().w_full().gap(26)
      .child(v_flex().w_full().gap(12)
        .child(this.connectHead(t, {
          icon: "key", hue: "#e3814f", title: "KV", by: "by Leo Felcianas", about: "A vault for your keys and tokens. Agents use them without ever seeing them, and ask you first when you want them to.",
          tone: !kv.here || kv.none ? t.dim : kv.error ? t.blocked : kv.locked ? t.working : t.done, word: !kv.here ? "Not installed" : kv.none ? "No vault yet" : kv.error ? "Not answering" : kv.locked ? "Locked" : "Unlocked",
          buttons: !kv.here ? [this.link(t, "cn-kv-get", "How to install KV", KV)] : kv.none ? [act("cn-kv-init", "Create a vault", () => this.connectOpen("KV", ["kv", "init"]))] : [
            kv.locked ? this.mainButton(t, "cn-kv-unlock", kv.hello ? `Unlock with ${kv.hello}` : "Unlock", () => this.connectOpen("KV", ["kv", "unlock"])) : act("cn-kv-lock", "Lock", (_e, cx) => this.connectDo(cx, "kv", ["lock"], "The vault is locked.")),
            act("cn-kv-tui", "Requests and keys", () => this.connectOpen("KV", ["kv", "tui"])),
            act("cn-kv-claude", "Connect Claude Code", (_e, cx) => this.connectDo(cx, claude, ["mcp", "add", "--scope", "user", "kv", "--", "kv", "mcp"], "Claude Code can use KV from its next session.")),
          ] }))
        .when(Boolean(kv.here && !kv.locked && kv.handles?.length), (el) => el.child(this.group(t, `${kv.handles.length} ${kv.handles.length === 1 ? "key" : "keys"} agents can use`, kv.handles.map((h) => {
          const [word, hue] = MODES[h.mode] ?? [h.mode, "#8b8c90"];
          return this.row(t, h.name, [h.kind.replace(/_/g, " "), h.about].filter(Boolean).join(" \u00b7 "), div().px(10).py(3).rounded(11).bg(hue + "2b").text_size(12).font_semibold().text_color(t.foreground).child(word));
        }), "Names and rules only. Zendr never sees what's in them."))))
      .child(v_flex().w_full().gap(12)
        .child(this.connectHead(t, {
          icon: "send", hue: "#22a99a", title: "Telegram MCP", by: "by Iddhi Sulakshana", about: "Lets Claude Code read and send your Telegram messages, by the rules you set.",
          tone: !tg.here ? t.dim : tg.who ? t.done : tg.running ? t.working : t.blocked, word: !tg.here ? "Not installed" : tg.who ? `Connected as ${tg.who}` : tg.running ? "Not signed in" : "Not running",
          buttons: !tg.here ? [this.link(t, "cn-tg-get", "How to install it", TG)] : [
            ...(tg.running && !tg.who ? [this.mainButton(t, "cn-tg-login", "Sign in", () => this.connectOpen("Telegram", ["tgmcp", "login"]))] : []),
            ...(!tg.running ? [this.mainButton(t, "cn-tg-start", "Start it", (_e, cx) => this.connectDo(cx, "tgmcp", ["restart"], "The Telegram service is running."))] : []),
            act("cn-tg-claude", "Connect Claude Code", (_e, cx) => this.connectDo(cx, claude, ["mcp", "add", "--scope", "user", "tg", "--", "tgmcp", "mcp"], "Claude Code can use Telegram from its next session.")),
            ...(tg.tray ? [] : [act("cn-tg-tray", "Start its tray app", (_e, cx) => this.connectDo(cx, "tgmcp", ["menubar"], "Its tray app is starting."))]),
          ] }))
        .when(Boolean(tg.here), (el) => el.child(this.group(t, "In Zendr", [
          this.row(t, "Send alerts to my Saved Messages", "When an agent needs you or finishes and Zendr isn't in front, it writes to you on Telegram. Only you see it.",
            this.toggle(t, "cn-tg-alerts", n.telegram === true, (_e, cx) => this.changeNotes((x) => { if (x.telegram === true) delete x.telegram; else x.telegram = true; }, cx))),
          this.row(t, "Claude sessions using it", "Right now, in Zendr or elsewhere.", div().text_size(14).font_semibold().text_color(t.foreground).child(String(tg.sessions ?? 0))),
        ]))))
      .when(Boolean(note || this.connecting), (el) => el.child(h_flex().gap(8).items_center().text_size(13).text_color(this.connecting ? t.muted : note.ok ? t.done : t.blocked)
        .child(this.connecting ? "Working…" : note.text)));
  },
};
