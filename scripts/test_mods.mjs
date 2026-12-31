// Tests of the mods' own logic, off the app: node --test scripts/test_mods.mjs
// "herdr" (the app's module) is a stand-in here: globalThis.herdr holds what each test needs.
import { register } from "node:module";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const NAMES = ["agents", "hc", "notify", "panes", "shared", "setShared", "readTextFile"];
const stub = `data:text/javascript,${encodeURIComponent(NAMES.map((n) => `export const ${n} = (...a) => globalThis.herdr.${n}(...a);`).join("\n"))}`;
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, next) { return s === "herdr" ? { url: ${JSON.stringify(stub)}, shortCircuit: true } : next(s, c); }
export async function load(u, c, next) { return u.includes("/config/mods/") ? next(u, { ...c, format: "module" }) : next(u, c); }`)}`);
const { Queue } = await import("../config/mods/review-tabs/queue.js");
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
