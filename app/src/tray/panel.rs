//! The panel a click on the tray icon opens: what's running and since when, a line to the
//! coordinator, and the way back in or out. It goes away when you click anywhere else.

use super::{State, Task, ago, just_closed, now};
use crate::mods::{self, Request};
use crate::settings::{self, color as c, z};
use gpui::prelude::FluentBuilder as _;
use gpui::*;
use gpui_base::input::{Input, InputEditorStyle, InputEvent, InputState};
use serde_json::{Value, json};
use std::cell::{Cell, RefCell};
use std::time::{Duration, Instant};

/// The card, and the room round it for its shadow, at zoom 1.
const WIDTH: f32 = 372.0;
const EDGE: f32 = 14.0;
const HEIGHT: f32 = 580.0;
/// Rows before the list scrolls.
const ROWS: f32 = 5.0;
const ROW: f32 = 54.0;

const SPINNER: &[u8] = include_bytes!("../../defaults/mods/workspace-chrome/spinner.svg");
const TERMINAL: &[u8] = include_bytes!("../../defaults/mods/workspace-chrome/terminal.svg");
const SEND: &[u8] = br#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>"#;
const CHECK: &[u8] = br#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 10 17.5 19.5 7"/></svg>"#;

thread_local! {
    static OPEN: RefCell<Option<WindowHandle<Panel>>> = const { RefCell::new(None) };
    static CLOSED: Cell<Option<Instant>> = const { Cell::new(None) };
}

fn run(name: &str, args: Value) {
    mods::request(Request::Run { name: name.to_owned(), args });
}

/// Draws it again, if it's open: something changed.
pub fn refresh(cx: &mut App) {
    if let Some(w) = OPEN.with_borrow(|o| *o) {
        // Its own click may have led here.
        cx.defer(move |cx| {
            let _ = w.update(cx, |_, _, cx| cx.notify());
        });
    }
}

/// Opens it by the icon (`at`: the icon's place, in the screen's own pixels), or closes it.
pub fn toggle(at: Option<Bounds<Pixels>>, cx: &mut App) {
    if let Some(w) = OPEN.take() {
        if w.update(cx, |_, window, _| window.remove_window()).is_ok() {
            return;
        }
    }
    if just_closed(CLOSED.take()) {
        return;
    }
    let Some(display) = cx.primary_display() else { return };
    let (bounds, up) = place(at, display.visible_bounds(), size(z(WIDTH + 2.0 * EDGE), z(HEIGHT)));
    let options = WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(bounds)),
        display_id: Some(display.id()),
        titlebar: None,
        kind: WindowKind::PopUp,
        is_movable: false,
        is_resizable: false,
        is_minimizable: false,
        window_background: WindowBackgroundAppearance::Transparent,
        ..Default::default()
    };
    match cx.open_window(options, |window, cx| {
        #[cfg(windows)]
        plain(window);
        cx.new(|cx| Panel::new(up, window, cx))
    }) {
        Ok(w) => {
            let _ = w.update(cx, |_, window, _| window.activate_window());
            OPEN.set(Some(w));
        }
        Err(e) => tracing::warn!("tray panel: {e:#}"),
    }
}

/// Windows draws a line and a shadow round every window; round this see-through one they'd
/// frame empty space.
#[cfg(windows)]
fn plain(window: &Window) {
    use windows_sys::Win32::Graphics::Dwm::{DWMNCRP_DISABLED, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE, DWMWA_NCRENDERING_POLICY, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND, DwmSetWindowAttribute};
    let Some(hwnd) = crate::window::titlebar::hwnd(window) else { return };
    for (what, value) in [
        (DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE),
        (DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND as u32),
        (DWMWA_NCRENDERING_POLICY, DWMNCRP_DISABLED as u32),
    ] {
        // SAFETY: a live window's handle, and a u32 as large as the size given.
        unsafe { DwmSetWindowAttribute(hwnd as _, what as u32, std::ptr::from_ref(&value).cast(), 4) };
    }
}

/// Over the icon, or under it when the icon is at the top (macOS, or a taskbar moved there);
/// always inside the screen. True: over it.
fn place(icon: Option<Bounds<Pixels>>, screen: Bounds<Pixels>, want: Size<Pixels>) -> (Bounds<Pixels>, bool) {
    let want = size(want.width.min(screen.size.width), want.height.min(screen.size.height));
    let icon = icon.unwrap_or_else(|| Bounds::new(point(screen.right() - px(80.0), screen.bottom()), size(px(16.0), px(16.0))));
    let up = icon.center().y > screen.center().y;
    let x = (icon.center().x - want.width / 2.0).min(screen.right() - want.width).max(screen.left());
    let y = if up { icon.top().min(screen.bottom()) - want.height } else { icon.bottom().max(screen.top()) };
    (Bounds::new(point(x, y.min(screen.bottom() - want.height).max(screen.top())), want), up)
}

pub struct Panel {
    /// It opens over the icon: the card sits at the bottom of the window.
    up: bool,
    input: Entity<InputState>,
    /// What became of the last message: sent, or why not.
    said: Option<Result<(), String>>,
    sending: bool,
    /// Asking whether to close with things running.
    asking: bool,
    focus: FocusHandle,
    was_active: bool,
    _subs: Vec<Subscription>,
}

impl Panel {
    fn new(up: bool, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let input = cx.new(|cx| InputState::new(window, cx).placeholder("Message the coordinator\u{2026}"));
        input.update(cx, |s, _| {
            s.set_editor_style(InputEditorStyle {
                foreground: c("foreground"),
                muted_foreground: c("dim"),
                background: transparent_black(),
                border: transparent_black(),
                selection: c("selection"),
                caret: c("foreground"),
                ..InputEditorStyle::default()
            })
        });
        let typed = cx.subscribe_in(&input, window, |this, _, event: &InputEvent, window, cx| match event {
            InputEvent::PressEnter { .. } => this.send(window, cx),
            InputEvent::Change => {
                this.said = None;
                cx.notify();
            }
            _ => {}
        });
        let left = cx.observe_window_activation(window, |this, window, _| {
            if window.is_window_active() {
                this.was_active = true;
            } else if this.was_active {
                CLOSED.set(Some(Instant::now()));
                OPEN.set(None);
                window.remove_window();
            }
        });
        // "Working for 3 min" moves on.
        cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(Duration::from_secs(1)).await;
                if this.update(cx, |_, cx| cx.notify()).is_err() {
                    break;
                }
            }
        })
        .detach();
        let focus = cx.focus_handle();
        focus.focus(window, cx);
        Panel { up, input, said: None, sending: false, asking: false, focus, was_active: false, _subs: vec![typed, left] }
    }

    fn close(window: &mut Window) {
        OPEN.set(None);
        window.remove_window();
    }

    /// The message goes into the coordinator's terminal, as if typed there.
    fn send(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let text = self.input.read(cx).value().trim().to_owned();
        let (Some(to), false, false) = (now().coordinator, text.is_empty(), self.sending) else { return };
        self.sending = true;
        cx.notify();
        cx.spawn_in(window, async move |this, cx| {
            let sent = cx.background_executor().spawn(async move { crate::remote::hc(&["send", "--json", "--", &to, &text]) }).await;
            let _ = this.update_in(cx, |this, window, cx| {
                this.sending = false;
                this.said = Some(if sent.0 == 200 {
                    this.input.update(cx, |i, cx| i.set_value("", window, cx));
                    Ok(())
                } else {
                    Err("It's waiting for an answer. Open Zendr and give that first.".into())
                });
                cx.notify();
            });
        })
        .detach();
    }

    fn row(&self, i: usize, t: &Task, at: u64) -> AnyElement {
        let (hue, word) = match t.state {
            State::Working => (c("accent"), "Working"),
            State::Running => (c("done"), "Running"),
            State::Waiting => (c("blocked"), "Needs you"),
        };
        let since = t.since.map(|s| format!("{word} \u{b7} {}", ago(s, at))).unwrap_or_else(|| word.into());
        let mark = match t.state {
            State::Working => svg().data(SPINNER).size(z(15.0)).text_color(hue)
                .with_animation(("tray-turn", i), Animation::new(Duration::from_millis(900)).repeat(), |s, t| s.with_transformation(Transformation::rotate(percentage(t))))
                .into_any_element(),
            State::Running => svg().data(TERMINAL).size(z(15.0)).text_color(hue).into_any_element(),
            State::Waiting => div().size(z(9.0)).rounded_full().bg(hue)
                .with_animation(("tray-waits", i), Animation::new(Duration::from_millis(1300)).repeat().with_easing(pulsating_between(0.35, 1.0)), |d, t| d.opacity(t))
                .into_any_element(),
        };
        let terminal = t.terminal.clone();
        div().id(("tray-task", i)).h(z(ROW)).flex_none().px(z(10.0)).flex().items_center().gap(z(11.0)).rounded(z(10.0)).cursor_pointer()
            .hover(|s| s.bg(c("hover")))
            .on_click(cx_run(move |window| {
                run("app.front", json!({}));
                run("pane.focus", json!({ "terminal": terminal }));
                Self::close(window);
            }))
            .child(div().size(z(32.0)).flex_none().rounded(z(9.0)).bg(hue.opacity(0.16)).flex().items_center().justify_center().child(mark))
            .child(
                div().flex_1().min_w_0().flex().flex_col().gap(z(2.0))
                    .child(div().truncate().text_size(z(13.5)).font_weight(FontWeight::SEMIBOLD).text_color(c("foreground")).child(t.title.clone()))
                    .child(div().truncate().text_size(z(12.0)).text_color(c("muted")).child(if t.detail.is_empty() { t.place.clone() } else { t.detail.clone() })),
            )
            .child(div().flex_none().text_size(z(11.5)).font_weight(FontWeight::MEDIUM).text_color(hue).child(since))
            .with_animation(("tray-row", i), Animation::new(Duration::from_millis(180 + 35 * i.min(6) as u64)).with_easing(ease_out_quint()), |d, t| d.opacity(t).mt(z(8.0 * (1.0 - t))))
            .into_any_element()
    }

    fn composer(&self, coordinator: bool, focused: bool, cx: &mut Context<Self>) -> Div {
        let well = div().h(z(42.0)).px(z(12.0)).flex().items_center().gap(z(8.0)).rounded(z(11.0)).bg(c("background")).border_1();
        if !coordinator {
            return well.border_color(c("border"))
                .child(div().flex_1().min_w_0().truncate().text_size(z(12.5)).text_color(c("muted")).child("The coordinator isn't running"))
                .child(
                    div().id("tray-start").flex_none().px(z(11.0)).py(z(5.0)).rounded(z(8.0)).cursor_pointer().text_size(z(12.0)).font_weight(FontWeight::SEMIBOLD)
                        .bg(c("accent").opacity(0.18)).text_color(c("accent")).hover(|s| s.bg(c("accent").opacity(0.28)))
                        .on_click(cx_run(|_| run("review-tabs.coordinator", json!({}))))
                        .child("Start it"),
                );
        }
        let ready = !self.input.read(cx).value().trim().is_empty() && !self.sending;
        well.border_color(if focused { c("accent") } else { c("border") })
            .text_size(z(13.0)).text_color(c("foreground"))
            .child(div().flex_1().min_w_0().h_full().child(Input::new(&self.input)))
            .child(
                div().id("tray-send").size(z(28.0)).flex_none().rounded(z(8.0)).flex().items_center().justify_center()
                    .bg(if ready { c("accent") } else { c("raised") })
                    .when(ready, |d| d.cursor_pointer().hover(|s| s.opacity(0.88)).on_click(cx.listener(|this, _, window, cx| this.send(window, cx))))
                    .child(svg().data(SEND).size(z(15.0)).text_color(if ready { c("accent_foreground") } else { c("dim") })),
            )
    }

    fn button(id: &'static str, label: &'static str, solid: bool, on: impl Fn(&mut Window) + 'static) -> Stateful<Div> {
        let b = div().id(id).h(z(38.0)).flex_1().min_w_0().px(z(12.0)).flex().items_center().justify_center().rounded(z(10.0)).cursor_pointer().text_size(z(13.0)).font_weight(FontWeight::SEMIBOLD).on_click(cx_run(on)).child(label);
        if solid {
            b.bg(c("solid")).text_color(c("solid_foreground")).hover(|s| s.opacity(0.88))
        } else {
            b.border_1().border_color(c("input")).text_color(c("foreground")).hover(|s| s.bg(c("hover")))
        }
    }

    /// Open and close; or, with things running, what to do with them.
    fn foot(&self, busy: usize, cx: &mut Context<Self>) -> AnyElement {
        if !self.asking {
            return div().flex().gap(z(8.0))
                .child(Self::button("tray-open", "Open Zendr", true, |window| {
                    run("app.front", json!({}));
                    Self::close(window);
                }))
                .child(Self::button("tray-quit", "Close completely", false, |_| {}).on_click(cx.listener(move |this, _, _, cx| {
                    if now().busy() == 0 {
                        run("app.quit", json!({ "confirmed": true }));
                    } else {
                        this.asking = true;
                        cx.notify();
                    }
                })))
                .into_any_element();
        }
        let what = if busy == 1 { "Something is still running".to_owned() } else { format!("{busy} things are still running") };
        div().flex().flex_col().gap(z(10.0)).p(z(12.0)).rounded(z(12.0)).bg(c("blocked").opacity(0.1)).border_1().border_color(c("blocked").opacity(0.45))
            .child(
                div().flex().flex_col().gap(z(3.0))
                    .child(div().text_size(z(13.5)).font_weight(FontWeight::SEMIBOLD).text_color(c("foreground")).child(what))
                    .child(div().text_size(z(12.0)).line_height(z(17.0)).text_color(c("muted")).child("Left running, it goes on without Zendr and is here when you open it again. You get no alerts until then.")),
            )
            .child(Self::button("tray-keep", if busy == 1 { "Close, and leave it running" } else { "Close, and leave them running" }, true, |_| run("app.quit", json!({ "confirmed": true }))).flex_none().w_full())
            .child(
                div().flex().gap(z(8.0))
                    .child(Self::button("tray-stop", if busy == 1 { "Stop it and close" } else { "Stop them and close" }, false, |_| run("app.quit", json!({ "confirmed": true, "stop": true }))))
                    .child(Self::button("tray-back", "Cancel", false, |_| {}).on_click(cx.listener(|this, _, _, cx| {
                        this.asking = false;
                        cx.notify();
                    }))),
            )
            .with_animation("tray-asks", Animation::new(Duration::from_millis(200)).with_easing(ease_out_quint()), |d, t| d.opacity(t).mt(z(8.0 * (1.0 - t))))
            .into_any_element()
    }
}

fn cx_run(f: impl Fn(&mut Window) + 'static) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static {
    move |_, window, _| f(window)
}

impl Render for Panel {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        window.set_rem_size(px(settings::ui_font_size()));
        let now = now();
        let (busy, waiting) = (now.busy(), now.waiting());
        let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
        let focused = self.input.read(cx).focus_handle(cx).is_focused(window);
        let up = self.up;
        let rows: Vec<AnyElement> = now.tasks.iter().enumerate().map(|(i, t)| self.row(i, t, at)).collect();
        let list = if rows.is_empty() {
            div().h(z(76.0)).flex().flex_col().items_center().justify_center().gap(z(5.0))
                .child(svg().data(CHECK).size(z(20.0)).text_color(c("done")))
                .child(div().text_size(z(13.0)).text_color(c("muted")).child("Nothing is running"))
                .into_any_element()
        } else {
            div().id("tray-tasks").max_h(z(ROW * ROWS)).overflow_y_scroll().flex().flex_col().children(rows).into_any_element()
        };
        let head = div().flex().items_center().gap(z(11.0)).px(z(6.0)).pt(z(4.0))
            .child(img(ImageSource::Image(crate::splash::MARK.clone())).size(z(34.0)).flex_none())
            .child(
                div().flex_1().min_w_0().flex().flex_col().gap(z(1.0))
                    .child(div().text_size(z(16.0)).font_weight(FontWeight::BOLD).text_color(c("foreground")).child("Zendr"))
                    .child(div().text_size(z(12.0)).text_color(if waiting > 0 { c("blocked") } else { c("muted") }).child(now.line())),
            );
        let said = self.said.as_ref().map(|s| {
            let (text, hue) = match s {
                Ok(()) => ("Sent to the coordinator".to_owned(), c("done")),
                Err(e) => (e.clone(), c("blocked")),
            };
            div().px(z(6.0)).text_size(z(12.0)).text_color(hue).child(text)
                .with_animation("tray-said", Animation::new(Duration::from_millis(180)).with_easing(ease_out_quint()), |d, t| d.opacity(t))
        });
        let composer = self.composer(now.coordinator.is_some(), focused, cx);
        let foot = self.foot(busy, cx);
        let card = div().w(z(WIDTH)).p(z(12.0)).flex().flex_col().gap(z(12.0)).rounded(z(16.0)).bg(c("popover")).border_1().border_color(c("border")).shadow_lg()
            // The empty part of the window closes it; the card doesn't.
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .child(head).child(list).child(composer).children(said).child(foot)
            .with_animation("tray-card", Animation::new(Duration::from_millis(210)).with_easing(ease_out_quint()), move |d, t| {
                let off = z(14.0 * (1.0 - t));
                if up { d.opacity(t).mb(-off).mt(off) } else { d.opacity(t).mt(-off).mb(off) }
            });
        div().size_full().p(z(EDGE)).flex().flex_col().items_center().font_family(settings::get().ui_font_family.clone())
            .map(|d| if up { d.justify_end() } else { d.justify_start() })
            .track_focus(&self.focus)
            .capture_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| {
                if e.keystroke.key == "escape" {
                    if this.asking {
                        this.asking = false;
                        cx.notify();
                    } else {
                        Self::close(window);
                    }
                    cx.stop_propagation();
                }
            }))
            .on_mouse_down(MouseButton::Left, |_, window, _| Self::close(window))
            .child(card)
    }
}

#[cfg(test)]
mod tests {
    use super::place;
    use gpui::{Bounds, Pixels, point, px, size};

    fn b(x: f32, y: f32, w: f32, h: f32) -> Bounds<Pixels> {
        Bounds::new(point(px(x), px(y)), size(px(w), px(h)))
    }

    #[test]
    fn it_opens_over_a_taskbar_and_under_a_menu_bar_and_stays_on_the_screen() {
        let want = size(px(400.0), px(560.0));
        // A taskbar below: the panel's foot is at the icon, its side at the screen's edge.
        let (p, up) = place(Some(b(1300.0, 860.0, 24.0, 40.0)), b(0.0, 0.0, 1440.0, 852.0), want);
        assert!(up);
        assert_eq!((p.bottom(), p.right()), (px(852.0), px(1440.0)));
        // A menu bar above.
        let (p, up) = place(Some(b(700.0, 0.0, 24.0, 24.0)), b(0.0, 24.0, 1440.0, 852.0), want);
        assert!(!up);
        assert_eq!((p.top(), p.center().x), (px(24.0), px(712.0)));
        // A small screen: all of it, no more.
        let (p, _) = place(None, b(0.0, 0.0, 360.0, 500.0), want);
        assert_eq!(p, b(0.0, 0.0, 360.0, 500.0));
    }
}
