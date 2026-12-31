// Settings → Features, or the hub: the coordinator starts with Zendr and works from the hub. Its
// session lives in a space of its own, named after it, which the Sessions list leaves out.
import { appHome, exec, hc, panes, run, sessionBridgeDir, shared, setShared, spaces, window } from "herdr";
import { claudeArgv } from "./ui.js";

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

// The line that runs it in a shell, the way the New session box is set to start Claude Code.
function line() {
  const env = { CLAUDE_SESSION_BRIDGE_NAME: ROLE, CLAUDE_SESSION_BRIDGE_ROLE: ROLE, CLAUDE_SESSION_BRIDGE_DIR: sessionBridgeDir() };
  const argv = [...claudeArgv(["claude"]), "--append-system-prompt", BRIEF];
  if (windows()) {
    const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
    return `${Object.entries(env).map(([k, v]) => `$env:${k}=${q(v)}`).join("; ")}; & ${argv.map(q).join(" ")}`;
  }
  const q = (v) => `'${String(v).replace(/'/g, "'\\''")}'`;
  return `${Object.entries(env).map(([k, v]) => `${k}=${q(v)}`).join(" ")} ${argv.map(q).join(" ")}`;
}

// Starts it, or again in the space it had when only a shell is left there.
export async function startCoordinator({ focus = false } = {}) {
  const last = shared("coordinator.asked") ?? 0;
  if (Date.now() - last < 6000) return;
  setShared("coordinator.asked", Date.now());
  const space = coordinatorSpace(), pane = paneIn(space);
  if (space && pane?.program?.agent) { if (focus) run("space.select", { id: space.id }); return; }
  if (space && pane?.program?.shell) { hc(["send", pane.terminal, line()]).catch(() => {}); if (focus) run("space.select", { id: space.id }); return; }
  // A folder of its own: Claude Code asks once whether to trust it, where in the home folder it
  // asks every time it starts.
  const folder = `${appHome()}/data/coordinator`;
  if (windows()) await exec("cmd", ["/d", "/c", "mkdir", folder.replace(/\//g, "\\")], { timeout: 5000 }).catch(() => null);
  else await exec("mkdir", ["-p", folder], { timeout: 5000 }).catch(() => null);
  run("space.new", { name: NAME, folder, focus, argv: windows() ? ["powershell", "-NoLogo", "-NoExit", "-Command", line()] : ["/bin/sh", "-lc", `${line()}; exec "$SHELL"`] });
}

// Once for each time Zendr opens (or the switch is turned on): running if it should be. One
// you close stays closed until then.
export class Keeper {
  constructor() { this.from = Date.now(); this.done = false; this.on = null; }
  tick() {
    const on = (shared("zendr.features") ?? null)?.coordinator_always === true;
    if (on && this.on === false) { this.done = false; this.from = Date.now() - 6000; }
    if (shared("zendr.features")) this.on = on;
    const space = coordinatorSpace();
    if (space && shared("coordinator")?.space !== space.id) setShared("coordinator", { space: space.id });
    // The spaces and what runs in them take a moment to come back.
    if (!on || this.done || Date.now() - this.from < 6000 || (space && !paneIn(space) && Date.now() - this.from < 12000)) return;
    this.done = true;
    if (!paneIn(space)?.program?.agent) startCoordinator();
  }
}
