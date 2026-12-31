// Sends the queued messages (mods/queue) when their agent is free: one, then the next once that
// one is dealt with. Never into a question it's asking, which would answer it. Kept over a
// restart, since the agents keep running in herdr-core.
import { agents, hc, notify, panes, shared, setShared } from "herdr";

const QUEUE = "agent.queue";
const SETTLED = 2000;     // free for this long before the next one goes
const UNSEEN = 20000;     // it never showed as working (a quick answer): go on after this
const AGAIN = 10000;      // before trying a failed one again
const GONE = 30000;       // its terminal is gone for this long: drop its messages

export class Queue {
  constructor() {
    this.agents = new Map(); // address -> { free: since, sent: at, worked, gone: since, tried: at }
    this.kept = localStorage.getItem("queue") ?? "{}";
    try { const q = JSON.parse(this.kept); if (q && typeof q === "object" && !Array.isArray(q) && !shared(QUEUE)) setShared(QUEUE, q); } catch {}
  }

  tick(now = Date.now()) {
    if (now - (this.at ?? 0) < 900) return;
    this.at = now;
    const queue = shared(QUEUE) ?? {}, raw = JSON.stringify(queue);
    if (raw !== this.kept) { this.kept = raw; localStorage.setItem("queue", raw); }
    if (shared("zendr.features")?.queue === false) return;
    const running = new Map(agents().map((a) => [a.address, a])), open = new Set(panes().map((p) => p.terminal));
    for (const [id, { items, name }] of Object.entries(queue)) {
      const s = this.agents.get(id) ?? {}, a = running.get(id);
      this.agents.set(id, s);
      if (!a) {
        s.free = null;
        s.gone = open.has(id) ? null : s.gone ?? now;
        // No terminals at all: herdr-core isn't connected yet, so nothing is known to be gone.
        if (!open.size) s.gone = null;
        if (s.gone && now - s.gone > GONE) {
          this.change(id, () => []);
          this.agents.delete(id);
          notify({ title: `${name ?? "An agent"} was closed`, body: `${items.length} queued message${items.length === 1 ? " wasn't" : "s weren't"} sent: "${items[0].text.slice(0, 80)}"`, level: "warning" });
        }
        continue;
      }
      s.gone = null;
      if (a.status === "working") s.worked = true;
      if (a.status !== "idle" && a.status !== "done") { s.free = null; continue; }
      s.free ??= now;
      const next = items.find((it) => !it.at || it.at <= now);
      if (!next || s.busy || now - s.free < SETTLED || (s.tried && now - s.tried < AGAIN)) continue;
      if (s.sent && !s.worked && now - s.sent < UNSEEN) continue;
      this.send(id, next, s);
    }
  }

  async send(id, item, s) {
    s.busy = true;
    const r = await hc(["send", id, item.text]).catch(() => null);
    s.busy = false;
    if (r?.code === 0) {
      Object.assign(s, { sent: Date.now(), worked: false, free: null, tried: null });
      this.change(id, (items) => items.filter((x) => x.id !== item.id));
    } else {
      s.tried = Date.now();
      this.change(id, (items) => items.map((x) => (x.id === item.id ? { ...x, failed: true } : x)));
    }
  }

  change(id, edit) {
    const all = { ...(shared(QUEUE) ?? {}) }, items = edit(all[id]?.items ?? []);
    if (items.length) all[id] = { ...all[id], items }; else delete all[id];
    setShared(QUEUE, all);
  }
}
