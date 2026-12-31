// App-owned settings mod. Writes changes immediately; no Save step.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, InputState, Input, Popup } from "gpui-base";
import { hc, exec, run, theme, themes, fonts, updates, telemetry, settings, layout, layoutOptions, unavailableLayoutOptions, layouts, shared, setShared, appHome, readTextFile, writeTextFile, playSound, pickFiles, props, closeOverlay, notify, window } from "herdr";

import { addonMethods } from "./addons.js";
import { phoneMethods } from "./phone.js";
import { aboutMethods } from "./about.js";
import { startupMethods } from "./startup.js";
import { connectMethods } from "./connect.js";
import { fromTheme, modThumb, themeThumb } from "./thumbs.js";
import { galleryMethods } from "./gallery.js";

const I = (name) => (name === "terminal" ? "mods/workspace-chrome/terminal.svg" : `frame/settings/${name}.svg`);

const SECTIONS = [
  { id: "look", title: "Look", icon: "palette" },
  { id: "start", title: "Start and close", icon: "power" },
  { id: "terminal", title: "Terminal", icon: "terminal" },
  { id: "features", title: "Features", icon: "sliders" },
  { id: "claude", title: "Claude mods", icon: "puzzle" },
  { id: "claude-tools", title: "Claude tools", icon: "sparkles" },
  { id: "addons", title: "Add-ons", icon: "blocks" },
  ...(window()?.platform === "macos" ? [{ id: "keyboard", title: "Keyboard", icon: "keyboard" }] : []),
  { id: "machines", title: "Machines", icon: "server" },
  { id: "phone", title: "Phone", icon: "phone" },
  { id: "alerts", title: "Notifications", icon: "bell" },
  { id: "connect", title: "KV and Telegram", icon: "key" },
  { id: "updates", title: "Updates", icon: "refresh" },
  { id: "privacy", title: "Privacy", icon: "shield" },
  { id: "about", title: "About", icon: "info" },
];

const LOOKS = { "main-review": "Zendr", main: "Simple", terminals: "Terminals" };
const APPEARANCES = [
  [null, "System"],
  ["light", "Light"],
  ["dark", "Dark"],
];

// Settings → Notifications: what each kind of notification does (settings.json
// `notifications.<kind>.popup|sound|inbox`, all on unless turned off).
const NOTE_KINDS = [
  ["blocked", "An agent needs you", "It's waiting for your answer or approval.", true],
  ["done", "An agent finished", "Only when you aren't looking at it.", true],
  ["bridge", "Session messages", "From Claude Code sessions on the session bridge.", false],
  ["update", "A new version of Zendr", "Once for each version.", false],
  ["other", "Other notices", "Errors and messages from mods.", false],
];
// The alert sounds (src/sound.rs). None: Zendr's own for that alert.
const SOUNDS = [[null, "Zendr"], ["chime", "Chime"], ["ping", "Ping"], ["marimba", "Marimba"], ["glass", "Glass"], ["soft", "Soft"], ["pop", "Pop"], ["knock", "Knock"], ["alert", "Alert"]];
const SYSTEM_NAME = { windows: "Windows", macos: "macOS" }[window()?.platform] ?? "Desktop";
// Settings → Features: what Zendr shows (settings.json `features.<id>`). Each is on
// unless turned off, except those marked `off`. [id, title, about, off?]
const FEATURE_GROUPS = [
  ["Panels and toolbar", [
    ["hub", "Hub", "The Hub button in the toolbar and its drawer: the coordinator, every agent, and the messages between sessions."],
    ["coordinator_always", "Coordinator always on", "Starts the coordinator with Zendr. It works from the Hub, where you message it.", true],
    ["bell", "Notifications button", "The Notifications button in the toolbar, with its unread count and the drawer."],
    ["graph", "Source control graph", "The Graph button in the toolbar and its drawer: commits, branch lines, and each commit's files."],
    ["code_view", "Explorer and code view", "The Explorer and Code buttons, and the code view beside the terminal."],
    ["split_buttons", "New terminal buttons", "The toolbar buttons that open a terminal to the right or below. The keys work either way."],
    ["overview", "Overview (Ctrl+Shift+H)", "Every session on one page: what each is doing, its branch, answers to its questions, and a message to several at once."],
    ["arrange", "Arrange blocks", "Turns the panels into cards you drag to new places. In the ··· menu."],
    ["status_bar", "Status bar", "A line along the bottom with the machine, the branch and the agents.", true],
  ]],
  ["Sidebar and sessions", [
    ["space_details", "Space details", "Under each space: the ports its programs listen on, its pull request and its session-bridge status."],
    ["agent_summaries", "What each agent is doing", "Each agent's current task and a one-line summary in the Sessions list."],
    ["agents_tab", "Agents view", "Agents beside Sessions at the top of the sidebar: the ones that need you first."],
    ["compact_sessions", "Compact sessions", "One line for each session in the sidebar, for when you have many.", true],
    ["agents_list", "Separate Agents list", "List agents again in their own section under the spaces, by priority or by space, instead of inside each space.", true],
    ["session_colors", "Session colours", "A colour on each session's row, tab and hub card."],
    ["session_counts", "Session counts", "How many sessions each space has, and in all, beside the names. A folded space keeps its count."],
  ]],
  ["Code view and panes", [
    ["code_edit", "Editing", "Edit mode in the code view: change files and save them. Off: the code view only shows files and their changes."],
    ["file_icons", "File-type icons", "A coloured icon for each file's type in the explorer, the tabs, Changes and the graph."],
    ["lang_detect", "Language detection", "Tell a file's language from a shebang, a modeline or its content when its name doesn't say."],
    ["code_zoom", "Ctrl + mouse wheel zoom", "Make the code bigger or smaller with Ctrl and the mouse wheel, to see fewer or more lines."],
    ["vscode_ext", "VS Code extensions", "Use the colour themes, code colours and languages of the VS Code extensions you have installed."],
    ["hints", "Shortcut hints", "The line of keyboard shortcuts under the code view."],
    ["pane_buttons", "Always show pane buttons", "Show a pane's header buttons all the time, not only when the pointer is over it.", true],
  ]],
  ["Terminal tools", [
    ["command_suggestions", "Command suggestions (→ or Tab)", "While you type at a shell prompt, the command you run most often that starts that way shows in grey after the cursor. Press → or Tab to use it. Learned from the commands you run, starting from your shell's history; Clear command suggestions in the command palette forgets them."],
    ["command_search", "Command search (Ctrl+Shift+R)", "Search your shell history and saved workflows, then paste one into the terminal or run it."],
    ["grab", "Grab from the screen (Ctrl+Shift+G)", "Pick a link, file path, commit or address on the terminal's screen without the mouse, to copy or open it."],
    ["tasks", "Tasks (Ctrl+Shift+Alt+T)", "What the project can run, in Command search: package.json scripts, VS Code tasks, Cargo and make."],
    ["queue", "Message queue (Ctrl+Shift+M)", "Write an agent's next steps while it works. They go in one after another when it's free, or at a time you pick."],
    ["workflows", "Workflows", "Saved commands with {{placeholders}}, in Command search."],
    ["ai_command", "Ask AI for a command (Ctrl+Shift+Space)", "Describe what you want; Claude Code writes the command. Uses your Claude account."],
    ["launch_configs", "Setups (Ctrl+Shift+J)", "Save your spaces and tabs as a setup, and open it again later."],
  ]],
];

// Settings → Claude mods: Claude Code plugins from the claude-mods marketplace,
// installed for this user (`claude plugin ...`). [name, title, about]
const CLAUDE_MARKET = "claude-mods";
// The Windows and Zendr support, until it's merged upstream: pinned to a reviewed commit,
// so a push to the branch can't change what runs in everyone's Claude Code. Moving the
// pin is a Zendr release.
const CLAUDE_MARKET_URL = "https://github.com/ruchira-edirisinghe/claude-mods.git";
const CLAUDE_MARKET_REF = "48c8af7a2593bbeb97c5b0d1f26a80ab88a4f423";
const CLAUDE_MARKET_SOURCE = `${CLAUDE_MARKET_URL}#${CLAUDE_MARKET_REF}`;
const sameRepo = (a, b) => String(a ?? "").toLowerCase().replace(/\.git$/, "").replace(/\/+$/, "") === b.toLowerCase().replace(/\.git$/, "");
const DONE_WORDS = { "Turning off…": "Turned off", "Turning on…": "Turned on", "Installing…": "Installed", "Saving options…": "Saved" };
const CLAUDE_MODS = [
  ["next-steps", "Next steps", "After each reply, suggested next steps as buttons above the prompt. Press 1 to 4 in an empty prompt box, or click one."],
  ["session-bridge", "Session bridge", "Running sessions message each other and hand off context, so one can plan or review while another builds. The hub uses it."],
  ["model-router", "Model router", "Sorts each turn into mechanical, ordinary or hard, and gives it a matching reasoning effort (and model, if you allow it)."],
];
// `claude` with `input` on its stdin (exec has none): through the shell, with
// the input passed as an argument, never as code.
function claudeWithInput(args, input) {
  if (window()?.platform === "windows") {
    const quoted = (v) => `'${String(v).replace(/'/g, "''")}'`;
    return exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      `& { param($in) $in | claude ${args.map(quoted).join(" ")} } ${quoted(input)}`], { timeout: 60000 });
  }
  return exec("sh", ["-c", 'input="$1"; shift; printf "%s" "$input" | claude "$@"', "sh", input, ...args], { timeout: 60000 });
}

// Do not disturb ends at quiet_until (ms); "always" is far enough away.
const FOREVER = 9e12;
const clock = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };

// What the app uses when settings.json names no font (settings.rs).
const DEFAULT_FONT = "JetBrains Mono";
const DEFAULT_UI_FONT = "Google Sans";

export default class Settings extends View {
  init(_props, cx) {
    const asked = props()?.section;
    this.section = SECTIONS.some((s) => s.id === asked) ? asked : "look";
    this.went = shared("settings.goto")?.at;
    this.picking = null; // "font" | "ui_font" | "wsl" while its list is open
    this.filter = "";
    this.fontInput = InputState.new({ placeholder: "Type to search fonts" });
    this.fontInput.on("change", (_e, cx) => { this.filter = this.fontInput.value(); cx.notify(); });
    this.renameInput = InputState.new();
    this.renameInput.on("focus", (_e, cx) => { this.renameFocused = true; cx.notify(); });
    this.renameInput.on("blur", (_e, cx) => { this.renameFocused = false; cx.notify(); });
    this.renameInput.on("change", (_e, cx) => { if (this.machineEdit?.action === "rename") this.machineEdit.name = this.renameInput.value(); cx.notify(); });
    this.renameInput.on("submit", (_e, cx) => {
      const edit = this.machineEdit;
      if (edit?.action === "rename") this.machineAction(edit.machine, "rename", cx, edit.name);
    });
    this.person = {};
    this.raw = null;
    this.previews = Object.create(null);
    this.previewsOf = "";
    this.layoutTitles = Object.create(null);
    this.showData = false;
    this.machineList = null;
    this.machineLoading = false;
    this.machineError = null;
    this.machineBusy = {};
    this.machineResults = {};
    this.machineEdit = null;
    this.machineNotice = null;
    this.claude = null; // { plugins, configs, error } once read
    this.claudeBusy = {}; // name -> what it's doing
    this.claudeDone = {}; // name -> { text, until }: what just happened, said in place
    this.claudeOpen = null; // the plugin whose options show
    this.claudeInputs = {}; // "<name>.<key>" -> InputState for free-text options
    this.addons = null; // addons/catalog.json's list once read
    this.addonsError = null;
    this.addonBusy = {}; // id -> what it's doing
    this.galleryInit();
    this.phoneInit(cx);
    if (props()?.tab === "gallery") { this.addonTab = "gallery"; cx.spawn(async (cx) => { await this.loadGallery(cx); }); }
    this.addonView("claude"); this.addonView("general"); // their search boxes (inputs are made here, never in render)
    this.wslDistros = [];
    this.wslListError = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async (cx) => {
      await this.load();
      if (this.section === "machines") await this.loadMachines();
      if (this.section === "claude") await this.loadClaude();
      if (this.section === "claude-tools" || this.section === "addons") await this.loadAddons();
      if (this.section === "phone") this.loadPhone();
      if (this.section === "connect") this.loadConnect(cx);
      cx.notify();
    });
    // After "Check now": follow the look (the answer comes from the app), then
    // "Up to date" for a moment.
    cx.timer.every(300, (cx) => {
      // A Claude mod's "Saved ✓" goes back to its state after a moment.
      const over = Object.entries(this.claudeDone).filter(([, d]) => d.until <= Date.now());
      if (over.length) { for (const [name] of over) delete this.claudeDone[name]; cx.notify(); }
      if (!this.asked) return;
      if (updates().checking) this.asked = Date.now();
      else if (Date.now() - this.asked >= 3000) this.asked = null;
      cx.notify();
    });
    cx.timer.every(3000, (cx) => {
      if (this.section !== "machines") return;
      cx.spawn(async (cx) => {
        await this.loadMachines();
        cx.notify();
      });
    });
  }

  file() {
    return `${appHome()}/settings.json`;
  }

  // Each layout file may name itself and a picture of itself.
  loadPreviews(names, cx) {
    const key = names.join("\n");
    this.previewsOf = key;
    cx.spawn(async (cx) => {
      const previews = Object.create(null);
      const titles = Object.create(null);
      for (const name of names) {
        try {
          const { title, preview } = JSON.parse((await readTextFile(`${appHome()}/layouts/${name}.json`)) ?? "{}");
          if (typeof preview === "string" && preview) previews[name] = preview;
          if (typeof title === "string" && title.trim()) titles[name] = title.trim();
        } catch {}
      }
      if (this.previewsOf !== key) return;
      this.previews = previews;
      this.layoutTitles = titles;
      cx.notify();
    });
  }

  // `broken`: settings.json doesn't parse (mid-edit), or isn't an object, so
  // nothing may be written over it.
  async load() {
    this.raw = await readTextFile(this.file());
    try {
      const person = this.raw ? JSON.parse(this.raw) : {};
      this.broken = !person || typeof person !== "object" || Array.isArray(person);
      this.person = this.broken ? {} : person;
    } catch {
      this.person = {};
      this.broken = true;
    }
  }

  // Changes settings.json the way an agent would: read, change, write back
  // only if nobody changed it meanwhile (else read again and redo). Says so
  // when it couldn't.
  change(edit, cx) {
    cx.spawn(async (cx) => {
      const failed = await this.save(edit);
      if (failed) notify({ ...failed, level: "error" });
      cx.notify();
    });
  }

  // The toast saying why `edit` wasn't written, or null once it is.
  async save(edit) {
    let error;
    for (let attempt = 0; attempt < 3; attempt++) {
      let next;
      try {
        await this.load();
        if (this.broken) return { title: "settings.json has errors: fix it first" };
        next = JSON.parse(JSON.stringify(this.person));
        edit(next);
      } catch (e) {
        return { title: "Cannot read settings.json", body: String(e?.message ?? e) };
      }
      try {
        await writeTextFile(this.file(), JSON.stringify(next, null, 2) + "\n", this.raw);
        this.person = next;
        return null;
      } catch (e) {
        error = e;
      }
    }
    return { title: "Not saved to settings.json", body: String(error?.message ?? error) };
  }

  // `tab`: which of the tabs beside it to go back to; none: the screen it was opened from
  // closes with it (`settings.tab` tells it).
  leave(tab = null) {
    if (props()?.tabs?.length) setShared("settings.tab", { id: tab, at: Date.now() });
    closeOverlay(props().overlay);
  }

  // Pieces ---------------------------------------------------------------

  heading(t, text, count) {
    return h_flex().items_center().gap(7).px(2).pb(10).text_size(15).font_bold().text_color(t.foreground)
      .child(text)
      .when(count !== undefined, (el) => el.child(div().text_color(t.muted).font_medium().child(String(count))));
  }

  caption(t, text) {
    return div().px(2).pt(8).text_size(12).line_height("17px").text_color(t.muted).child(text);
  }

  rows(t, rows) {
    return v_flex().w_full().children(rows.map((row, i) => i ? row.border_t(1).border_color(t.border) : row));
  }

  card(t, rows) {
    return this.rows(t, rows).rounded(14).border_1().border_color(t.border).bg(t.raised);
  }

  group(t, title, rows, caption) {
    return v_flex().w_full()
      .child(this.heading(t, title))
      .child(this.card(t, rows))
      .when(Boolean(caption), (el) => el.child(this.caption(t, caption)));
  }

  // One setting: what it is on the left, the control on the right.
  row(t, title, about, control) {
    return h_flex()
      .w_full()
      .min_h(52)
      .px(16)
      .py(12)
      .gap(12)
      .items_center()
      .flex_wrap()
      .child(
        v_flex()
          .flex_grow(1)
          .flex_basis(130)
          .min_w(0)
          .gap(3)
          .child(div().text_size(13.5).text_color(t.foreground).child(title))
          .when(Boolean(about), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.muted).child(about))),
      )
      .child(div().flex_none().max_w_full().child(control));
  }

  button(t, id, label, onClick) {
    return div()
      .id(id)
      .role("button")
      .h(32)
      .px(13)
      .flex()
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(10)
      .border_1()
      .border_color(t.input)
      .cursor_pointer()
      .text_size(12.5)
      .font_semibold()
      .text_color(t.foreground)
      .hover((s) => s.bg(t.hover))
      .on_click(onClick)
      .child(label);
  }

  // The one that goes ahead: white.
  mainButton(t, id, label, onClick) {
    return div().id(id).role("button").h(32).px(15).flex().flex_none().items_center().justify_center().rounded(10).cursor_pointer().text_size(12.5).font_semibold()
      .bg(t.solid).text_color(t.solid_foreground).hover((s) => s.opacity(0.9)).on_click(onClick).child(label);
  }

  textLink(t, id, label, onClick) {
    return div().id(id).flex_none().text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground).underline()).on_click(onClick).child(label);
  }

  // A filter: white when it's on.
  pill(t, id, label, on, onClick, count) {
    return h_flex().id(id).h(30).px(12).gap(6).flex_none().items_center().rounded(10).cursor_pointer().border_1().text_size(12.5).font_medium()
      .border_color(on ? t.solid : t.input).bg(on ? t.solid : "#00000000").text_color(on ? t.solid_foreground : t.muted)
      .when(!on, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground))).on_click(onClick).child(label)
      .when(count !== undefined, (el) => el.child(div().text_size(12).opacity(0.65).child(String(count))));
  }

  spin(t, size = 14) { return svg("mods/workspace-chrome/spinner.svg").size(size).flex_none().text_color(t.working).spin(900); }

  // − value +
  stepper(t, id, value, onMinus, onPlus) {
    const b = (k, label, f) =>
      div()
        .id(`${id}-${k}`)
        .w(32)
        .h(30)
        .flex()
        .items_center()
        .justify_center()
        .cursor_pointer()
        .text_size(15)
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(f)
        .child(label);
    return h_flex()
      .items_center()
      .rounded(10)
      .bg(t.background)
      .overflow_hidden()
      .child(b("minus", "\u2212", onMinus))
      .child(div().w(54).text_size(13).text_color(t.foreground).flex().justify_center().child(value))
      .child(b("plus", "+", onPlus));
  }

  toggle(t, id, on, onClick) {
    return div()
      .id(id)
      .role("switch")
      .aria_selected(on)
      .relative()
      .w(42)
      .h(24)
      .flex_none()
      .rounded(12)
      .cursor_pointer()
      .bg(on ? t.accent : t.input)
      .on_click(onClick)
      .child(div().id(`${id}-knob`).absolute().top(3).left(on ? 21 : 3).w(18).h(18).rounded(9).bg("#ffffff").transition("left", 160));
  }

  // Look -----------------------------------------------------------------

  // A small drawing of each layout, in the theme's colors (as the welcome draws them).
  preview(t, name) {
    const row = () => div().flex().flex_row();
    const col = () => div().flex().flex_col();
    const term = (bg = t.background, edge = t.border) => div().flex_1().rounded(2).bg(bg).border_1().border_color(edge);
    const line = (w, c = t.dim) => div().h(3).w(w).flex_none().rounded(2).bg(c);
    const lines = (n, c) => col().gap(4).p(5).children([...Array(n)].map((_, i) => line(i % 2 ? 22 : 32, c)));
    const frame = (el) => el.size_full().rounded(6).overflow_hidden().border_1().border_color(t.border).bg(t.surface);
    if (name === "main")
      return frame(row()).bg(t.chrome)
        .child(col().w(36).child(lines(4)))
        .child(col().flex_1().min_w(0).pr(5).pb(6)
          .child(row().h(14).items_end().gap(4).pl(8)
            .child(div().w(24).h(10).rounded_t(3).bg(t.background))
            .child(line(14).self_center()))
          .child(row().flex_1().rounded(3).overflow_hidden().bg(t.background)
            .child(col().flex_1().border_r(1).border_color(t.border).child(lines(2)))
            .child(col().flex_1().child(lines(2)))));
    if (name === "terminals") {
      const card = () => col().flex_1().rounded(4).border_1().border_color("#2c2f34").bg("#17191c").child(row().h(7).px(3).items_center().border_b(1).border_color("#25282c").child(line(14, "#5d6168")));
      return frame(col())
        .bg("#131619")
        .p(4)
        .gap(4)
        .child(row().h(10).gap(3).p(1).rounded(4).bg("#1d1f22").child(div().w(30).rounded(3).bg("#34373c").border_1().border_color("#4a4d53")).child(div().w(30)))
        .child(row().flex_1().gap(4).child(card()).child(card()));
    }
    if (name === "main-review") {
      const tile = (on, w = 26) => row().w_full().h(11).px(3).gap(3).items_center().rounded(3).bg(on ? t.accent + "38" : t.raised).child(div().size(5).rounded(2).bg(on ? t.accent : t.ansi6)).child(line(w - 10, on ? t.foreground : t.dim));
      return frame(row()).bg(t.background)
        .child(col().w(40).p(4).gap(4).bg(t.chrome).child(line(18, t.foreground)).child(tile(true)).child(tile(false)).child(tile(false, 20)))
        .child(col().flex_1().min_w(0).child(row().h(12).px(4).gap(3).items_center().child(div().w(20).h(7).rounded(3).border_1().border_color(t.accent)).child(line(14))).child(lines(3)))
        .child(col().w(34).p(4).gap(4).bg(t.chrome).child(line(14, t.foreground)).child(div().w_full().h(16).rounded(3).border_1().border_color(t.ansi1 + "90").bg(t.raised)).child(div().w_full().h(16).rounded(3).bg(t.raised)));
    }
    // A layout of the person's own: a plain frame.
    return frame(col()).child(row().h(11).border_b(1).border_color(t.border)).child(row().flex_1().p(4).child(term()));
  }

  pickerTile(t, selected) {
    return v_flex().gap(4).p(3).rounded(8).border_2()
      .border_color(selected ? t.accent : "#00000000")
      .cursor_pointer()
      .hover((s) => s.bg(t.hover));
  }

  layoutTitle(name) {
    return this.layoutTitles?.[name] || (Object.hasOwn(LOOKS, name) ? LOOKS[name] : name);
  }

  layoutThumbnail(t, name, height) {
    const preview = this.previews[name];
    return div().w_full().h(height).overflow_hidden()
      .child(preview ? image(preview).w_full().h(height).rounded(6).border_1().border_color(t.border) : this.preview(t, name));
  }

  layoutTile(t, name, selected, title) {
    return this.pickerTile(t, selected)
      .id(`st-l-${name}`)
      .role("button")
      .accessibility_label(selected ? `${title}, in use` : title)
      .tooltip(title)
      .on_click((_e, cx) => {
        run("layout.switch", { name });
        cx.notify();
      });
  }

  layoutPicker(t, cx) {
    const current = shared("layout") ?? "main";
    // Shipped looks in the welcome's order, then the person's own; new files show up by themselves.
    const shipped = Object.keys(LOOKS);
    const rank = (n) => (shipped.includes(n) ? shipped.indexOf(n) : shipped.length);
    const names = [...layouts()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    const details = names.includes(current) ? names : [...names, current];
    if (details.join("\n") !== this.previewsOf) this.loadPreviews(details, cx);
    const others = names.filter((name) => name !== current);
    const title = layout()?.title?.trim() || this.layoutTitle(current);
    const options = this.layoutOptionRows(t);
    const active = h_flex().w_full().px(16).py(14).gap(16).items_center().flex_wrap()
      .child(this.layoutTile(t, current, true, title).w(162).max_w_full().child(this.layoutThumbnail(t, current, 86)))
      .child(v_flex().flex_grow(1).flex_basis(125).min_w(0).gap(5)
        .child(h_flex().items_center().flex_wrap().gap(8)
          .child(div().text_size(15).font_semibold().text_color(t.foreground).child(title))
          .child(div().px(7).py(2).rounded(6).bg(t.hover).text_size(11).font_medium().text_color(t.accent).child("In use")))
        .when(!options, (el) => el.child(div().text_size(12).text_color(t.muted).child("This layout has no options."))));
    return v_flex().w_full().gap(26)
      .child(this.group(t, "Layout", options ? [active, options] : [active]))
      .when(others.length > 0, (el) => el.child(v_flex().w_full()
        .child(this.heading(t, "Other layouts", others.length))
        .child(h_flex().w_full().flex_wrap().gap(6)
          .children(others.map((name) => {
            const title = this.layoutTitle(name);
            return this.layoutTile(t, name, false, title)
              .w(98)
              .max_w_full()
              .child(this.layoutThumbnail(t, name, 50))
              .child(div().w_full().truncate().text_size(12).text_color(t.muted).child(title));
          })))));
  }

  layoutOptionRows(t) {
    const shown = layout();
    const unavailable = unavailableLayoutOptions();
    const entries = Object.entries(shown?.options ?? {}).filter(([, option]) => option.kind === "switch" || option.kind === "choice");
    if (!entries.length) return null;

    const name = shared("layout");
    const title = shown.title?.trim() || this.layoutTitle(name);
    const active = layoutOptions();
    const change = (key, edit, cx) => this.change((p) => {
      const layouts = p.layouts;
      const previous = layouts && Object.hasOwn(layouts, name) ? layouts[name] : undefined;
      const ensureMap = (object, path) => {
        if (object !== undefined && (!object || typeof object !== "object" || Array.isArray(object)))
          throw new Error(`${path} must be an object`);
      };
      ensureMap(layouts, "layouts");
      ensureMap(previous, `layouts.${name}`);
      const saved = previous && Object.hasOwn(previous, key) ? previous[key] : undefined;
      p.layouts = { ...layouts, [name]: { ...previous, [key]: edit(saved) } };
    }, cx);

    return v_flex()
      .w_full()
      .child(h_flex().px(16).pt(10).gap(8).flex_wrap().items_center()
        .child(div().text_size(12).font_medium().text_color(t.muted).child(`${title} options`))
        .child(div().text_size(12).text_color(t.muted).child("Only affects this layout.")))
      .child(this.rows(t, entries.map(([key, option]) => {
        const id = `st-opt-${key}`;
        const value = Object.hasOwn(active, key) ? active[key] : option.default;
        const availability = Object.hasOwn(unavailable, key) ? unavailable[key] : null;
        const blocked = availability?.blocked ?? {};
        const missing = [...new Set(Object.values(blocked).flat())].join(", ");
        const description = [option.description, missing && `Requires mod: ${missing}.`].filter(Boolean).join(" ");
        const isSwitch = option.kind === "switch";
        const choose = (value, cx) => change(key, () => isSwitch ? value === "on" : value, cx);
        if (isSwitch && !availability) {
          const control = this.toggle(t, id, value, (_e, cx) => change(key, (saved) => !(typeof saved === "boolean" ? saved : option.default), cx));
          return this.row(t, option.label, description, control);
        }
        const choices = isSwitch ? [{ value: "off", label: "Off" }, { value: "on", label: "On" }] : option.choices;
        const control = this.layoutOptionPicker(t, id, choices, availability ? availability.active : value, choose, blocked);
        return this.row(t, option.label, description, control);
      })));
  }

  layoutOptionPicker(t, id, choices, selected, choose, blocked) {
    return h_flex()
      .max_w(256)
      .flex_wrap()
      .p(3)
      .gap(2)
      .rounded(10)
      .bg(t.background)
      .children(
        choices.map(({ value, label }, index) => {
          const enabled = !Object.hasOwn(blocked, value);
          return div()
            .id(`${id}-${index}`)
            .max_w(240)
            .truncate()
            .tooltip(label)
            .px(12)
            .py(4)
            .rounded(8)
            .text_size(12.5)
            .font_medium()
            .when(selected === value, (el) => el.bg(t.solid).text_color(t.solid_foreground))
            .when(selected !== value, (el) => el.text_color(enabled ? t.muted : t.dim))
            .when(enabled, (el) => el.cursor_pointer()
              .when(selected !== value, (el) => el.hover((s) => s.text_color(t.foreground)))
              .on_click((_e, cx) => choose(value, cx)))
            .child(label);
        }),
      );
  }

  segmented(t, id, options, current, select) {
    return this.choice(t, id, options, current, select);
  }

  appearancePicker(t) {
    return this.segmented(t, "st-ap", APPEARANCES, this.person.appearance ?? null, (value, cx) =>
      this.change((p) => {
        if (value === null) delete p.appearance;
        else p.appearance = value;
      }, cx),
    );
  }

  themePicker(t, light) {
    const s = settings();
    const current = light ? s.theme_light : s.theme_dark;
    return h_flex()
      .max_w_full()
      .flex_wrap()
      .gap(6)
      .children(
        // A theme named like a layout (themes/<layout>.json) is that layout's own.
        themes()
          .filter((x) => Boolean(x.light) === light && (x.name === shared("layout") || !layouts().includes(x.name)))
          .map(({ name, colors: c }) => {
          const on = name === current;
          const label = name.replace(/^vscode-/, "").replace(/[-_]+/g, " ").replace(/(^|\s)\p{L}/gu, (initial) => initial.toUpperCase());
          return this.pickerTile(t, on)
            .id(`st-t-${name}`)
            .role("button")
            .accessibility_label(label)
            .aria_selected(on)
            .tooltip(label)
            .w(148)
            .on_click((_e, cx) => {
              run("app.theme", { name });
              cx.notify();
            })
            .child(div().h(88).w_full().rounded(6).overflow_hidden().border_1().border_color(t.border).child(themeThumb(fromTheme(c), { lines: 5, scale: 0.85 })))
            .child(
              div().w_full().truncate().text_center().text_size(11).text_color(on ? t.foreground : t.muted).child(label),
            );
        }),
      );
  }

  // The font in use, written in itself; a click opens the list.
  fontButton(t, which, family, def) {
    const open = this.picking === which;
    const trigger = div()
      .id(`st-f-${which}`)
      .w(200)
      .max_w_full()
      .px(12)
      .py(6)
      .rounded(7)
      .border_1()
      .border_color(open ? t.accent : t.border)
      .bg(t.raised)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        this.picking = open ? null : which;
        this.filter = "";
        this.fontInput.set_value("");
        if (this.picking) this.fontInput.focus();
        else this.handle.focus();
        cx.notify();
      })
      .child(div().font_family(family).text_size(13.5).text_color(t.foreground).child(family));
    return Popup.new(`st-fp-${which}`, trigger)
      .when(open, (el) => el.content(this.fontList(t, which, def)));
  }

  fontList(t, which, def) {
    const q = this.filter.toLowerCase();
    const matches = fonts().filter((f) => f.toLowerCase().includes(q)).slice(0, 200);
    const choose = (name, cx) => {
      this.change((p) => {
        if (name === null) delete p[which];
        else p[which] = name;
      }, cx);
      this.picking = null;
      this.handle.focus();
      cx.notify();
    };
    const item = (id, label, family, onClick) =>
      div()
        .id(id)
        .px(10)
        .py(5)
        .rounded(6)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click(onClick)
        .child(div().font_family(family).text_size(13.5).text_color(t.foreground).child(label));
    return v_flex()
      .id(`st-font-list-${which}`)
      .w(360)
      .on_mouse_down_out((_e, cx) => {
        this.picking = null;
        this.handle.focus();
        cx.notify();
      })
      .rounded(8)
      .border_1()
      .border_color(t.border)
      .bg(t.background)
      // Let the child's native scroll run before stopping the page's wheel event.
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(
        div()
          .px(12)
          .py(8)
          .border_b(1)
          .border_color(t.border)
          .text_size(13)
          .child(Input.new(this.fontInput).h(28).text_color(t.foreground)),
      )
      .child(
        div()
          .id(`st-fl-${which}`)
          .h(200)
          .p(4)
          .overflow_y_scrollbar()
          .when(!q, (el) => el.child(item(`st-fd-${which}`, `Default (${def})`, def, (_e, cx) => choose(null, cx))))
          .children(matches.map((f, i) => item(`st-fi-${which}-${i}`, f, f, (_e, cx) => choose(f, cx)))),
      );
  }

  look(t, cx) {
    const s = settings();
    const p = this.person;
    // Numbers come back from the host as 32-bit floats: 1.1 reads as 1.100000023841858.
    const same = (a, b) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-4 : a === b);
    const own = (key, composed, def) => !same(p[key] ?? def, composed);
    const size = (key, value, d, cx) => this.change((q) => (q[key] = Math.max(8, Math.min(32, (q[key] ?? value) + d))), cx);
    const step = (key, value, d, lo, hi, cx) => this.change((q) => (q[key] = Math.round(Math.max(lo, Math.min(hi, (q[key] ?? value) + d)) * 100) / 100), cx);
    const fontRow = (which, sizeKey, title, family, def, sizeNow) =>
      this.row(
        t,
        title,
        own(which, family, def) ? "This layout sets its own; yours shows in the others." : null,
        h_flex()
          .max_w_full()
          .flex_wrap()
          .gap(8)
          .items_center()
          .child(this.fontButton(t, which, family, def))
          // The panels' text follows zoom: they size their rows to it.
          .when(Boolean(sizeKey), (el) => el.child(this.stepper(t, `st-${sizeKey}`, `${Math.round(sizeNow)}`, (_e, cx) => size(sizeKey, sizeNow, -1, cx), (_e, cx) => size(sizeKey, sizeNow, 1, cx)))),
      );
    const typography = [
      this.row(
        t,
        "Zoom",
        "Everything: terminals, panels, text.",
        h_flex()
          .gap(8)
          .items_center()
          .child(this.stepper(t, "st-zoom", `${Math.round(s.zoom * 100)}%`, () => run("app.zoom_out"), () => run("app.zoom_in")))
          .child(this.button(t, "st-zoom-reset", "Reset", () => run("app.zoom_reset"))),
      ),
      fontRow("font", "font_size", "Terminal font", s.font_family, DEFAULT_FONT, s.font_size),
      this.row(
        t,
        "Terminal font weight",
        own("font_weight", s.font_weight, 500) ? "This layout sets its own; yours shows in the others." : `Bold text is ${s.font_weight_bold ?? 700} (font_weight_bold in settings.json).`,
        this.stepper(t, "st-font_weight", `${s.font_weight}`, (_e, cx) => step("font_weight", s.font_weight, -100, 100, 900, cx), (_e, cx) => step("font_weight", s.font_weight, 100, 100, 900, cx)),
      ),
      ...[
        ["terminal_line_height", "Terminal line height", 0.8, 2, 0.1],
        ["terminal_cell_width", "Terminal cell width", 0.8, 2, 0.05],
        ["terminal_scroll_speed", "Terminal scroll speed", 0.1, 5, 0.1],
      ].map(([key, title, min, max, step]) => {
        const by = (d) => (_e, cx) => this.change((q) => (q[key] = Math.max(min, Math.min(max, Math.round(Math.round(((q[key] ?? s[key]) + d) / step) * step * 100) / 100))), cx);
        return this.row(
          t, title,
          own(key, s[key], 1) ? "This layout sets its own; yours shows in the others." : null,
          this.stepper(t, `st-${key}`, `${Math.round(s[key] * 100)}%`, by(-step), by(step)),
        );
      }),
      fontRow("ui_font", null, "Interface font", s.ui_font_family, DEFAULT_UI_FONT),
    ];
    return v_flex()
      .w_full()
      .gap(26)
      .child(this.layoutPicker(t, cx))
      .child(this.group(t, "Theme", [
        this.row(t, "Appearance", "Light or dark, or as your system is now.", this.appearancePicker(t)),
        this.row(t, "Dark", null, this.themePicker(t, false)),
        this.row(t, "Light", null, this.themePicker(t, true)),
      ], "For the layout you're in: each layout keeps its own light and dark theme."))
      .child(this.group(t, "Size and fonts", typography));
  }

  keyboard(t) {
    const choices = [
      ["auto", "Automatic (Alt on US keyboards)"],
      ["on", "Alt"],
      ["off", "Types characters"],
      ["left", "Left Option is Alt"],
      ["right", "Right Option is Alt"],
    ];
    const rows = choices.map(([value, label], i) => {
      const on = (this.person.option_as_alt ?? "auto") === value;
      return h_flex()
        .id(`st-option-${value}`)
        .gap(10)
        .min_h(52)
        .px(16)
        .py(12)
        .items_center()
        .when(i === 0, (el) => el.rounded_t(10))
        .when(i === choices.length - 1, (el) => el.rounded_b(10))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.change((p) => { p.option_as_alt = value; }, cx))
        .child(div().text_color(on ? t.accent : t.muted).child(on ? "◉" : "○"))
        .child(div().text_size(13.5).text_color(t.foreground).child(label));
    });
    return this.group(t, "Option key", rows, "Use Option for terminal shortcuts or to type accents and special characters.");
  }

  // Machines -------------------------------------------------------------

  async loadMachines() {
    if (this.machineLoading) return;
    this.machineLoading = true;
    if (window()?.platform === "windows") {
      try {
        const w = await exec("wsl.exe", ["--list", "--quiet"]);
        if (w.code !== 0) throw new Error(w.stderr || w.stdout || `wsl.exe exited with ${w.code}`);
        this.wslListError = null;
        this.wslDistros = w.stdout
          .split(/\r?\n/)
          .map((s) => s.replace(/\0/g, "").trim())
          .filter((s, i, all) => s && !["docker-desktop", "docker-desktop-data"].includes(s.toLowerCase()) && all.findIndex((d) => d.toLowerCase() === s.toLowerCase()) === i);
      } catch (e) { this.wslListError = `Couldn't list WSL distros: ${String(e)}`; }
    }
    try {
      const r = await hc(["machine", "ls", "--json"]);
      if (r.code !== 0) throw new Error(r.stderr || r.stdout || "Couldn't read machines.");
      const list = JSON.parse(r.stdout).machines;
      if (!Array.isArray(list)) throw new Error("Couldn't read machines.");
      this.machineList = list.filter((m) => !m.temporary);
      this.machineError = null;
    } catch (e) {
      this.machineError = String(e);
    } finally {
      this.machineLoading = false;
    }
  }

  machineAction(machine, action, cx, name) {
    if (this.machineBusy[machine]) return;
    if (action === "rename" && (!name?.trim() || name.trim() === machine)) return;
    this.machineBusy[machine] = action;
    delete this.machineResults[machine];
    this.machineEdit = null;
    this.handle.focus();
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const args = ["machine", action, machine];
        if (action === "rename") args.push(name.trim());
        const r = await hc(args);
        let payload = null;
        try { payload = JSON.parse(r.stdout || r.stderr); } catch {}
        if (r.code !== 0) throw new Error(payload?.error?.message || (r.stderr || r.stdout || "It didn't work.").trim());
        const message = action === "update"
          ? `Updated ${machine}${payload?.version ? ` to hc ${payload.version}` : ""}; its terminals kept running.`
          : action === "rename" ? `Renamed ${machine} to ${name.trim()}.` : `Removed ${machine}; its terminals keep running there.`;
        if (action === "update") this.machineResults[machine] = { message, ok: true };
        else this.machineNotice = message;
      } catch (e) {
        this.machineResults[machine] = { message: String(e), ok: false };
      } finally {
        delete this.machineBusy[machine];
      }
      await this.loadMachines();
      cx.notify();
    });
  }

  olderCore(remote, local) {
    const parse = (v) => /^(\d+)\.(\d+)\.(\d+)(?:-([^+]+))?(?:\+.*)?$/.exec(v ?? "");
    const a = parse(remote), b = parse(local);
    if (!a || !b) return false;
    for (let i = 1; i <= 3; i++) {
      if (+a[i] !== +b[i]) return +a[i] < +b[i];
    }
    if (!a[4] || !b[4]) return Boolean(a[4] && !b[4]);
    const x = a[4].split("."), y = b[4].split(".");
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if (x[i] === y[i]) continue;
      if (x[i] === undefined || y[i] === undefined) return x[i] === undefined;
      const xn = /^\d+$/.test(x[i]), yn = /^\d+$/.test(y[i]);
      return xn && yn ? +x[i] < +y[i] : xn !== yn ? xn : x[i] < y[i];
    }
    return false;
  }

  machineRow(t, m, localVersion) {
    const busy = this.machineBusy[m.name];
    const edit = this.machineEdit?.machine === m.name ? this.machineEdit : null;
    const state = String(m.state ?? "unknown").replace(/[_-]/g, " ");
    const color = ["connected", "online"].includes(m.state) ? t.ansi2 : ["connecting", "reconnecting"].includes(m.state) ? t.working : t.blocked;
    const result = this.machineResults[m.name];
    const controls = h_flex().max_w_full().flex_wrap().gap(6).items_center();
    if (busy) controls.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900)).child(div().text_size(12).text_color(t.muted).child(busy === "update" ? "Updating…" : busy === "rename" ? "Renaming…" : "Removing…"));
    else {
      if (this.olderCore(m.version, localVersion)) controls.child(this.button(t, `st-m-update-${m.name}`, "Update", (_e, cx) => this.machineAction(m.name, "update", cx)));
      for (const [action, label] of [["rename", "Rename"], ["rm", "Remove"]]) {
        controls.child(this.button(t, `st-m-${action}-${m.name}`, label, (_e, cx) => {
          this.machineEdit = { machine: m.name, action, name: m.name };
          if (action === "rename") {
            this.renameInput.set_value(m.name);
            this.renameInput.set_selected_range({ start: 0, end: encodeURIComponent(m.name).replace(/%[0-9A-F]{2}/g, "_").length });
            this.renameFocused = true;
            this.renameInput.focus();
          }
          cx.notify();
        }));
      }
    }
    const row = v_flex().w_full().min_h(52).px(16).py(12).gap(8)
      .child(h_flex().gap(10).items_center().flex_wrap()
        .child(div().w(7).h(7).flex_none().rounded(4).bg(color))
        .child(v_flex().flex_grow(1).flex_basis(130).min_w(0).gap(3)
          .child(div().text_size(13.5).text_color(t.foreground).child(m.name))
          .child(div().text_size(12).line_height("17px").text_color(t.muted).child(`${m.target ?? ""} · ${state} · ${m.version ? `hc ${m.version}` : "hc version unknown"}`)))
        .when(m.keeps_running_after_logout === false, el => el.child(div().id(`st-m-logout-${m.name}`)
          .text_color(t.blocked).cursor_pointer().tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click(() => run("mod.open", { name: "machine-add" })).child("⚠")))
        .child(controls.flex_none()));
    if (m.state === "needs_login") {
      const command = `hc machine login ${m.name}`;
      row.child(v_flex().gap(5)
        .child(div().text_size(12.5).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.foreground).child(command))
          .child(this.button(t, `st-m-login-copy-${m.name}`, this.copiedLogin === command ? "Copied" : "Copy", (_e, cx) => {
            cx.write_to_clipboard(command);
            this.copiedLogin = command;
            cx.notify();
          }))));
    }
    if (busy === "update") row.child(div().text_size(12.5).text_color(t.dim).child("Copying this computer's herdr-core. Its terminals keep running."));
    if (edit && !busy) {
      const cancel = this.button(t, `st-m-cancel-${m.name}`, "Cancel", (_e, cx) => { this.machineEdit = null; this.handle.focus(); cx.notify(); });
      if (edit.action === "rm") row.child(v_flex().gap(8)
        .child(div().text_size(12.5).text_color(t.muted).child(`Remove ${m.name}? Its terminals keep running there.`))
        .child(h_flex().gap(6).child(cancel).child(this.button(t, `st-m-confirm-${m.name}`, "Remove machine", (_e, cx) => this.machineAction(m.name, "rm", cx)))));
      else row.child(v_flex().gap(6)
        .child(div().text_size(12).text_color(t.dim).child("New name (addresses using the old name stop working)"))
        .child(h_flex().gap(6).items_center()
          .child(Input.new(this.renameInput).flex_1().min_w(0).h(32).px(10).rounded(7).border_1().border_color(this.renameFocused ? t.accent : t.input).bg(t.background).text_size(13).text_color(t.foreground))
          .child(cancel).child(this.button(t, `st-m-save-${m.name}`, "Save", (_e, cx) => this.machineAction(m.name, "rename", cx, edit.name)))));
    }
    if (result) row.child(div().text_size(12.5).text_color(result.ok ? t.ansi2 : t.blocked).child(result.message));
    return row;
  }

  selectWsl(value, cx) {
    const now = this.person.wsl ?? null;
    this.picking = null;
    this.handle.focus();
    if (now === value) {
      cx.notify();
      return;
    }
    // Saved at once: the next start applies it, and Setup installs hc or offers a retry there.
    this.change((p) => {
      if (value === null) delete p.wsl;
      else p.wsl = value;
    }, cx);
  }

  wslButton(t) {
    const open = this.picking === "wsl";
    const label = this.person.wsl ? `${this.person.wsl} (WSL)` : "Windows";
    const trigger = h_flex()
      .id("st-wsl-button")
      .min_w(140)
      .px(12)
      .py(5)
      .gap(8)
      .items_center()
      .justify_between()
      .rounded(7)
      .border_1()
      .border_color(open ? t.accent : t.border)
      .bg(t.raised)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .child(div().text_size(13).text_color(t.foreground).child(label))
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(12).text_color(t.muted));
    trigger.on_click((_e, cx) => {
      this.picking = open ? null : "wsl";
      if (open) this.handle.focus();
      cx.notify();
    });
    return Popup.new("st-wsl-popover", trigger)
      .when(open, (el) => el.content(this.wslList(t)));
  }

  wslList(t) {
    const now = this.person.wsl ?? null;
    const distros = [...this.wslDistros];
    if (now && !distros.includes(now)) distros.unshift(now);
    const choices = [[null, "Windows"], ...distros.map((d) => [d, `${d} (WSL)`])];
    return v_flex()
      .id("st-wsl-list")
      .min_w(140)
      .mt(4)
      .p(4)
      .rounded(8)
      .border_1()
      .border_color(t.border)
      .bg(t.popover)
      .shadow_md()
      .children(
        choices.map(([value, label]) => {
          const on = now === value;
          return h_flex()
            .id(`st-wsl-${value ?? "windows"}`)
            .px(10)
            .py(6)
            .gap(12)
            .items_center()
            .justify_between()
            .rounded(6)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.selectWsl(value, cx))
            .child(div().text_size(13).text_color(on ? t.foreground : t.muted).child(label))
            .when(on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(12).text_color(t.accent)));
        }),
      );
  }

  machines(t) {
    const version = updates().core.version;
    const activeWsl = settings()?.wsl ?? null;
    const selectedWsl = this.person.wsl ?? null;
    const hasWsl = window()?.platform === "windows" && (this.wslDistros.length > 0 || Boolean(selectedWsl) || Boolean(activeWsl));
    const connected = Boolean(version);
    const pendingRestart = hasWsl && selectedWsl !== activeWsl;
    const localAbout = `${activeWsl ? `WSL (${activeWsl}) · ` : ""}${connected || !hasWsl ? "Connected · " : ""}${version ? `hc ${version}` : "hc version unknown"}${pendingRestart ? ` · Restart to switch to ${selectedWsl ?? "Windows"}` : ""}`;
    const restartBtn = div()
      .id("st-wsl-restart")
      .px(12)
      .py(5)
      .rounded(7)
      .cursor_pointer()
      .bg(t.accent)
      .text_color(t.accent_foreground)
      .text_size(13)
      .font_semibold()
      .hover((s) => s.opacity(0.9))
      .on_click(() => run("app.restart"))
      .child("Restart");
    const statusDot = div().w(7).h(7).rounded(4).bg(t.ansi2);
    const localControl = hasWsl
      ? h_flex()
          .gap(8)
          .items_center()
          .child(this.wslButton(t))
          .when(pendingRestart, (el) => el.child(restartBtn))
          .when(connected, (el) => el.child(statusDot))
      : statusDot;
    const rows = [
      this.row(t, "This computer", localAbout, localControl).id("st-local-machine"),
      ...(hasWsl && this.wslListError ? [this.row(t, "WSL", this.wslListError, div())] : []),
      ...(this.machineList ?? []).map((m) => this.machineRow(t, m, version)),
    ];
    const footer = v_flex().w_full().min_h(52).px(16).py(12).gap(8).justify_center()
      .when(this.machineList === null && !this.machineError, (el) => el.child(h_flex().gap(8).items_center().child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900)).child(div().text_size(12).text_color(t.muted).child("Reading machines…"))))
      .when(this.machineList?.length === 0, (el) => el.child(div().text_size(12).text_color(t.muted).child("No other machines yet.")))
      .when(Boolean(this.machineError), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.machineError)))
      .when(Boolean(this.machineNotice), (el) => el.child(div().text_size(12).text_color(t.ansi2).child(this.machineNotice)))
      .child(h_flex().child(this.button(t, "st-m-add", "Add a machine", () => run("mod.open", { name: "machine-add" }))));
    return this.group(t, "Machines", [...rows, footer], "Your computers, reached over ssh. Their terminals keep running when you disconnect.");
  }

  // Alerts ---------------------------------------------------------------

  // Claude mods ------------------------------------------------------------

  // Reads which claude-mods plugins are installed and on, and their options.
  async loadClaude() {
    let list;
    try {
      const r = await exec("claude", ["plugin", "list", "--json"], { timeout: 60000 });
      if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `claude exited with ${r.code}`);
      list = JSON.parse(r.stdout.slice(r.stdout.indexOf("[")));
    } catch (e) {
      this.claude = { plugins: {}, configs: {}, error: /ENOENT|not found|cannot find|No such file/i.test(String(e?.message ?? e))
        ? "Claude Code isn't installed (no `claude` command). Install it from claude.com/claude-code, then come back."
        : `Couldn't ask Claude Code: ${String(e?.message ?? e).slice(0, 300)}` };
      return;
    }
    // Installed from Zendr's repo but not at the pinned commit (older Zendrs followed the branch).
    let unpinned = null;
    try {
      const r = await exec("claude", ["plugin", "marketplace", "list", "--json"], { timeout: 60000 });
      const m = JSON.parse(r.stdout.slice(r.stdout.indexOf("["))).find((x) => x.name === CLAUDE_MARKET);
      if (m && m.source === "git" && sameRepo(m.url, CLAUDE_MARKET_URL) && m.ref !== CLAUDE_MARKET_REF) unpinned = m.ref || "its default branch";
    } catch { /* nothing to offer */ }
    const plugins = {}, configs = {};
    for (const [name] of CLAUDE_MODS) {
      const p = list.find((x) => x.id === `${name}@${CLAUDE_MARKET}`);
      if (!p) continue;
      plugins[name] = { id: p.id, enabled: p.enabled !== false, version: p.version };
      if (!p.hasUserConfig) continue;
      try {
        const r = await exec("claude", ["plugin", "configure", p.id, "--json"], { timeout: 60000 });
        const c = JSON.parse(r.stdout.slice(r.stdout.indexOf("{")));
        if (c?.schema) configs[name] = { schema: c.schema, inputs: c.inputs ?? {} };
      } catch { /* its options stay hidden */ }
    }
    this.claude = { plugins, configs, unpinned, error: null };
    for (const [name, c] of Object.entries(configs)) {
      for (const [key, field] of Object.entries(c.schema)) {
        if (field.type !== "string" || field.options) continue;
        const id = `${name}.${key}`;
        if (!this.claudeInputs[id]) {
          const input = InputState.new({ placeholder: String(field.default ?? "") });
          const saveIt = (_e, cx) => {
            const value = input.value().trim();
            if (value !== (this.claude?.configs[name]?.inputs[key] ?? "")) this.configureClaude(name, { [key]: value }, cx);
          };
          input.on("blur", saveIt);
          input.on("submit", saveIt);
          this.claudeInputs[id] = input;
        }
        this.claudeInputs[id].set_value(String(c.inputs[key] ?? ""));
      }
    }
  }

  // Runs `claude plugin ...` steps for one plugin, then reads everything again.
  claudeAct(name, doing, steps, cx) {
    if (this.claudeBusy[name]) return;
    this.claudeBusy[name] = doing;
    cx.notify();
    cx.spawn(async (cx) => {
      const title = CLAUDE_MODS.find(([n]) => n === name)[1];
      try {
        for (const step of steps) {
          const r = await step();
          if (r && r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").slice(-3).join(" ") || `claude exited with ${r.code}`);
        }
        this.claudeDone[name] = { text: DONE_WORDS[doing] ?? "Done", until: Date.now() + 3000 };
      } catch (e) {
        notify({ title: `Couldn't change ${title}`, body: String(e?.message ?? e).slice(0, 400), level: "error" });
      }
      delete this.claudeBusy[name];
      await this.loadClaude();
      cx.notify();
    });
  }

  setClaudePlugin(name, on, cx) {
    const p = this.claude?.plugins[name];
    const id = `${name}@${CLAUDE_MARKET}`;
    if (!on) return this.claudeAct(name, "Turning off…", [() => exec("claude", ["plugin", "disable", id, "--scope", "user"], { timeout: 60000 })], cx);
    if (p) return this.claudeAct(name, "Turning on…", [() => exec("claude", ["plugin", "enable", id, "--scope", "user"], { timeout: 60000 })], cx);
    this.claudeAct(name, "Installing…", [
      async () => {
        const r = await exec("claude", ["plugin", "marketplace", "list", "--json"], { timeout: 60000 });
        let known = false;
        try { known = JSON.parse(r.stdout.slice(r.stdout.indexOf("["))).some((m) => m.name === CLAUDE_MARKET); } catch { /* add it */ }
        return known ? null : exec("claude", ["plugin", "marketplace", "add", CLAUDE_MARKET_SOURCE], { timeout: 180000 });
      },
      () => exec("claude", ["plugin", "install", id, "--scope", "user"], { timeout: 180000 }),
    ], cx);
  }

  // Moves an installed claude-mods from its branch to the pinned commit. Claude Code can't
  // change a marketplace's source in place, so it's removed (which uninstalls its plugins)
  // and added again; each plugin comes back on or off as it was, with its options.
  pinClaudeMarket(cx) {
    if (this.claudePinning) return;
    const before = Object.entries(this.claude?.plugins ?? {}).map(([name, p]) => ({ name, id: p.id, enabled: p.enabled, inputs: { ...(this.claude.configs[name]?.inputs ?? {}) } }));
    this.claudePinning = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const run = async (args, timeout = 180000) => {
        const r = await exec("claude", args, { timeout });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").slice(-3).join(" ") || `claude exited with ${r.code}`);
      };
      try {
        await run(["plugin", "marketplace", "remove", CLAUDE_MARKET]);
        await run(["plugin", "marketplace", "add", CLAUDE_MARKET_SOURCE]);
        for (const p of before) {
          await run(["plugin", "install", p.id, "--scope", "user"]);
          const kept = Object.fromEntries(Object.entries(p.inputs).filter(([, v]) => v !== "" && v != null));
          if (Object.keys(kept).length) {
            const r = await claudeWithInput(["plugin", "configure", p.id, "--values-stdin"], JSON.stringify(kept));
            if (r.code !== 0) notify({ title: `Couldn't restore ${p.name}'s options`, body: (r.stderr || r.stdout).trim().slice(0, 300), level: "error" });
          }
          if (!p.enabled) await run(["plugin", "disable", p.id, "--scope", "user"], 60000);
        }
        notify({ title: "Claude mods pinned", body: "They now come from a reviewed commit, not a branch. Restart running Claude sessions to use them." });
      } catch (e) {
        notify({ title: "Couldn't pin Claude mods", body: String(e?.message ?? e).slice(0, 400), level: "error" });
      }
      this.claudePinning = false;
      await this.loadClaude();
      cx.notify();
    });
  }

  configureClaude(name, values, cx) {
    const c = this.claude?.configs[name];
    if (c) Object.assign(c.inputs, values);
    this.claudeAct(name, "Saving options…", [() => claudeWithInput(["plugin", "configure", `${name}@${CLAUDE_MARKET}`, "--values-stdin"], JSON.stringify(values))], cx);
  }

  claudeMods(t) {
    const c = this.claude;
    const intro = div().pb(14).text_size(12.5).line_height("18px").text_color(t.dim)
      .child("Claude Code plugins that Zendr works with. They run inside Claude Code, in every session you start here or in another terminal. Changes reach new sessions; restart running ones.");
    if (!c) return v_flex().w_full().child(intro).child(div().py(12).text_size(13).text_color(t.dim).child("Asking Claude Code…"));
    if (c.error) return v_flex().w_full().child(intro).child(div().py(12).text_size(13).text_color(t.blocked).child(c.error));
    const pin = c.unpinned && this.row(t, "Pin Claude mods to a reviewed commit",
      `They follow ${c.unpinned}, so any push to it changes what runs in your Claude Code. Pinning reinstalls them from the commit this Zendr was tested with, keeping each one on or off and its options.`,
      this.button(t, "st-c-pin", this.claudePinning ? "Pinning…" : "Pin", (_e, cx) => this.pinClaudeMarket(cx)));
    return v_flex().w_full().child(intro).when(Boolean(pin), (el) => el.child(pin)).children(CLAUDE_MODS.map(([name, title, about]) => {
      const p = c.plugins[name], busy = this.claudeBusy[name], cfg = c.configs[name];
      const done = this.claudeDone[name]?.until > Date.now() ? `${this.claudeDone[name].text} ✓` : null;
      const state = busy ?? done ?? (!p ? "Not installed" : p.enabled ? `On · v${p.version}` : `Off · v${p.version}`);
      const control = h_flex().gap(10).items_center()
        .child(div().text_size(11.5).text_color(busy || done || p?.enabled ? t.accent : t.dim).child(state))
        .when(Boolean(p && cfg), (el) => el.child(this.button(t, `st-c-opt-${name}`, this.claudeOpen === name ? "Hide options" : "Options", (_e, cx) => { this.claudeOpen = this.claudeOpen === name ? null : name; cx.notify(); })))
        .child(this.toggle(t, `st-c-${name}`, Boolean(p?.enabled), (_e, cx) => this.setClaudePlugin(name, !p?.enabled, cx)));
      const card = v_flex().w_full().pb(12).child(h_flex().w_full().gap(16).items_center()
        .child(div().w(150).h(94).flex_none().rounded(10).overflow_hidden().border_1().border_color(t.border).bg(t.background).child(modThumb(t, name)))
        .child(div().flex_1().min_w(0).child(this.row(t, title, about, control))));
      if (this.claudeOpen !== name || !cfg) return card;
      return card.child(v_flex().w_full().pl(18).pb(10).border_l(2).border_color(t.accent + "55").children(Object.entries(cfg.schema).map(([key, field]) => {
        const now = String(cfg.inputs[key] ?? "") || String(field.default ?? "");
        let input;
        if (field.type === "boolean") input = this.toggle(t, `st-c-${name}-${key}`, now === "true", (_e, cx) => this.configureClaude(name, { [key]: now === "true" ? "false" : "true" }, cx));
        else if (field.options) input = this.choice(t, `st-c-${name}-${key}`, field.options.map((o) => [o, o]), now, (v, cx) => this.configureClaude(name, { [key]: v }, cx));
        else input = div().w(240).px(8).rounded(7).border_1().border_color(t.border).bg(t.background).text_size(13)
          .child(Input.new(this.claudeInputs[`${name}.${key}`]).h(28).text_color(t.foreground));
        return this.row(t, field.title ?? key, field.description, input);
      })));
    }));
  }

  // Features ---------------------------------------------------------------

  features(t) {
    const f = this.person.features ?? {};
    const all = FEATURE_GROUPS.flatMap(([, list]) => list);
    const onCount = all.filter(([id, , , off]) => (off ? f[id] === true : f[id] !== false)).length;
    const setAll = (on, cx) =>
      this.change((p) => {
        p.features = { ...(p.features ?? {}) };
        for (const [id, , , off] of all) {
          if (off) continue;
          if (on) delete p.features[id];
          else p.features[id] = false;
        }
        setShared("zendr.features.changed", Date.now());
      }, cx);
    return v_flex()
      .w_full()
      .child(
        h_flex()
          .w_full()
          .pb(14)
          .gap(10)
          .items_center()
          .child(div().flex_1().text_size(12.5).line_height("18px").text_color(t.dim).child(`Turn off anything you don't use. ${onCount} of ${all.length} are on. Changes apply at once.`))
          .child(this.button(t, "st-f-all-on", "Turn all on", (_e, cx) => setAll(true, cx)))
          .child(this.button(t, "st-f-all-off", "Keep it simple", (_e, cx) => setAll(false, cx))),
      )
      .children(
        FEATURE_GROUPS.map(([group, list]) =>
          v_flex()
            .w_full()
            .pb(18)
            .child(this.heading(t, group))
            .child(
              this.card(t, list.map(([id, title, about, off]) => {
                const on = off ? f[id] === true : f[id] !== false;
                return this.row(
                  t,
                  title,
                  about,
                  this.toggle(t, `st-f-${id}`, on, (_e, cx) =>
                    this.change((p) => {
                      p.features = { ...(p.features ?? {}) };
                      if (off ? !on : on) p.features[id] = off ? true : false;
                      else delete p.features[id];
                      setShared("zendr.features.changed", Date.now());
                    }, cx),
                  ),
                );
              })),
            ),
        ),
      )
      .child(
        v_flex()
          .w_full()
          .pb(18)
          .child(this.heading(t, "Claude Code mods"))
          .child(this.row(t, "Next steps, session bridge and model router", "Claude Code plugins Zendr works with. Turn each on or off and set its options.",
            this.button(t, "st-f-claude", "Open Claude mods", (_e, cx) => this.go("claude", cx))))
          .child(this.row(t, "Claude tools and add-ons from the community", "Dozens of tools from the Herdr gallery, all off until you pick them: usage limits, session search, prompt timelines, runners, notes and more.",
            h_flex().gap(8)
              .child(this.button(t, "st-f-tools", "Claude tools", (_e, cx) => this.go("claude-tools", cx)))
              .child(this.button(t, "st-f-addons", "Add-ons", (_e, cx) => this.go("addons", cx))))),
      );
  }

  // How typing, pasting and programs' colours work.
  terminalPage(t) {
    const p = this.person, s = settings();
    const flip = (id, key, def, title, about) => {
      const on = p[key] ?? def;
      return this.row(t, title, about, this.toggle(t, id, on, (_e, cx) => this.change((q) => { if (!on === def) delete q[key]; else q[key] = !on; }, cx)));
    };
    const images = p.paste_images ?? s.paste_images ?? "file";
    return v_flex().w_full().gap(26)
      .child(this.group(t, "Colours", [
        flip("st-calm", "calm_colors", true, "Calm colours", "Quieter versions of the bright colours programs use. When an agent asks you something, its question and the answers each get a soft colour of their own, so you can pick them out."),
        this.row(t, "Readable text", "Lightens or darkens text that nearly disappears into what's behind it.",
          this.choice(t, "st-contrast", [[1, "Off"], [1.6, "A little"], [3, "More"], [4.5, "Most"]], [1, 1.6, 3, 4.5].reduce((a, b) => (Math.abs(b - (p.minimum_contrast ?? 1)) < Math.abs(a - (p.minimum_contrast ?? 1)) ? b : a)), (v, cx) => this.change((q) => { if (v === 1) delete q.minimum_contrast; else q.minimum_contrast = v; }, cx))),
      ]))
      .child(this.group(t, "Pasting", [
        this.row(t, "Pictures", "What Ctrl+V does with a picture you copied. As a file: it's saved and its path is pasted, which Claude Code and other agents attach as the picture.",
          this.choice(t, "st-images", [["file", "As a file"], ["key", "Leave it to the program"]], images, (v, cx) => this.change((q) => { q.paste_images = v; }, cx))),
        flip("st-guard", "paste_guard", true, "Ask before pasting several lines", "Only where each line would run as it arrives, as in Windows PowerShell and cmd."),
      ]))
      .child(this.group(t, "Movement", [
        this.row(t, "Animations", "Panels, cards and pop-ups ease into place, and loading shows as soft moving bars.",
          this.choice(t, "st-motion", [["system", "As my system"], ["full", "Always"], ["reduced", "Never"]], p.motion ?? "system", (v, cx) => this.change((q) => { if (v === "system") delete q.motion; else q.motion = v; }, cx))),
      ]))
      .when(window()?.platform === "windows", (el) => el.child(this.group(t, "From any program", [
        this.row(t, "A key that brings Zendr up", "Press it anywhere in Windows to show Zendr, and again to put it away.",
          this.choice(t, "st-summon", [[null, "Off"], ["ctrl-alt-z", "Ctrl+Alt+Z"], ["ctrl-`", "Ctrl+`"], ...(p.summon_key && !["ctrl-alt-z", "ctrl-`"].includes(p.summon_key) ? [[p.summon_key, p.summon_key]] : [])], p.summon_key ?? null, (v, cx) => this.change((q) => { if (v) q.summon_key = v; else delete q.summon_key; }, cx))),
      ], "Any other key: summon_key in settings.json, such as \"ctrl-alt-space\".")));
  }

  // One of a few: [value, label] pairs, the chosen one raised.
  choice(t, id, options, now, pick) {
    return h_flex()
      .p(3)
      .gap(2)
      .rounded(10)
      .bg(t.background)
      .children(
        options.map(([value, label]) =>
          div()
            .id(`${id}-${value}`)
            .px(11)
            .py(5)
            .rounded(8)
            .text_size(12.5)
            .font_medium()
            .cursor_pointer()
            .when(now === value, (el) => el.bg(t.solid).text_color(t.solid_foreground))
            .when(now !== value, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
            .on_click((_e, cx) => pick(value, cx))
            .child(label),
        ),
      );
  }

  // Changes settings.json's `notifications` (the app and the notification mods read it).
  changeNotes(edit, cx) {
    this.change((p) => {
      p.notifications = { ...(p.notifications ?? {}) };
      edit(p.notifications);
      setShared("notify.prefs.changed", Date.now());
    }, cx);
  }

  // Pop-up, sound and inbox, for each kind of notification.
  noteTable(t, n, soundsOn) {
    const col = (child) => div().w(64).flex_none().flex().justify_center().child(child);
    return v_flex()
      .w_full()
      .px(16)
      .child(
        h_flex()
          .w_full()
          .gap(12)
          .pb(8)
          .border_b(1)
          .border_color(t.border)
          .text_size(12)
          .text_color(t.dim)
          .child(div().flex_1().child("When"))
          .children(["Pop-up", "Sound", "Inbox"].map((l) => col(l))),
      )
      .children(
        NOTE_KINDS.map(([kind, title, about, hasSound]) => {
          const p = n[kind] ?? {};
          const flip = (what, on) => (_e, cx) => this.changeNotes((x) => (x[kind] = { ...(x[kind] ?? {}), [what]: !on }), cx);
          const cell = (what) => {
            const on = p[what] !== false;
            return col(this.toggle(t, `st-n-${kind}-${what}`, on, flip(what, on)));
          };
          return h_flex()
            .w_full()
            .gap(12)
            .py(10)
            .items_center()
            .border_b(1)
            .border_color(t.border)
            .child(
              v_flex()
                .flex_1()
                .min_w(0)
                .gap(3)
                .child(div().text_size(14).text_color(t.foreground).child(title))
                .child(div().text_size(12.5).line_height("18px").text_color(t.dim).child(about)),
            )
            .child(cell("popup"))
            .child(hasSound ? div().when(!soundsOn, (el) => el.opacity(0.4)).child(cell("sound")) : col(div().text_color(t.dim).child("—")))
            .child(cell("inbox"));
        }),
      );
  }

  // One alert's sound: Zendr's own, one of the others, or your file. Picking one plays it.
  soundRow(t, kind, title, sounds) {
    const now = sounds[kind] || null, own = now && !SOUNDS.some(([id]) => id === now);
    const pick = (value, cx) => {
      this.change((p) => { p.sounds = { ...(p.sounds ?? {}) }; if (value) p.sounds[kind] = value; else delete p.sounds[kind]; }, cx);
      playSound(value ?? (kind === "done" ? "done" : "blocked"));
    };
    const chip = (id, label, on, fn) => div().id(`st-snd-${kind}-${id}`).role("button").h(30).px(12).flex().items_center().rounded(15).border_1().cursor_pointer().text_size(12.5).font_medium()
      .bg(on ? t.accent + "2e" : "#00000000").border_color(on ? t.accent : t.input).text_color(on ? t.accent : t.foreground).when(!on, (el) => el.hover((s) => s.bg(t.hover))).on_click(fn).child(label);
    return v_flex().w_full().px(16).py(13).gap(10)
      .child(div().text_size(13.5).text_color(t.foreground).child(title))
      .child(h_flex().gap(7).flex_wrap()
        .children(SOUNDS.map(([id, label]) => chip(id ?? "zendr", label, id === now, (_e, cx) => pick(id, cx))))
        .child(chip("file", own ? now.split(/[\\/]/).pop() : "Your own…", Boolean(own), async (_e, cx) => {
          const files = await pickFiles({ prompt: "Use this sound", multiple: false });
          const file = files?.[0];
          if (!file) return;
          if (!/\.(mp3|wav)$/i.test(file)) { notify({ title: "Pick an MP3 or WAV file", level: "warning" }); return; }
          pick(file, cx);
        })));
  }

  alerts(t) {
    const sounds = this.person.sounds ?? {};
    const on = sounds.enabled !== false;
    const n = this.person.notifications ?? {};
    const quietUntil = n.quiet_until ?? 0;
    const quiet = quietUntil > Date.now();
    const quietNow = !quiet ? "off" : n.quiet_mode ?? (quietUntil >= FOREVER ? "always" : "hour");
    const setQuiet = (mode, cx) =>
      this.changeNotes((x) => {
        const now = new Date();
        const morning = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() >= 8 ? 1 : 0), 8).getTime();
        const until = { off: null, hour: Date.now() + 3600000, morning, always: FOREVER }[mode];
        if (until) Object.assign(x, { quiet_until: until, quiet_mode: mode });
        else { delete x.quiet_until; delete x.quiet_mode; }
      }, cx);
    return v_flex()
      .w_full()
      .child(this.heading(t, "What to tell you"))
      .child(this.noteTable(t, n, on))
      .child(
        this.row(
          t,
          "Do not disturb",
          quiet
            ? quietUntil >= FOREVER ? "On until you turn it off. Notifications still go to the inbox." : `On until ${clock(quietUntil)}. Notifications still go to the inbox.`
            : "Holds pop-ups and sounds. Notifications still go to the inbox.",
          this.choice(t, "st-n-quiet", [["off", "Off"], ["hour", "1 hour"], ["morning", "Until 8:00"], ["always", "Until I turn it off"]], quietNow, setQuiet),
        ),
      )
      .child(
        this.row(
          t,
          "A long command finished",
          "Tells you when a command in a terminal you aren't looking at ends, with how it went.",
          h_flex().gap(10).items_center()
            .when(n.command?.on !== false, (el) => el.child(this.choice(t, "st-n-after", [[10, "10 s"], [20, "20 s"], [60, "1 min"], [300, "5 min"]], n.command?.after ?? 20, (v, cx) => this.changeNotes((x) => (x.command = { ...(x.command ?? {}), after: v }), cx))))
            .child(this.toggle(t, "st-n-command", n.command?.on !== false, (_e, cx) => this.changeNotes((x) => (x.command = { ...(x.command ?? {}), on: n.command?.on === false }), cx))),
        ),
      )
      .child(div().h(18))
      .child(this.group(t, `${SYSTEM_NAME} notifications`, [
        this.row(t, "Send alerts there too", "An agent that needs you or finished, session messages, long commands and new versions. Click one to go to it.",
          this.choice(t, "st-n-system", [["away", "When Zendr isn't in front"], ["always", "Always"], ["off", "Off"]], n.system ?? "away", (v, cx) => this.changeNotes((x) => { if (v === "away") delete x.system; else x.system = v; }, cx))),
        this.row(t, "On your phone", "The Android app sends them as Android notifications. Turn on Alert me in it.", this.button(t, "st-n-phone", "Set up", (_e, cx) => this.go("phone", cx))),
      ]))
      .child(div().h(18))
      .child(this.heading(t, "Pop-ups"))
      .child(
        this.row(
          t,
          "Show each pop-up for",
          "Errors and warnings stay a little longer. Click a pop-up to go to where it came from.",
          this.choice(t, "st-n-secs", [[3, "3 s"], [5, "5 s"], [8, "8 s"], [15, "15 s"], [0, "Until clicked"]], n.toast_seconds ?? 5, (v, cx) => this.changeNotes((x) => (x.toast_seconds = v), cx)),
        ),
      )
      .child(
        this.row(
          t,
          "Try it",
          "Shows a pop-up the way notifications look now.",
          this.button(t, "st-n-test", "Send a test", () => notify({ title: "This is a notification", body: "Click it to go to where it came from.", level: "info", kind: "other" })),
        ),
      )
      .child(div().h(18))
      .child(this.heading(t, "Inbox"))
      .child(
        this.row(
          t,
          "Bell badge",
          "What the bell in the tab bar shows while some notifications are unread.",
          this.choice(t, "st-n-badge", [["count", "Number"], ["dot", "Dot"], ["off", "Nothing"]], n.badge ?? "count", (v, cx) => this.changeNotes((x) => (x.badge = v), cx)),
        ),
      )
      .child(
        this.row(
          t,
          "Mark read when you go there",
          "Opening the agent a notification is about marks it read.",
          this.toggle(t, "st-n-visit", n.read_on_visit !== false, (_e, cx) => this.changeNotes((x) => (x.read_on_visit = n.read_on_visit === false), cx)),
        ),
      )
      .child(
        this.row(
          t,
          "Keep",
          "The newest notifications the inbox keeps.",
          this.choice(t, "st-n-keep", [[50, "50"], [200, "200"], [500, "500"]], n.keep ?? 200, (v, cx) => this.changeNotes((x) => (x.keep = v), cx)),
        ),
      )
      .child(this.row(t, "Clear the inbox", "Removes every notification in it now.", this.button(t, "st-n-clear", "Clear", () => setShared("inbox.log", []))))
      .child(div().h(18))
      .child(this.heading(t, "Highlights"))
      .child(
        this.row(
          t,
          "Ring panes that need you",
          "A coloured edge on a terminal whose agent needs you or just finished.",
          this.toggle(t, "st-n-rings", n.rings !== false, (_e, cx) => this.changeNotes((x) => (x.rings = n.rings === false), cx)),
        ),
      )
      .child(
        this.row(
          t,
          "Latest notification under each space",
          "In the sidebar, below the space's name.",
          this.toggle(t, "st-n-sidebar", n.sidebar_note !== false, (_e, cx) => this.changeNotes((x) => (x.sidebar_note = n.sidebar_note === false), cx)),
        ),
      )
      .child(div().h(18))
      .child(this.group(t, "Sounds", [
        this.row(
          t,
          "Play sounds",
          "Turn off every sound at once. The Sound column above picks them one by one.",
          this.toggle(t, "st-sounds", on, (_e, cx) => this.change((p) => (p.sounds = { ...(p.sounds ?? {}), enabled: !on }), cx)),
        ),
        this.soundRow(t, "blocked", "When an agent needs you", sounds),
        this.soundRow(t, "done", "When an agent finishes", sounds),
        this.row(t, "Volume", null, this.choice(t, "st-volume", [[0.25, "Low"], [0.5, "Medium"], [1, "Full"]], sounds.volume ?? 1, (v, cx) => {
          this.change((p) => { p.sounds = { ...(p.sounds ?? {}), volume: v }; if (v === 1) delete p.sounds.volume; }, cx);
          cx.timer.after(350, () => playSound("done"));
        })),
      ]));
  }

  // Updates --------------------------------------------------------------

  updates(t) {
    const u = updates();
    const a = u.app;
    const c = u.core;
    const checks = !u.off_because && u.checks !== false;
    const at = (secs) => {
      const d = new Date(secs * 1000);
      return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    };
    const asked = this.asked && Date.now() - this.asked < 3000;
    const current = !a.ready && !a.available && !c.ready;
    const result = u.checking ? null : u.checked
      ? `${current ? `${asked ? "✓ " : ""}Up to date. ` : ""}Checked at ${at(u.checked)}.`
      : u.check_failed
        ? "No successful check. Check your connection and try again."
        : u.mode === "off" ? "Automatic checks are off." : "Checks for updates every hour.";
    const check = u.checking
      ? div().px(12).py(5).text_size(13).text_color(t.dim).child("Checking…")
      : this.button(t, "st-check-updates", "Check now", (_e, cx) => {
          this.asked = Date.now();
          run("app.check_updates");
          cx.notify();
        });
    const primary = (id, label, f) =>
      div().id(id).px(12).py(5).rounded(7).cursor_pointer().bg(t.accent).text_color(t.accent_foreground).text_size(13).font_semibold().hover((s) => s.opacity(0.9)).on_click(f).child(label);
    const disabled = "Updates are turned off by HERDR_APP_NO_UPDATE.";
    const ready = !u.off_because && a.updates && a.ready;
    const staged = !ready ? null : u.mode === "auto"
      ? `${ready} is ready. It installs when you quit or restart.`
      : `${ready} is ready. Restart to install it.`;
    let app;
    if (u.off_because) {
      app = [disabled, null];
    } else if (!a.updates) {
      app = ["This copy was built from source, so it doesn't update itself.", null];
    } else if (a.downloading) {
      app = [a.available ? `Downloading ${a.available}…` : "Downloading…", null];
    } else if (a.available || a.error) {
      app = [
        a.error ? `The last update didn't work. ${a.error}` : `${a.available} is available.`,
        a.available ? a.installs === false ? this.link(t, "st-app-page", "Get it", a.page) : primary("st-app-download", a.error ? "Try again" : "Download", () => run("app.download_update")) : null,
      ];
    } else {
      app = [null, null];
    }
    const core = u.off_because
      ? ["In-app core updates are off.", null]
      : c.managed
        ? [`Managed by ${c.managed}.${c.ready ? ` ${c.ready} is available.` : ""}`, null]
        : c.updating
          ? ["Updating… your terminals keep running.", null]
          : c.error
            ? [`The update failed: ${c.error}`, primary("st-core-retry", "Try again", () => run("app.update_core"))]
            : c.ready
              ? [`${c.ready} is available. Your terminals keep running through the update.`, primary("st-core-update", "Update herdr-core", () => run("app.update_core"))]
              : checks
                ? [null, null]
                : [null, null];

    const descriptions = {
      auto: "Checks hourly, downloads a new version and installs it when you quit or restart.",
      notify: "Checks hourly. You choose when to download and restart.",
      off: "Checks only when you choose Check now.",
    };
    return v_flex().w_full().gap(26)
      .when(checks, (el) => el.child(this.group(t, "Update mode", [
        this.row(t, "App updates", descriptions[u.mode], this.segmented(t, "st-updates", [
          ["auto", "Automatic"], ["notify", "Notify only"], ["off", "Off"],
        ], u.mode, (value, cx) => this.change((p) => {
          if (value === "auto") delete p.updates;
          else p.updates = value;
        }, cx))),
        this.row(t, "Check for updates", result, check),
      ])))
      .child(this.group(t, "Zendr", [
        this.row(t, `Zendr ${a.version}`, [app[0], staged].filter(Boolean).join(" "), h_flex().max_w_full().flex_wrap().gap(8)
          .child(this.button(t, "st-whats-new", "What's new", () => { this.leave(); run("app.whats_new"); }))
          .when(Boolean(app[1]), (el) => el.child(app[1]))
          .when(Boolean(ready), (el) => el.child(primary("st-app-update", "Restart to update", () => run("app.update"))))),
      ]))
      .child(this.group(t, "herdr-core", [
        this.row(t, `herdr-core ${c.version ?? ""}`, core[0], core[1] ?? div()),
      ], "The part that keeps your terminals running. Each version of Zendr brings its own."));
  }


  // Privacy --------------------------------------------------------------

  // A report as it goes out, one line per line of JSON.
  report(t, id, title, about, report) {
    const lines = JSON.stringify(report, null, 2).split("\n");
    return v_flex()
      .w_full()
      .px(16)
      .py(12)
      .gap(4)
      .child(div().text_size(13.5).text_color(t.foreground).child(title))
      .when(Boolean(about), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.muted).child(about)))
      .child(
        v_flex()
          .id(id)
          .mt(4)
          .w_full()
          .min_w(0)
          .p(10)
          .rounded(8)
          .border_1()
          .border_color(t.border)
          .bg(t.background)
          .children(lines.map((l) => div().font_family(DEFAULT_FONT).text_size(12).line_height("17px").text_color(t.muted).child(l || " "))),
      );
  }

  privacy(t) {
    const s = telemetry();
    const on = s ? s.setting : this.person.telemetry !== false;
    const at = (secs) => new Date(secs * 1000).toLocaleString();
    const why = s?.off_because ? `Off for now: ${s.off_because} is set where Zendr started.` : null;
    const rows = [
      this.row(
          t,
          "Share anonymous usage data",
          why ?? "Once a day: which agents and features you use, how many spaces and tabs, your system and Zendr's version. Never what's in your terminals, never names of files, folders or projects.",
          this.toggle(t, "st-telemetry", on, (_e, cx) =>
            this.change((p) => {
              if (on) p.telemetry = false;
              else delete p.telemetry;
            }, cx),
          ),
      ),
      this.row(
          t,
          "What we send",
          s && !s.sends ? "This build never sends: it's built from source. You can still see what a release would send." : "Exactly what leaves your computer, word for word.",
          this.button(t, "st-telemetry-show", this.showData ? "Hide" : "Show", (_e, cx) => {
            this.showData = !this.showData;
            cx.notify();
          }),
      ),
    ];
    if (!this.showData) return this.group(t, "Usage data", rows);
    if (!s?.enabled) return this.group(t, "Usage data", rows, "Nothing is collected or sent while it's off.");
    rows.push(...s.queued.map((r, i) => this.report(t, `st-tq-${i}`, `Waiting to send: ${r.day}`, "Sent as is, soon.", r)));
    if (s.draft) rows.push(this.report(t, "st-td", "Today so far", "A draft: it changes until the day ends (UTC), then goes out once.", s.draft));
    if (s.last_sent) rows.push(this.report(t, "st-tl", `Last sent: ${s.last_sent.report.day}`, `Sent ${at(s.last_sent.at)}.`, s.last_sent.report));
    return this.group(t, "Usage data", rows);
  }

  // ----------------------------------------------------------------------

  go(id, cx) {
    this.section = id;
    this.picking = null;
    this.machineEdit = null;
    const load = { machines: "loadMachines", claude: "loadClaude", "claude-tools": "loadAddons", addons: "loadAddons" }[id];
    if (load) cx.spawn(async (cx) => { await this[load](); cx.notify(); });
    if (id === "phone") this.loadPhone();
    if (id === "connect") this.loadConnect(cx);
    cx.notify();
  }

  render(cx) {
    const t = theme();
    // `app.settings` with a section, while this is open.
    const asked = shared("settings.goto");
    if (asked?.at && asked.at !== this.went) {
      this.went = asked.at;
      if (SECTIONS.some((s) => s.id === asked.section)) cx.timer.after(1, (cx) => this.go(asked.section, cx));
    }
    const u = updates();
    const waiting = Boolean(u.app.ready || (u.app.available && !(u.mode === "auto" && u.app.downloading)) || (u.core.ready && !u.core.managed));
    const viewport = globalThis.window.viewport_size();
    const zoom = settings().zoom;
    const compact = viewport.width / zoom < 700;
    // Over the whole window (`app.settings {full}`), beside the tabs of the screen it came from.
    const full = Boolean(props()?.full), tabs = props()?.tabs ?? [];
    const nav = v_flex()
      .min_h_full()
      .p(12)
      .gap(3)
      .when(!full, (el) => el.child(div().px(10).pt(6).pb(14).text_size(20).font_bold().text_color(t.foreground).child("Settings")))
      .children(
        SECTIONS.map((s) => {
          const on = s.id === this.section;
          return h_flex()
            .id(`st-s-${s.id}`)
            .gap(10)
            .px(11)
            .h(36)
            .items_center()
            .rounded(10)
            .cursor_pointer()
            .bg(on ? t.selected : "#00000000")
            .when(!on, (el) => el.hover((st) => st.bg(t.hover)))
            .on_click((_e, cx) => { this.handle.focus(); this.go(s.id, cx); })
            .child(svg(I(s.icon)).size(16).text_color(on ? t.foreground : t.dim))
            .child(div().flex_1().text_size(13.5).when(on, (el) => el.font_semibold()).text_color(on ? t.foreground : t.muted).child(s.title))
            .when(s.id === "updates" && waiting, (el) => el.child(div().w(7).h(7).rounded(4).bg(t.accent)));
        }),
      );
    const pages = h_flex()
      .w_full()
      .when(full, (el) => el.flex_1())
      .when(!full, (el) => el.h(Math.max(1, Math.min(720, viewport.height * 0.85 / zoom - 2))))
      .min_h(0)
      .items_start()
      .child(div()
        .flex_none()
        .w(compact ? 148 : full ? 236 : 204)
        .h_full()
        .min_h(0)
        .when(full, (el) => el.p(1).rounded(16).border_1().border_color(t.border).bg(t.popover))
        .child(div()
        .id("st-nav")
        .size_full()
        .min_h(0)
        .overflow_y_scrollbar()
        .child(nav.child(div().flex_1()).child(
          this.button(t, "st-feedback", "Send feedback", () => { this.leave(); run("app.feedback"); }).whitespace_nowrap(),
        ))))
      .child(
        // A bar that always shows: the pages are taller than the dialog and
        // people should see that they scroll.
        div()
          .relative()
          .flex_1()
          .min_w(0)
          .h_full()
          .when(full, (el) => el.rounded(16).border_1().border_color(t.border).bg(t.popover))
          .child(
            div()
              .id("st-body")
              .size_full()
              .overflow_y_scroll()
              // Padding inside, not on the scroll area: there it counts as
              // content and a page that fits still shows a bar.
              .child(
                div()
                  .px(compact ? 14 : 28)
                  .py(compact ? 16 : 22)
                  .when(full, (el) => el.w_full().max_w(1040).mx_auto())
                  .child(div().pb(16).text_size(20).font_bold().text_color(t.foreground).child(SECTIONS.find((s) => s.id === this.section)?.title ?? ""))
                  .child(
                    this.section === "look"
                      ? this.look(t, cx)
                      : this.section === "terminal"
                        ? this.terminalPage(t)
                      : this.section === "keyboard"
                        ? this.keyboard(t)
                      : this.section === "machines"
                        ? this.machines(t)
                      : this.section === "features"
                        ? this.features(t)
                      : this.section === "claude"
                        ? this.claudeMods(t)
                      : this.section === "claude-tools"
                        ? this.addonsPage(t, "claude")
                      : this.section === "addons"
                        ? this.addonsPage(t, "general")
                      : this.section === "phone"
                        ? this.phonePage(t)
                      : this.section === "alerts"
                        ? this.alerts(t)
                      : this.section === "connect"
                        ? this.connectPage(t)
                      : this.section === "start"
                        ? this.startup(t)
                      : this.section === "about"
                        ? this.about(t)
                        : this.section === "privacy"
                          ? this.privacy(t)
                          : this.updates(t),
                  ),
              ),
          )
          .child(Scrollbar.vertical("st-body").mode("always").absolute().inset_0()),
      );
    return (full ? v_flex().size_full().bg(t.canvas).text_color(t.foreground).px(compact ? 14 : 28).pt(20).pb(compact ? 14 : 28).gap(22)
      .enter("opacity", { duration: 180 })
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().flex_none().child(h_flex().id("st-close").role("button").size(38).ml(-8).items_center().justify_center().rounded(12).cursor_pointer().tooltip("Close (Esc)")
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.leave()).child(svg("mods/workspace-chrome/x.svg").size(24))))
      .child(h_flex().flex_none().items_end().gap(compact ? 20 : 40).text_size(compact ? 20 : 26).font_bold()
        .children(tabs.map((tab) => div().id(`st-tab-${tab.id}`).role("tab").aria_selected(false).flex_none().cursor_pointer().text_color(t.dim + "b0").hover((s) => s.text_color(t.muted))
          .on_click(() => this.leave(tab.id)).child(tab.label)))
        .child(div().id("st-tab").role("tab").aria_selected(true).flex_none().child("Settings")))
      .child(pages.gap(compact ? 10 : 20))
      : pages)
      .id("settings")
      .track_focus(this.handle)
      .when(Boolean(this.picking), (el) => el.on_action("overlay.close", (_e, cx) => {
        this.picking = null;
        this.handle.focus();
        cx.stop_propagation();
        cx.notify();
      }))
      .on_key_down((e, cx) => {
        const k = e.key;
        if (this.machineEdit) {
          if (k === "escape") this.machineEdit = null;
          else return;
          this.handle.focus();
          cx.stop_propagation();
          cx.notify();
          return;
        }
        if (k === "escape") {
          if (this.picking) this.picking = null;
          else return this.leave();
          this.handle.focus();
        } else return;
        cx.stop_propagation();
        cx.notify();
      });
  }
}

Object.assign(Settings.prototype, addonMethods, galleryMethods, phoneMethods, aboutMethods, startupMethods, connectMethods);
