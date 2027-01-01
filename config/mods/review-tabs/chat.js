// What the sessions say to each other over Claude Code's session bridge, kept as one chat for
// the Hub and the phone (shared "bridge.chat"), with who is on the bridge ("bridge.peers").
// The bridge writes a record of each message with the start of its text (events/<id>.json, gone
// after ten minutes); the rest of a long one is in its sender's own transcript.
import { exec, readTextFile, shared, setShared, sessionBridgeDir, watchFolder, window } from "herdr";
import { bridgeRoot, bridgeSend, listDir } from "./ui.js";

const STALE = 30000, MOST = 120, LONGEST = 6000, TRIES = 4;
export const flat = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

// A record as a message of the chat. `cut`: only the start of its text is here.
export function entry(e) {
  const text = String(e?.text ?? e?.preview ?? "");
  if (!e?.id || !text) return null;
  return { id: e.id, at: Number(e.at) || Date.now(), kind: e.kind ?? "message", from: e.from?.name ?? "?", session: e.from?.id ?? null, to: Array.isArray(e.to) ? e.to : [], text, ...(e.text === undefined && text.endsWith("…") ? { cut: true } : {}) };
}

// The whole text of `m` from lines of its sender's transcript: the call that sent it.
export function whole(m, lines) {
  const start = flat(m.text.replace(/…$/, ""));
  for (const line of [...lines].reverse()) {
    let said; try { said = JSON.parse(line)?.message?.content; } catch { continue; }
    for (const c of Array.isArray(said) ? said : []) {
      if (c?.type !== "tool_use") continue;
      const i = c.input ?? {};
      if (/bridge_send$/.test(c.name) && flat(i.body).startsWith(start)) return String(i.body).trim().slice(0, LONGEST);
      if (/bridge_handoff$/.test(c.name) && m.kind === "handoff" && i.title && (start.includes(flat(i.title).slice(0, 30)) || flat(i.summary).startsWith(start))) return [i.title, i.summary, i.next_steps && `Next:\n${i.next_steps}`].filter(Boolean).join("\n\n").slice(0, LONGEST);
    }
  }
  return null;
}

// The lines of a session's transcript that send over the bridge, whichever account it runs on.
async function sendsOf(session) {
  if (!/^[\w-]{8,64}$/.test(session)) return [];
  const r = window()?.platform === "windows"
    ? await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
        `[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-ChildItem "$HOME\\.claude*\\projects\\*\\${session}.jsonl" -ErrorAction SilentlyContinue | % { $f=[IO.File]::Open($_.FullName,'Open','Read','ReadWrite'); $r=New-Object IO.StreamReader($f); while(($l=$r.ReadLine()) -ne $null){ if($l.Contains('bridge_send"') -or $l.Contains('bridge_handoff"')){ $l } }; $r.Close() } | Select-Object -Last 40`], { timeout: 20000 }).catch(() => null)
    : await exec("sh", ["-c", `grep -hE 'bridge_(send|handoff)"' "$HOME"/.claude*/projects/*/${session}.jsonl | tail -n 40`], { timeout: 20000 }).catch(() => null);
  return r?.stdout ? r.stdout.split(/\r?\n/).filter((l) => l.startsWith("{")) : [];
}

export class Chat {
  constructor() { this.tries = new Map(); this.seen = new Set((shared("bridge.chat") ?? []).map((m) => m.id)); }

  start(cx) {
    this.after = (ms, fn) => cx.timer.after(ms, fn);
    cx.spawn(async (cx) => {
      for (;;) {
        await this.list().catch(() => {});
        // The folder comes with the first message, and can go: look again now and then.
        try { for (;;) { const paths = await watchFolder(`${bridgeRoot()}/events`); await this.take(paths); } }
        catch { await new Promise((r) => cx.timer.after(15000, r)); }
      }
    });
    this.peers().catch(() => {});
    cx.timer.every(5000, () => { if (window()?.active !== false || Date.now() - (this.looked ?? 0) > 20000) this.peers().catch(() => {}); });
  }

  // Everything that's there: at the start, and when a watch can't say what changed.
  async list() { await this.take((await listDir(`${bridgeRoot()}/events`)).map((n) => `${bridgeRoot()}/events/${n}`)); }

  async take(paths) {
    if (paths.some((p) => /[\\/]events[\\/]?$/.test(p))) return this.list();
    const got = [];
    for (const p of new Set(paths)) {
      const id = /([^\\/]+)\.json$/.exec(p)?.[1];
      if (!id || id.startsWith(".") || this.seen.has(id)) continue;
      const raw = await readTextFile(p).catch(() => null);
      try { const m = entry(JSON.parse(raw ?? "null")); if (m) { this.seen.add(id); got.push(m); } } catch {}
    }
    this.add(got);
    for (const m of got) if (m.cut) this.complete(m).catch(() => {});
  }

  add(got) {
    const all = shared("bridge.chat") ?? [], known = new Set(all.map((m) => m.id)), more = got.filter((m) => !known.has(m.id));
    if (more.length) setShared("bridge.chat", [...all, ...more].sort((a, b) => a.at - b.at).slice(-MOST));
  }

  // A long one's whole text. The transcript can be a moment behind.
  async complete(m, n = 1) {
    const text = m.session ? whole(m, await sendsOf(m.session)) : null;
    if (text) setShared("bridge.chat", (shared("bridge.chat") ?? []).map((x) => { if (x.id !== m.id) return x; const { cut, ...rest } = x; return { ...rest, text }; }));
    else if (n < TRIES) this.after?.(2500 * n, () => { this.complete(m, n + 1).catch(() => {}); });
  }

  async peers() {
    if (this.looking) return;
    this.looking = true; this.looked = Date.now();
    try {
      const dir = `${bridgeRoot()}/sessions`, names = (await listDir(dir)).filter((n) => n.endsWith(".json")), all = [];
      for (const n of names) { try { const p = JSON.parse(await readTextFile(`${dir}/${n}`) ?? "null"); if (p?.name && Date.now() - (p.updatedAt ?? 0) < STALE) all.push({ id: p.id, name: p.name, role: p.role ?? null, cwd: p.cwd ?? null, terminal: p.zendr?.terminal ?? null }); } catch {} }
      all.sort((a, b) => a.name.localeCompare(b.name));
      if (JSON.stringify(all) !== JSON.stringify(shared("bridge.peers") ?? null)) setShared("bridge.peers", all);
      const there = names.length > 0 || (await listDir(sessionBridgeDir())).length > 0;
      if (shared("bridge.there") !== there) setShared("bridge.there", there);
    } finally { this.looking = false; }
  }

  // The phone writes to them (shared "phone.say": { to: [names], text }).
  async say() {
    const say = shared("phone.say");
    setShared("phone.say", null);
    if (say?.text && Array.isArray(say.to) && say.to.length) await bridgeSend(say.to, say.text);
  }
}
