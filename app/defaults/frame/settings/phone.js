// Settings → Phone: pair the Zendr app on a phone, or a browser on another computer, with this
// computer (src/remote.rs, src/anywhere.rs), and open other computers from here.
// remote.pair turns the server on and makes the pairing link and its QR code, which only this mod
// reads (phonePairing()); remote.status puts its state in shared "remote.status".

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, run, shared, phonePairing, window } from "herdr";

// The link, on the clipboard: PowerShell on Windows, pbcopy on macOS, wl-copy or xclip on Linux.
function copyText(text) {
  const p = window()?.platform;
  if (p === "windows") return exec("powershell", ["-NoProfile", "-Command", "Set-Clipboard -Value $args[0]", text], { timeout: 10000 });
  if (p === "macos") return exec("sh", ["-c", 'printf %s "$1" | pbcopy', "sh", text], { timeout: 10000 });
  return exec("sh", ["-c", 'printf %s "$1" | (wl-copy 2>/dev/null || xclip -selection clipboard)', "sh", text], { timeout: 10000 });
}

export const phoneMethods = {
  loadPhone() {
    run("remote.status");
  },

  phoneInit(cx) {
    this.joinInput = InputState.new({ placeholder: "zendr://pair?…" });
    this.joinInput.on("submit", (_e, cx) => this.join(cx));
    // The connection's state moves by itself while the page is open.
    cx.timer.every(3000, () => { if (this.section === "phone") run("remote.status"); });
  },

  join(cx) {
    const link = this.joinInput.value().trim();
    if (!link) return;
    run("remote.open", { link });
    this.joinInput.set_value("");
    cx.notify();
  },

  // The QR code: one square per module, with the quiet zone the scanners want.
  phoneQr(rows) {
    const n = rows.length, cell = n > 61 ? 3 : n > 45 ? 4 : 5;
    return v_flex().flex_none().p(cell * 4).bg("#ffffff").rounded(14)
      .children(rows.map((row, y) => h_flex().flex_none()
        .children([...row].map((bit, x) => div().id(`qr-${y}-${x}`).size(cell).flex_none().bg(bit === "1" ? "#000000" : "#ffffff")))));
  },

  phonePage(t) {
    const status = shared("remote.status") ?? {}, others = shared("remote.computers") ?? [], problem = shared("remote.problem");
    const pairing = status.enabled ? phonePairing() : null, hosts = pairing?.hosts ?? [];
    const copy = (what, text) => { copyText(text); this.copied = what; };
    const step = (n, title, body) => h_flex().w_full().px(16).py(13).gap(13).items_center()
      .child(div().size(28).flex_none().rounded(14).bg(t.accent + "2e").flex().items_center().justify_center().text_size(13).font_bold().text_color(t.accent).child(String(n)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(13.5).text_color(t.foreground).child(title))
        .child(div().text_size(12).line_height("17px").text_color(t.muted).child(body)));
    const tones = { on: [t.done, "Ready from anywhere"], connecting: [t.working, "Connecting…"], off: [t.dim, status.enabled ? "Only on your own networks" : "Off"] };
    const [tone, word] = tones[status.enabled ? status.anywhere ?? "off" : "off"] ?? tones.off;

    return v_flex().w_full().gap(26)
      .child(h_flex().w_full().p(18).gap(14).items_center().flex_wrap().rounded(16).border_1().border_color(t.border).bg(t.raised)
        .child(div().size(44).flex_none().rounded(13).bg(t.accent + "2e").flex().items_center().justify_center().child(svg("frame/settings/phone.svg").size(22).text_color(t.accent)))
        .child(v_flex().flex_1().min_w(200).gap(3)
          .child(div().text_size(15.5).font_semibold().text_color(t.foreground).child("Your sessions, on your other devices"))
          .child(div().text_size(12.5).line_height("18px").text_color(t.muted).child("Watch your agents, answer them and type to them from your phone or another computer, over any internet connection. No VPN and no account.")))
        .child(h_flex().gap(7).items_center().text_size(12.5).font_medium().text_color(tone).child(div().size(8).rounded(4).bg(tone)).child(word))
        .child(!status.enabled ? this.mainButton(t, "phone-on", "Turn on", () => run("remote.pair")) : this.button(t, "phone-off", "Turn off", () => run("remote.stop"))))
      .when(!pairing, (el) => el.child(this.group(t, "Add your phone", [
        step(1, "Install the Zendr app", "Zendr-<version>-android.apk from the GitHub releases. Android asks once to allow it."),
        step(2, status.enabled ? "Show the pairing code" : "Turn this on", "A QR code shows here."),
        step(3, "Scan it in the app", "Add computer, then Scan the code. The six letters should match on both."),
      ])).when(Boolean(status.enabled), (el) => el.child(h_flex().child(this.mainButton(t, "phone-show", "Show pairing code", () => run("remote.pair"))))))
      .when(Boolean(pairing), (el) => el.child(v_flex().w_full().child(this.heading(t, "Scan this in the Zendr app"))
        .child(h_flex().w_full().p(18).gap(22).items_start().flex_wrap().rounded(16).border_1().border_color(t.border).bg(t.raised)
          .child(this.phoneQr(pairing.qr ?? []))
          .child(v_flex().flex_1().min_w(210).gap(14)
            .child(v_flex().gap(1)
              .child(div().text_size(12).text_color(t.muted).child("Both screens should show"))
              .child(div().text_size(28).font_bold().text_color(t.foreground).child(pairing.code ?? "")))
            .child(div().text_size(12.5).line_height("18px").text_color(t.muted).child("Treat this code like a password: whoever has it can use your terminals."))
            .child(h_flex().gap(8).flex_wrap()
              .child(this.button(t, "phone-copy", this.copied === "link" ? "Copied" : "Copy link", (_e, cx) => { copy("link", pairing.link); cx.notify(); }))
              .child(this.button(t, "phone-hide", "New code", () => run("remote.pair", { reset: true }))))
            .child(div().text_size(12).line_height("17px").text_color(t.dim).child("Copy link is for another computer: paste it there under Open another computer. New code unpairs every device."))))))
      .when(Boolean(pairing), (el) => el.child(this.group(t, "How devices reach this computer", [
        this.row(t, "From anywhere", "Any internet connection, encrypted from end to end. Devices meet through a public relay, which can't read anything, and connect directly when they can.",
          this.toggle(t, "phone-anywhere", pairing.anywhere !== false, () => run("remote.pair", { anywhere: pairing.anywhere === false }))),
        this.row(t, "On this network", "Without the internet, on the same Wi-Fi. This network doesn't encrypt it, so only at home or somewhere you trust.",
          this.toggle(t, "phone-lan", Boolean(pairing.lan), () => run("remote.pair", { lan: !pairing.lan }))),
        this.row(t, "Tailscale", pairing.tailscale?.online ? `Also at ${hosts.find((h) => h.includes(".ts.net")) ?? hosts[0] ?? "your tailnet"}.` : "Not needed. Used as well when it's on.", div().text_size(12.5).text_color(pairing.tailscale?.online ? t.done : t.dim).child(pairing.tailscale?.online ? "On" : "Off")),
        ...(pairing.pages?.length ? [this.row(t, "In a browser", "A tablet or an iPhone on the same network (or your Tailscale) can open this page. The address holds your code.",
          this.button(t, "phone-page", this.copied === "page" ? "Copied" : "Copy address", (_e, cx) => { copy("page", pairing.pages[pairing.pages.length - 1]); cx.notify(); }))] : []),
      ])))
      .child(this.group(t, "Open another computer", [
        ...others.map((c) => this.row(t, c.name, "Opens its sessions in your browser.", h_flex().gap(8)
          .child(this.button(t, `pc-open-${c.id}`, "Open", () => run("remote.open", { id: c.id })))
          .child(this.button(t, `pc-forget-${c.id}`, "Forget", () => run("remote.open", { forget: c.id }))))),
        v_flex().w_full().px(16).py(13).gap(10)
          .child(v_flex().gap(3).child(div().text_size(13.5).text_color(t.foreground).child("Add a computer"))
            .child(div().text_size(12).line_height("17px").text_color(t.muted).child("On the other computer, open Settings, Phone, and press Copy link. Paste it here.")))
          .child(h_flex().gap(8).items_center()
            .child(h_flex().flex_1().min_w(0).h(38).px(12).items_center().rounded(10).bg(t.canvas).border_1().border_color(t.border).child(Input.new(this.joinInput).flex_1().min_w(0).h_full().text_size(13).text_color(t.foreground)))
            .child(this.mainButton(t, "pc-join", "Open", (_e, cx) => this.join(cx))))
          .when(Boolean(problem), (el) => el.child(div().text_size(12).text_color(t.blocked).child(String(problem)))),
      ]));
  },
};
