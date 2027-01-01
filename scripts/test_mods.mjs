// Tests of the mods' own logic, off the app: node --test scripts/test_mods.mjs
// "herdr" (the app's module) is a stand-in here: globalThis.herdr holds what each test needs.
import { register } from "node:module";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const NAMES = ["agents", "hc", "notify", "panes", "shared", "setShared", "readTextFile", "writeTextFile", "watchFolder", "appHome", "claudeHome", "exec", "home", "run", "sessionBridgeDir", "spaces", "window"];
const stub = `data:text/javascript,${encodeURIComponent(NAMES.map((n) => `export const ${n} = (...a) => globalThis.herdr.${n}(...a);`).join("\n"))}`;
const drawing = "data:text/javascript,export const div = null, svg = null, image = null, v_flex = null, h_flex = null, Input = null;";
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, next) { return s === "herdr" ? { url: ${JSON.stringify(stub)}, shortCircuit: true } : s.startsWith("gpui") ? { url: ${JSON.stringify(drawing)}, shortCircuit: true } : next(s, c); }
export async function load(u, c, next) { return u.includes("/config/mods/") ? next(u, { ...c, format: "module" }) : next(u, c); }`)}`);
const { Queue } = await import("../config/mods/review-tabs/queue.js");
const { bridgePlugin, line } = await import("../config/mods/review-tabs/coordinator.js");
const { Chat, entry, whole } = await import("../config/mods/review-tabs/chat.js");
const ui = await import("../config/mods/hub/ui.js");
const { readTasks, vscodeTasks, makeTargets, plain } = await import("../config/mods/commands/tasks.js");

let state, sent, told, status, open, answer;
const settle = () => new Promise((r) => setImmediate(r));
beforeEach(() => {
  state = {}; sent = []; told = []; status = "working"; open = ["t1"]; answer = 0;
  const kept = {};
  globalThis.localStorage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
  globalThis.herdr = {
    agents: () => (status ? [{ address: "t1", status }] : []), panes: () => open.map((terminal) => ({ terminal })),
    shared: (k) => state[k], setShared: (k, v) => { state[k] = v; }, notify: (n) => told.push(n),
    hc: async (args) => { if (answer === 0) sent.push(args[2]); return { code: answer }; },
  };
});
// Ticks once a second from `from`, `n` times.
async function run(q, from, n) { for (let i = 0; i < n; i++) { q.tick(from + i * 1000); await settle(); } return from + n * 1000; }
const queued = (...items) => { state["agent.queue"] = { t1: { name: "One", items: items.map((x, i) => ({ id: String(i), ...x })) } }; };

test("one message goes when the agent is free, the next once that one is done", async () => {
  queued({ text: "a" }, { text: "b" });
  const q = new Queue();
  let now = await run(q, Date.now(), 5);
  assert.deepEqual(sent, []);
  status = "done"; now = await run(q, now, 5);
  assert.deepEqual(sent, ["a"]);
  status = "working"; now = await run(q, now, 3);
  status = "idle"; await run(q, now, 5);
  assert.deepEqual(sent, ["a", "b"]);
  assert.deepEqual(state["agent.queue"], {});
});

test("nothing goes into a question", async () => {
  queued({ text: "a" }); status = "blocked";
  await run(new Queue(), Date.now(), 60);
  assert.deepEqual(sent, []);
});

test("a timed one waits for its time and lets the others pass", async () => {
  const start = Date.now(); status = "idle";
  queued({ text: "later", at: start + 60000 }, { text: "now" });
  const q = new Queue();
  await run(q, start, 40);
  assert.deepEqual(sent, ["now"]);
  await run(q, start + 60000, 5);
  assert.deepEqual(sent, ["now", "later"]);
});

test("one that didn't go through stays, and is tried again", async () => {
  queued({ text: "a" }); status = "idle"; answer = 1;
  const q = new Queue(), now = await run(q, Date.now(), 5);
  assert.equal(state["agent.queue"].t1.items[0].failed, true);
  answer = 0; await run(q, now + 10000, 5);
  assert.deepEqual(sent, ["a"]);
});

test("a closed agent's messages are dropped, and you're told", async () => {
  queued({ text: "a" }); status = null; open = ["t2"];
  await run(new Queue(), Date.now(), 40);
  assert.deepEqual(state["agent.queue"], {});
  assert.equal(told.length, 1);
  // Not connected to herdr-core yet: nothing is known to be gone.
  queued({ text: "a" }); open = [];
  await run(new Queue(), Date.now(), 40);
  assert.equal(state["agent.queue"].t1.items.length, 1);
});

test("the queue is kept over a restart", async () => {
  queued({ text: "a" });
  await run(new Queue(), Date.now(), 1);
  state = {};
  new Queue();
  assert.equal(state["agent.queue"].t1.items[0].text, "a");
});

const files = (map) => { globalThis.herdr.readTextFile = async (f) => map[f] ?? null; };

test("tasks come from the folder and those above it, up to the repository's top", async () => {
  files({
    "/w/repo/.git/HEAD": "ref", "/w/repo/pnpm-lock.yaml": "", "/w/package.json": '{"scripts":{"no":"x"}}',
    "/w/repo/package.json": '{"scripts":{"build":"tsc"}}', "/w/repo/app/package.json": '{"scripts":{"dev":"vite"}}', "/w/repo/app/Makefile": "all: x\nX := 1\n\tgo: no\nclean:\n",
  });
  const { root, list } = await readTasks("/w/repo/app");
  assert.equal(root, "/w/repo");
  assert.deepEqual(list.map((x) => x.command), ["pnpm run dev", "make all", "make clean", "cd /w/repo; pnpm run build"]);
});

test("outside a repository only the folder itself counts", async () => {
  files({ "/w/package.json": '{"scripts":{"no":"x"}}', "/w/a/package.json": '{"scripts":{"yes":"x"}}' });
  assert.deepEqual((await readTasks("/w/a")).list.map((x) => x.command), ["npm run yes"]);
  assert.deepEqual((await readTasks(null)).list, []);
});

test("VS Code's tasks, comments and all", () => {
  const list = vscodeTasks(`{ // the tasks
    "tasks": [ { "label": "Build", "type": "shell", "command": "make", "args": ["-C", "\${workspaceFolder}/my app"], "group": { "kind": "build", "isDefault": true }, },
      { "type": "npm", "script": "lint" }, /* , ] */ { "label": "Open", "command": "code", "args": ["\${file}", "http://x/,]"] } ], }`, "/w");
  assert.deepEqual(list.map((x) => x.command), ['make -C "/w/my app"', "npm run lint", "code {{file}} http://x/,]"]);
  assert.equal(list[0].first, true);
  assert.equal(JSON.parse(plain('{"a":"x, ]",}')).a, "x, ]");
  assert.deepEqual(makeTargets("a b: c\n.PHONY: all\nall: a\n"), ["all"]);
});

// ui.js: what an agent asks, read off its screen. It draws with gpui-kit, a stand-in here.
const TRUST = (at) => ["─".repeat(80), " Trust this folder?", "", " C:\\work\\coordinator", "", " Files here can run code without asking. Learn more", "",
  ` ${at === 0 ? "❯" : " "} No, exit`, ` ${at === 1 ? "❯" : " "} Yes, I trust this folder`, "", " enter to confirm · esc to cancel", ""].join("\n");
const NUMBERED = ["● Running the tests", "", "─".repeat(80), " Bash command", "", "   npm test -- cart", "   Run the cart tests", "", " Do you want to proceed?",
  " ❯ 1. Yes", "   2. Yes, and don't ask again for npm test", "   3. No", "", " Esc to cancel · Tab to amend"].join("\n");

test("a question without numbers: its choices, and which one is marked", () => {
  const ask = ui.askOf(TRUST(1));
  assert.equal(ask.title, "Trust this folder?");
  assert.deepEqual(ask.lines, ["C:\\work\\coordinator", "Files here can run code without asking. Learn more"]);
  assert.deepEqual(ask.options.map((o) => o.text), ["No, exit", "Yes, I trust this folder"]);
  assert.equal(ask.selected, 1);
});

test("a numbered question answers by its digits", () => {
  const ask = ui.askOf(NUMBERED);
  assert.equal(ask.title, "Bash command");
  assert.deepEqual(ask.options.map((o) => o.id), ["1", "2", "3"]);
  assert.equal(ask.lines.at(-1), "Do you want to proceed?");
});

test("the box you type in isn't a question", () => {
  const line = "─".repeat(80);
  assert.equal(ui.askOf(["● Done.", "", line, "❯ Try \"fix lint errors\"", line, "  ⏵⏵ auto mode on (shift+tab to cycle)"].join("\n")), null);
});

test("a choice is entered only once the mark is on it", async () => {
  let at = 0; const pressed = [];
  herdr.hc = async ([verb, , ...keys]) => {
    if (verb === "read") return { code: 0, stdout: TRUST(at) };
    for (const k of keys) { pressed.push(k); if (k === "down") at = 1; if (k === "up") at = 0; }
    return { code: 0 };
  };
  assert.equal(await ui.giveAnswer("t1", "menu:Yes, I trust this folder"), true);
  assert.deepEqual(pressed, ["down", "enter"]);
  pressed.length = 0;
  assert.equal(await ui.giveAnswer("t1", "menu:Something else"), false);
  assert.deepEqual(pressed, []);
  await ui.giveAnswer("t1", "2");
  assert.deepEqual(pressed, ["2"]);
});

test("the coordinator runs the way it was set up, and brings the bridge where it's missing", async () => {
  const files = { "/h/.claude/plugins/installed_plugins.json": JSON.stringify({ plugins: { "session-bridge@claude-mods": [{ installPath: "/p/bridge" }] } }) };
  Object.assign(herdr, { home: () => "/h", claudeHome: () => "/h/.claude", sessionBridgeDir: () => "/b", window: () => ({ platform: "linux" }),
    readTextFile: async (p) => { if (!files[p]) throw new Error("none"); return files[p]; } });
  assert.equal(await bridgePlugin(false), null, "Claude has it already");
  assert.equal(await bridgePlugin(true), "/p/bridge", "TeamClaude doesn't");
  files["/h/.claude-teamclaude/plugins/installed_plugins.json"] = files["/h/.claude/plugins/installed_plugins.json"];
  assert.equal(await bridgePlugin(true), null);
  const text = line({ team: true, skip: true }, "/p/bridge");
  assert.match(text, / 'tclaude' '--dangerously-skip-permissions' '--plugin-dir' '\/p\/bridge' /);
  assert.match(line({ team: false, skip: false }), / 'claude' '--append-system-prompt' /);
});

test("the bridge's records become one chat, each message once and in order", async () => {
  const record = (id, at, text, more = {}) => JSON.stringify({ id, at, kind: "message", from: { id: "s", name: "builder" }, to: ["tester"], preview: text, ...more });
  const there = { "/b/events/2-b.json": record("2-b", 2, "Second"), "/b/events/1-a.json": record("1-a", 1, "First"), "/b/events/3-c.json": "{ half" };
  files(there);
  Object.assign(herdr, { sessionBridgeDir: () => "/b", window: () => ({ platform: "linux" }) });
  const c = new Chat();
  await c.take(Object.keys(there));
  assert.deepEqual(state["bridge.chat"].map((m) => [m.from, m.to[0], m.text]), [["builder", "tester", "First"], ["builder", "tester", "Second"]]);
  await c.take(Object.keys(there));
  assert.equal(state["bridge.chat"].length, 2);
  // One half written is read once it's whole.
  there["/b/events/3-c.json"] = record("3-c", 3, "Third");
  await c.take(["/b/events/3-c.json"]);
  assert.equal(state["bridge.chat"].at(-1).text, "Third");
});

test("a long message's whole text comes from the call that sent it", () => {
  const m = entry({ id: "1", at: 1, from: { id: "s", name: "builder" }, to: ["tester"], preview: "Cart totals are done. All…" });
  assert.equal(m.cut, true);
  const call = (name, input) => JSON.stringify({ message: { content: [{ type: "tool_use", name, input }] } });
  assert.equal(whole(m, ["not json", call("mcp__session-bridge__bridge_send", { to: "x", body: "Something else" }), call("mcp__session-bridge__bridge_send", { to: "tester", body: "Cart totals are done.\nAll 32 tests pass." })]), "Cart totals are done.\nAll 32 tests pass.");
  assert.equal(whole(m, []), null);
  assert.equal(entry({ id: "2", from: {}, preview: "" }), null);
});
