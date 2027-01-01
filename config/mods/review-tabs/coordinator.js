// Settings → Features, or the hub: the coordinator starts with Zendr and works from the hub. Its
// session lives in a space of its own, named after it, which the Sessions list leaves out.
import { appHome, claudeHome, exec, hc, home, panes, readTextFile, run, sessionBridgeDir, shared, setShared, spaces, window } from "herdr";

const NAME = "Coordinator", ROLE = "coordinator";
// Part of its instructions, not a message: it costs nothing until someone writes to it.
const BRIEF = [
  "You are the coordinator of the Claude Code sessions on this computer, connected through the session bridge.",
  "Use bridge_peers to see the other sessions (name, role, folder), bridge_send to give them work, ask questions or ask for status,",
  "and bridge_handoff for larger pieces of work. Each instruction must stand on its own: the others cannot see this conversation.",
  "The person you work for watches every session in the Zendr hub and may message you or any agent directly.",
].join(" ");

const windows = () => window()?.platform === "windows";
export const coordinatorSpace = () => {
  const mine = spaces().filter((s) => !s.machine), id = shared("coordinator")?.space;
  return mine.find((s) => s.id === id) ?? mine.find((s) => s.name === NAME) ?? null;
};
const paneIn = (space) => { const tabs = new Set((space?.tabs ?? []).map((x) => x.id)), all = panes().filter((p) => tabs.has(p.tab) && p.terminal); return all.find((p) => p.program?.agent) ?? all[0] ?? null; };

// How it runs Claude Code: { team, skip }, as the Hub asked the first time. Null: not asked yet.
export const launch = () => shared("coordinator.launch") ?? null;

// The session bridge's folder when the Claude Code it runs on doesn't have it: TeamClaude keeps
// its own plugins, so the one installed for the other comes along, for this session only.
const TEAM = ".claude-teamclaude";
async function bridgeIn(dir) {
  try {
    const all = JSON.parse(await readTextFile(`${dir}/plugins/installed_plugins.json`) ?? "{}").plugins ?? {};
    return Object.entries(all).find(([k]) => k.startsWith("session-bridge@"))?.[1]?.[0]?.installPath ?? null;
  } catch { return null; }
}
export async function bridgePlugin(team) {
  const own = `${home()}/.claude`, teams = `${home()}/${TEAM}`, on = team ? teams : claudeHome();
  if (await bridgeIn(on)) return null;
  for (const dir of [own, teams]) { const at = await bridgeIn(dir); if (at) return at; }
  return null;
}

// The line that runs it in a shell.
export function line({ team, skip } = {}, plugin = null) {
  const env = { CLAUDE_SESSION_BRIDGE_NAME: ROLE, CLAUDE_SESSION_BRIDGE_ROLE: ROLE, CLAUDE_SESSION_BRIDGE_DIR: sessionBridgeDir() };
  const argv = [team ? "tclaude" : "claude", ...(skip ? ["--dangerously-skip-permissions"] : []), ...(plugin ? ["--plugin-dir", plugin] : []), "--append-system-prompt", BRIEF];
  if (windows()) {
    const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
    return `${Object.entries(env).map(([k, v]) => `$env:${k}=${q(v)}`).join("; ")}; & ${argv.map(q).join(" ")}`;
  }
  const q = (v) => `'${String(v).replace(/'/g, "'\\''")}'`;
  return `${Object.entries(env).map(([k, v]) => `${k}=${q(v)}`).join(" ")} ${argv.map(q).join(" ")}`;
}

// One that ran another way makes room for the new one: its tabs close once that one is there.
let leaving = null;
function makeRoom() {
  if (!leaving) return;
  const space = spaces().find((s) => s.id === leaving.space);
  if (space && Date.now() - leaving.at < 15000 && !(space.tabs ?? []).some((x) => !leaving.tabs.includes(x.id))) return;
  for (const x of space?.tabs ?? []) if (leaving.tabs.includes(x.id) && space.tabs.length > leaving.tabs.length) run("tab.close", { id: x.id, confirmed: true });
  leaving = null;
}

// Starts it, or again in the space it had when only a shell is left there. Asked to run another
// way than it does, it starts over that way.
export async function startCoordinator({ focus = false } = {}) {
  const how = launch();
  if (!how) return;
  const key = `${how.team ? "tclaude" : "claude"}${how.skip ? " skip" : ""}`, same = shared("coordinator.how") === key;
  if (Date.now() - (shared("coordinator.asked") ?? 0) < 6000 && same) return;
  setShared("coordinator.asked", Date.now());
  const space = coordinatorSpace(), pane = paneIn(space);
  if (same && space && pane?.program?.agent) { if (focus) run("space.select", { id: space.id }); return; }
  setShared("coordinator.how", key);
  const text = line(how, await bridgePlugin(how.team));
  const argv = windows() ? ["powershell", "-NoLogo", "-NoExit", "-Command", text] : ["/bin/sh", "-lc", `${text}; exec "$SHELL"`];
  if (space && pane?.program?.shell && !pane.program.agent) { hc(["send", pane.terminal, text]).catch(() => {}); if (focus) run("space.select", { id: space.id }); return; }
  // A folder of its own: Claude Code asks once whether to trust it, where in the home folder it
  // asks every time it starts.
  const folder = `${appHome()}/data/coordinator`;
  if (windows()) await exec("cmd", ["/d", "/c", "mkdir", folder.replace(/\//g, "\\")], { timeout: 5000 }).catch(() => null);
  else await exec("mkdir", ["-p", folder], { timeout: 5000 }).catch(() => null);
  if (space && pane) {
    leaving = { space: space.id, tabs: (space.tabs ?? []).map((x) => x.id), at: Date.now() };
    run("tab.new", { space: space.id, folder, focus: false, argv });
  } else run("space.new", { name: NAME, folder, focus, argv });
}

// Once for each time Zendr opens (or the switch is turned on): running if it should be. One
// you close stays closed until then.
export class Keeper {
  constructor() { this.from = Date.now(); this.done = false; this.on = null; }
  tick() {
    makeRoom();
    const on = (shared("zendr.features") ?? null)?.coordinator_always === true;
    if (on && this.on === false) { this.done = false; this.from = Date.now() - 6000; }
    if (shared("zendr.features")) this.on = on;
    const space = coordinatorSpace();
    if (space && shared("coordinator")?.space !== space.id) setShared("coordinator", { space: space.id });
    if (on && !launch()) return; // the Hub asks how first, and starts it
    // The spaces and what runs in them take a moment to come back.
    if (!on || this.done || Date.now() - this.from < 6000 || (space && !paneIn(space) && Date.now() - this.from < 12000)) return;
    this.done = true;
    if (!paneIn(space)?.program?.agent) startCoordinator();
  }
}
