// The extensions people publish on Open VSX (open-vsx.org, the open registry VSCodium and
// Cursor use), to find and add from here. Adding one keeps what it declares and nothing else:
// its package.json and the JSON beside it (themes, language lists). None of its code is
// unpacked, so none can run.
//   vscode/extensions/<publisher>.<name>-<version>/extension/package.json
// One whose features are code belongs in VS Code: its `code` command adds it there.
import { readdir, exists, mkdir } from "fs/promises";
import { exec, appHome, home, readTextFile, window, writeTextFile } from "herdr";

const API = "https://open-vsx.org/api", MAX_BYTES = "104857600";
export const PAGE = 24;
const ID = /^[\w-]+\.[\w.-]+$/, VERSION = /^[\w.+-]+$/;
export const windows = () => window()?.platform === "windows";
const native = (p) => (windows() ? p.replace(/\//g, "\\") : p);
export const ownRoot = () => `${appHome()}/vscode/extensions`.replace(/\\/g, "/");
const last = (out) => out.trim().split("\n").pop()?.slice(0, 200);

// Which registry category each choice is; "" is all of them.
export const TOPICS = [["Themes", "Themes"], ["Programming Languages", "Languages"], ["", "Everything"]];
export const SORTS = [["downloadCount", "Most used"], ["timestamp", "Newest"], ["rating", "Best rated"]];

async function json(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status === 404 ? "It isn't on Open VSX any more." : `Open VSX answered ${r.status}`);
  return r.json();
}

export async function search({ q, topic, sort, offset }) {
  const words = { size: PAGE, offset, sortOrder: "desc", sortBy: sort, ...(q ? { query: q } : {}), ...(topic ? { category: topic } : {}) };
  const d = await json(`${API}/-/search?${Object.entries(words).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`);
  const items = (Array.isArray(d.extensions) ? d.extensions : []).filter((e) => ID.test(`${e.namespace}.${e.name}`) && !e.deprecated).map((e) => ({
    id: `${e.namespace}.${e.name}`.toLowerCase(), space: e.namespace, key: e.name, name: String(e.displayName || e.name), publisher: e.namespace, about: String(e.description ?? ""),
    downloads: Number(e.downloadCount) || 0, rating: Number(e.averageRating) || 0, version: String(e.version ?? ""), icon: typeof e.files?.icon === "string" ? e.files.icon : null,
  }));
  return { items, total: Number(d.totalSize) || items.length };
}

export const newest = (space, name) => json(`${API}/${encodeURIComponent(space)}/${encodeURIComponent(name)}`);

export function newer(a, b) { return String(a).localeCompare(String(b), undefined, { numeric: true }) > 0; }

// A picture for the list, kept for next time. Only kinds the window draws.
export async function picture(e) {
  const kind = /\.(png|jpe?g|webp)$/i.exec(e.icon ?? "")?.[1].toLowerCase();
  if (!kind || !e.icon.startsWith(`${API}/`)) return null;
  const file = `data/vscode/pics/${e.id}.${kind}`, to = `${appHome()}/${file}`;
  if (!(await exists(to))) await exec("curl", ["-sSfL", "--proto", "=https", "--remove-on-error", "--max-time", "20", "--max-filesize", "3000000", "--create-dirs", "-o", native(to), e.icon], { timeout: 25000 });
  return (await exists(to)) ? file : null;
}

// The picture of one another editor has, copied to where the window can draw it from.
export async function pictureFrom(id, from) {
  const file = `data/vscode/pics/${id}.${from.split(".").pop().toLowerCase()}`, to = `${appHome()}/${file}`;
  if (await exists(to)) return file;
  await mkdir(`${appHome()}/data/vscode/pics`, { recursive: true }).catch(() => {});
  // cmd reads some signs in a path as its own; a name with one keeps its letter instead.
  if (windows() && !/^[\w .:/()-]+$/.test(from + to.replace(/\\/g, "/"))) return null;
  await exec(windows() ? "cmd" : "cp", windows() ? ["/c", "copy", "/y", native(from), native(to)] : [from, to], { timeout: 10000 });
  return (await exists(to)) ? file : null;
}

async function removeDir(path) {
  if (!(await exists(path))) return;
  const r = windows() ? await exec("cmd", ["/c", "rmdir", "/s", "/q", native(path)], { timeout: 60000 }) : await exec("rm", ["-rf", path], { timeout: 60000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Couldn't delete its folder.");
}

async function sha256(path) {
  const r = windows() ? await exec("certutil", ["-hashfile", native(path), "SHA256"], { timeout: 60000 })
    : window()?.platform === "macos" ? await exec("shasum", ["-a", "256", path], { timeout: 60000 }) : await exec("sha256sum", [path], { timeout: 60000 });
  return /\b[0-9a-f]{64}\b/i.exec(r.stdout.replace(/^.*:$/m, ""))?.[0].toLowerCase() ?? null;
}

// Its folders here, whatever version. A name can hold a dash, so the version is what's after
// the last one that a digit follows.
async function mine(id) {
  const all = await readdir(ownRoot()).catch(() => []);
  return all.filter((d) => /^(.*)-\d[\w.+-]*$/.exec(d)?.[1] === id);
}

// Adds one. → { code: true } when all it has is code, which only VS Code can run.
export async function get(space, name, say) {
  const d = await newest(space, name), id = `${space}.${name}`.toLowerCase(), f = d.files ?? {};
  if (!ID.test(id) || !VERSION.test(String(d.version ?? ""))) throw new Error("Its name or version can't be used for a folder.");
  if (![f.manifest, f.download, f.sha256].every((u) => typeof u === "string" && u.startsWith(`${API}/`))) throw new Error("Open VSX has no checked download of it.");
  const c = (await json(f.manifest)).contributes ?? {};
  if (!c.themes?.length && !c.languages?.length) return { code: true };
  const dir = `${ownRoot()}/${id}-${d.version}`, before = await mine(id);
  say("Downloading…");
  await mkdir(dir, { recursive: true });
  try {
    const pack = `${dir}/pack.vsix`;
    const got = await exec("curl", ["-sSfL", "--proto", "=https", "--max-time", "180", "--max-filesize", MAX_BYTES, "-o", native(pack), f.download], { timeout: 190000 });
    if (got.code !== 0) throw new Error(got.code === 63 ? "It's bigger than 100 MB." : last(got.stderr) || "The download failed.");
    say("Checking…");
    const want = /[0-9a-f]{64}/i.exec(await (await fetch(f.sha256)).text())?.[0].toLowerCase();
    if (!want || (await sha256(pack)) !== want) throw new Error("The download isn't the one Open VSX lists, so it wasn't kept.");
    // Relative names: a tar that isn't Windows' own takes "C:" for a computer. Neither unpacks
    // a name that leads out of the folder.
    const linux = !windows() && window()?.platform !== "macos";
    const un = linux ? await exec("unzip", ["-q", "-o", "pack.vsix", "extension/*.json", "-x", "extension/node_modules/*"], { cwd: dir, timeout: 60000 })
      : await exec(windows() ? "C:\\Windows\\System32\\tar.exe" : "tar", ["-xf", "pack.vsix", "--include", "extension/*.json", "--exclude", "extension/node_modules"], { cwd: native(dir), timeout: 60000 });
    if (un.code !== 0 || !(await exists(`${dir}/extension/package.json`))) throw new Error(last(un.stderr) || "The download couldn't be unpacked.");
    await exec(windows() ? "cmd" : "rm", windows() ? ["/c", "del", "/q", native(pack)] : [pack], { timeout: 10000 });
  } catch (e) {
    if (!before.includes(`${id}-${d.version}`)) await removeDir(dir).catch(() => {});
    throw e;
  }
  for (const old of before) if (old !== `${id}-${d.version}`) await removeDir(`${ownRoot()}/${old}`).catch(() => {});
  return { themes: c.themes?.length ?? 0, languages: c.languages?.length ?? 0 };
}

export async function remove(id) {
  if (!ID.test(id)) return;
  for (const d of await mine(id)) await removeDir(`${ownRoot()}/${d}`);
}

// VS Code's own command line, for what has to live there. null: it isn't on this computer.
export async function codeCommand() {
  const h = home().replace(/\\/g, "/");
  const at = windows() ? [`${h}/AppData/Local/Programs/Microsoft VS Code/bin/code.cmd`, "C:/Program Files/Microsoft VS Code/bin/code.cmd", `${h}/AppData/Local/Programs/Microsoft VS Code Insiders/bin/code-insiders.cmd`]
    : ["/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code", "/usr/local/bin/code", "/usr/bin/code", "/snap/bin/code", "/opt/homebrew/bin/code"];
  // Asked of the system: these are outside the folders a mod may look in itself.
  const r = windows() ? await exec("cmd", ["/d", "/c", "where", "code.cmd"], { timeout: 8000 }).catch(() => null) : await exec("sh", ["-c", 'for p; do [ -x "$p" ] && echo "$p" && exit; done; command -v code', "code", ...at], { timeout: 8000 }).catch(() => null);
  const found = r?.code === 0 ? r.stdout.split(/\r?\n/)[0].trim() : "";
  if (found) return found;
  if (!windows()) return null;
  for (const p of at) { const v = await exec(native(p), ["--version"], { timeout: 15000 }).catch(() => null); if (v?.code === 0) return native(p); }
  return null;
}
export async function inCode(code, args) {
  const r = await exec(code, args, { timeout: 240000 });
  if (r.code !== 0) throw new Error(last(r.stderr) || last(r.stdout) || "VS Code said no.");
  return r.stdout;
}

// What an extension looks like, for its card: its first themes' colours, else the banner its
// author gave it. Read from the registry's own copy of its files, and kept.
//   { themes: [{ label, colors, tokens, type }] } or { banner: "#rrggbb", kinds: [".rs", …] }
const LOOKS = () => `${appHome()}/data/vscode/looks.json`;
let kept = null;
export async function look(e, readTheme) {
  kept ??= readTextFile(LOOKS()).then((s) => JSON.parse(s ?? "{}")).catch(() => ({}));
  const all = await kept, key = `${e.id}@${e.version}`;
  if (all[key]) return all[key];
  const base = `https://open-vsx.org/vscode/unpkg/${encodeURIComponent(e.space)}/${encodeURIComponent(e.key)}/${encodeURIComponent(e.version)}/extension`;
  const text = async (path) => { const r = await fetch(`${base}/${path}`); if (!r.ok) throw new Error(String(r.status)); return r.text(); };
  const pkg = JSON.parse(await text("package.json")), c = pkg.contributes ?? {}, themes = [];
  for (const th of (Array.isArray(c.themes) ? c.themes : []).filter((x) => typeof x?.path === "string").slice(0, 2)) {
    const path = th.path.replace(/^\.?\//, "");
    if (path.split("/").includes("..")) continue;
    try { themes.push(readTheme(await text(path.split("/").map(encodeURIComponent).join("/")), th.uiTheme ?? "vs-dark")); } catch { /* one it can't read */ }
  }
  const banner = /^#[0-9a-f]{6}$/i.test(pkg.galleryBanner?.color ?? "") ? pkg.galleryBanner.color : null;
  const kinds = [...new Set((Array.isArray(c.languages) ? c.languages : []).flatMap((l) => l?.extensions ?? []).filter((x) => typeof x === "string" && x.length < 9))].slice(0, 5);
  all[key] = { themes, banner, kinds, count: c.themes?.length ?? 0 };
  return all[key];
}
export async function keepLooks() {
  const all = await kept;
  if (!all) return;
  const newest = Object.fromEntries(Object.entries(all).slice(-600));
  const old = await readTextFile(LOOKS()).catch(() => null);
  await mkdir(`${appHome()}/data/vscode`, { recursive: true }).catch(() => {});
  await writeTextFile(LOOKS(), JSON.stringify(newest), old);
}
