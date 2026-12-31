// What the project a terminal is in can run: package.json scripts (with the package manager its
// lockfile names), VS Code's .vscode/tasks.json, Cargo, make and just. Looks in the terminal's
// folder and up to the repository's top.
import { readTextFile } from "herdr";

const up = (dir) => { const d = dir.replace(/[\\/]+$/, ""), i = Math.max(d.lastIndexOf("/"), d.lastIndexOf("\\")); return i <= 0 || /^[A-Za-z]:$/.test(d) ? null : d.slice(0, i) || "/"; };
const read = (file) => readTextFile(file).catch(() => null);
const has = async (file) => (await read(file)) !== null;

// tasks.json may have comments and trailing commas.
export function plain(text) {
  let out = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { out += c; if (c === "\\") out += text[++i] ?? ""; else if (c === '"') quoted = false; continue; }
    if (c === '"') { quoted = true; out += c; } else if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; out += "\n"; } else if (c === "/" && text[i + 1] === "*") { i = text.indexOf("*/", i + 2) + 1; if (!i) break; } else out += c;
  }
  // Outside of strings only: a string is matched whole and kept.
  return out.replace(/"(?:\\.|[^"\\])*"|,(?=\s*[\]}])/g, (m) => (m === "," ? "" : m));
}

const quote = (s) => (/[\s"'&|;<>()]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);

export function vscodeTasks(text, folder) {
  const file = JSON.parse(plain(text));
  return (file.tasks ?? []).flatMap((task) => {
    const label = task.label ?? task.taskName;
    let command = task.type === "npm" && task.script ? `npm run ${task.script}` : typeof task.command === "string" ? task.command : task.command?.value;
    if (!command) return [];
    const args = (task.args ?? []).map((a) => (typeof a === "string" ? quote(a) : quote(String(a?.value ?? ""))));
    // What VS Code fills in. Others (the file you're in, an input) are asked for.
    command = [command, ...args].join(" ").replaceAll("${workspaceFolder}", folder).replaceAll("${workspaceRoot}", folder).replace(/\$\{(?:input:)?([\w-]+)\}/g, "{{$1}}");
    const usual = task.group === "build" || task.group === "test" || task.group?.isDefault;
    return [{ name: label ?? command, command, description: "VS Code task", first: Boolean(usual) }];
  });
}

export function makeTargets(text) {
  const seen = new Set();
  for (const m of text.matchAll(/^([A-Za-z0-9][\w./-]*)\s*:(?![=:])/gm)) seen.add(m[1]);
  return [...seen].slice(0, 60);
}

export async function readTasks(cwd) {
  const list = [], folders = [];
  let root = null;
  for (let dir = cwd, n = 0; dir && n < 8; dir = up(dir), n++) {
    folders.push(dir);
    if (await has(`${dir}/.git/HEAD`) || await has(`${dir}/.git`)) { root = dir; break; }
  }
  // Not in a repository: only the folder itself, not whatever is above it.
  for (const dir of root ? folders : folders.slice(0, 1)) {
    const [pkg, code, cargo, make, just] = await Promise.all(["package.json", ".vscode/tasks.json", "Cargo.toml", "Makefile", "justfile"].map((f) => read(`${dir}/${f}`)));
    // The shell is in `cwd`: a task of a folder above goes there first.
    const from = dir === cwd ? "" : dir;
    const add = (items) => { for (const it of items) if (!list.some((x) => x.command === it.command && x.from === from)) list.push({ ...it, from }); };
    if (code) try { add(vscodeTasks(code, dir)); } catch {}
    if (pkg) try {
      const scripts = Object.entries(JSON.parse(pkg).scripts ?? {});
      const locks = await Promise.all([dir, root ?? dir].flatMap((d) => [["bun.lock", "bun"], ["bun.lockb", "bun"], ["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"]].map(async ([f, m]) => (await has(`${d}/${f}`) ? m : null))));
      const manager = locks.find(Boolean) ?? "npm";
      add(scripts.map(([name, script]) => ({ name, command: `${manager} run ${name}`, description: `package.json: ${String(script).slice(0, 90)}` })));
    } catch {}
    if (cargo) add([["Run", "cargo run"], ["Build", "cargo build"], ["Test", "cargo test"], ["Check", "cargo check"], ["Lint", "cargo clippy"]].map(([name, command]) => ({ name, command, description: "Cargo" })));
    if (make) add(makeTargets(make).map((x) => ({ name: x, command: `make ${x}`, description: "Makefile" })));
    if (just) add(makeTargets(just).map((x) => ({ name: x, command: `just ${x}`, description: "justfile" })));
  }
  return { root, list: list.map((x) => ({ ...x, command: x.from ? `cd ${quote(x.from)}; ${x.command}` : x.command })).sort((a, b) => Number(Boolean(b.first)) - Number(Boolean(a.first))) };
}
