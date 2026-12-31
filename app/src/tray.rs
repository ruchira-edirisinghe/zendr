//! The icon by the clock: Zendr stays there when its window is put away. It turns while
//! something is running and carries a red dot when an agent needs the person. A left click
//! opens a panel (`panel.rs`) with what's running and a line to the coordinator; a right click,
//! a small menu. Windows and macOS (its menu bar); Linux has no icon, so its window minimizes.
//!
//! On Windows the button on the taskbar shows the same while the window is behind or minimized.

pub mod panel;

use gpui::App;
use std::cell::{Cell, RefCell};
use std::time::{Duration, Instant};

/// What one terminal is doing.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum State {
    /// An agent's turn.
    Working,
    /// A command, other than the shell itself.
    Running,
    /// An agent that needs an answer.
    Waiting,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Task {
    pub terminal: String,
    pub title: String,
    /// The space it's in.
    pub place: String,
    /// What it last said it's doing, or the command.
    pub detail: String,
    pub state: State,
    /// Since when, ms since the epoch.
    pub since: Option<u64>,
}

impl Task {
    /// Something that goes on by itself: closing the app is worth a question.
    pub fn busy(&self) -> bool {
        self.state != State::Waiting
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Now {
    pub tasks: Vec<Task>,
    /// The coordinator's terminal, when one runs.
    pub coordinator: Option<String>,
}

impl Now {
    pub fn busy(&self) -> usize {
        self.tasks.iter().filter(|t| t.busy()).count()
    }

    pub fn waiting(&self) -> usize {
        self.tasks.len() - self.busy()
    }

    /// "2 running, 1 needs you".
    pub fn line(&self) -> String {
        match (self.busy(), self.waiting()) {
            (0, 0) => "Nothing is running".into(),
            (b, 0) => format!("{b} running"),
            (0, w) => format!("{w} need{} you", if w == 1 { "s" } else { "" }),
            (b, w) => format!("{b} running, {w} need{} you", if w == 1 { "s" } else { "" }),
        }
    }
}

thread_local! {
    static NOW: RefCell<Now> = RefCell::default();
    static FRAME: Cell<usize> = const { Cell::new(0) };
    /// What the icon shows: turning or not, and the dot.
    static SHOWN: Cell<Option<(Option<usize>, bool)>> = const { Cell::new(None) };
}

pub fn now() -> Now {
    NOW.with_borrow(Clone::clone)
}

/// Whether the icon is there to come back from.
pub fn is_on() -> bool {
    imp::is_on()
}

/// Puts the icon there, or takes it away.
pub fn show(on: bool) {
    if on != imp::is_on() {
        SHOWN.set(None);
        if let Err(e) = imp::show(on) {
            tracing::warn!("tray icon: {e}");
        }
        draw();
    }
}

/// What's running changed, or may have.
pub fn tell(now: Now, cx: &mut App) {
    if NOW.with_borrow(|n| *n == now) {
        return;
    }
    imp::tooltip(&format!("Zendr: {}", now.line()));
    NOW.set(now);
    draw();
    panel::refresh(cx);
}

/// How long one turn of the ring takes.
const FRAMES: usize = 16;
/// The time between two steps of the ring.
pub const STEP: Duration = Duration::from_millis(80);

/// The next step of the animation, while there's something to show. `still`: the person
/// asked for less motion, so the ring stands still.
pub fn tick(still: bool) {
    if imp::is_on() && !still && NOW.with_borrow(Now::busy) > 0 {
        FRAME.set((FRAME.get() + 1) % FRAMES);
        draw();
    }
}

fn draw() {
    let (busy, waiting) = NOW.with_borrow(|n| (n.busy() > 0, n.waiting() > 0));
    let want = (busy.then(|| FRAME.get()), waiting);
    if imp::is_on() && SHOWN.replace(Some(want)) != Some(want) {
        imp::draw(want.0, want.1);
    }
}

/// The icon's side, in pixels: twice the usual 16.
const SIDE: u32 = 32;

/// The mark; smaller inside a turning ring while something runs; with a red dot when an
/// agent needs the person. RGBA, not premultiplied.
#[cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]
fn picture(turn: Option<usize>, alert: bool) -> Vec<u8> {
    use image::imageops::{FilterType, overlay, resize};
    thread_local! {
        static MARK: image::RgbaImage = image::load_from_memory(crate::splash::ICON).expect("the app's icon").to_rgba8();
    }
    let mut out = image::RgbaImage::new(SIDE, SIDE);
    let size = if turn.is_some() { 22 } else { SIDE };
    let mark = MARK.with(|m| resize(m, size, size, FilterType::Lanczos3));
    overlay(&mut out, &mark, i64::from(SIDE - size) / 2, i64::from(SIDE - size) / 2);
    // Over what's there, with soft edges.
    let mut dab = |x: u32, y: u32, rgb: [u8; 3], a: f32| {
        let p = out.get_pixel_mut(x, y);
        let (under, a) = (p.0[3] as f32 / 255.0, a.clamp(0.0, 1.0));
        let all = a + under * (1.0 - a);
        if all <= 0.0 {
            return;
        }
        for i in 0..3 {
            p.0[i] = ((rgb[i] as f32 * a + p.0[i] as f32 * under * (1.0 - a)) / all).round() as u8;
        }
        p.0[3] = (all * 255.0).round() as u8;
    };
    let middle = (SIDE as f32 - 1.0) / 2.0;
    for y in 0..SIDE {
        for x in 0..SIDE {
            let (dx, dy) = (x as f32 - middle, y as f32 - middle);
            if let Some(step) = turn {
                let edge = 1.9 - ((dx * dx + dy * dy).sqrt() - 13.6).abs();
                // From the head back: bright, then fading round to a faint track.
                let behind = (step as f32 / FRAMES as f32 - (dx.atan2(-dy) / std::f32::consts::TAU)).rem_euclid(1.0);
                dab(x, y, [59, 158, 255], edge.clamp(0.0, 1.0) * (1.0 - behind * 1.25).max(0.16));
            }
            if alert {
                let (ax, ay) = (x as f32 - (SIDE as f32 - 7.0), y as f32 - 6.5);
                let from = (ax * ax + ay * ay).sqrt();
                dab(x, y, [24, 24, 26], 7.4 - from);
                dab(x, y, [255, 92, 87], 5.8 - from);
            }
        }
    }
    out.into_raw()
}

#[cfg(any(windows, target_os = "macos"))]
mod imp {
    use crate::mods::{self, Request};
    use serde_json::{Value, json};
    use std::cell::RefCell;
    use std::collections::HashMap;
    use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
    use tray_icon::{Icon, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};

    thread_local! {
        static ICON: RefCell<Option<TrayIcon>> = const { RefCell::new(None) };
        static DRAWN: RefCell<HashMap<(Option<usize>, bool), Icon>> = RefCell::default();
    }

    fn run(name: &str, args: Value) {
        mods::request(Request::Run { name: name.to_owned(), args });
    }

    fn drawn(turn: Option<usize>, alert: bool) -> Option<Icon> {
        DRAWN.with_borrow_mut(|d| {
            if let Some(i) = d.get(&(turn, alert)) {
                return Some(i.clone());
            }
            let icon = Icon::from_rgba(super::picture(turn, alert), super::SIDE, super::SIDE).ok()?;
            d.insert((turn, alert), icon.clone());
            Some(icon)
        })
    }

    pub fn is_on() -> bool {
        ICON.with_borrow(Option::is_some)
    }

    pub fn show(on: bool) -> Result<(), String> {
        if !on {
            ICON.set(None);
            return Ok(());
        }
        TrayIconEvent::set_event_handler(Some(|event| {
            if let TrayIconEvent::Click { rect, button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                run("app.tray", json!({ "x": rect.position.x, "y": rect.position.y, "width": rect.size.width, "height": rect.size.height }));
            }
        }));
        MenuEvent::set_event_handler(Some(|event: MenuEvent| match event.id.0.as_str() {
            "open" => run("app.front", json!({})),
            "settings" => {
                run("app.front", json!({}));
                run("app.settings", json!({}));
            }
            "quit" => run("app.quit", json!({})),
            _ => {}
        }));
        let menu = Menu::new();
        let item = |id: &str, label: &str| MenuItem::with_id(id, label, true, None);
        menu.append_items(&[&item("open", "Open Zendr"), &item("settings", "Settings"), &PredefinedMenuItem::separator(), &item("quit", "Close completely")]).map_err(|e| e.to_string())?;
        let icon = TrayIconBuilder::new()
            .with_menu(Box::new(menu))
            .with_menu_on_left_click(false)
            .with_tooltip("Zendr")
            .with_icon(drawn(None, false).ok_or("no picture")?)
            .build()
            .map_err(|e| e.to_string())?;
        ICON.set(Some(icon));
        Ok(())
    }

    pub fn draw(turn: Option<usize>, alert: bool) {
        let picture = drawn(turn, alert);
        ICON.with_borrow(|i| {
            if let Some(i) = i {
                let _ = i.set_icon(picture);
            }
        });
    }

    pub fn tooltip(text: &str) {
        ICON.with_borrow(|i| {
            if let Some(i) = i {
                let _ = i.set_tooltip(Some(text));
            }
        });
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod imp {
    pub fn is_on() -> bool {
        false
    }
    pub fn show(_on: bool) -> Result<(), String> {
        Ok(())
    }
    pub fn draw(_turn: Option<usize>, _alert: bool) {}
    pub fn tooltip(_text: &str) {}
}

/// The progress on Zendr's button on the taskbar: moving while something runs, yellow when
/// an agent waits. Nothing while the window is in front: it says so itself.
#[cfg(windows)]
pub fn taskbar(window: windows_sys::Win32::Foundation::HWND, in_front: bool) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance};
    use windows::Win32::UI::Shell::{ITaskbarList3, TBPF_INDETERMINATE, TBPF_NOPROGRESS, TBPF_PAUSED, TaskbarList};
    #[derive(Clone, Copy, PartialEq)]
    enum Shows {
        Nothing,
        Moving,
        Waiting,
    }
    thread_local! {
        static LIST: Option<ITaskbarList3> = {
            // SAFETY: on the UI thread, where GPUI has started COM.
            let list: windows::core::Result<ITaskbarList3> = unsafe { CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER) };
            list.ok().filter(|l| unsafe { l.HrInit() }.is_ok())
        };
        static SHOWS: Cell<Shows> = const { Cell::new(Shows::Nothing) };
    }
    let want = NOW.with_borrow(|n| match (in_front, n.waiting(), n.busy()) {
        (true, ..) | (_, 0, 0) => Shows::Nothing,
        (_, 0, _) => Shows::Moving,
        _ => Shows::Waiting,
    });
    if SHOWS.replace(want) == want {
        return;
    }
    LIST.with(|l| {
        let Some(l) = l else { return };
        let h = HWND(window.cast());
        // SAFETY: the window is this app's, alive while its AppWindow is.
        unsafe {
            let _ = l.SetProgressState(h, match want {
                Shows::Nothing => TBPF_NOPROGRESS,
                Shows::Moving => TBPF_INDETERMINATE,
                Shows::Waiting => TBPF_PAUSED,
            });
            if want == Shows::Waiting {
                let _ = l.SetProgressValue(h, 1, 1);
            }
        }
    });
}

/// How long ago, as a person says it.
pub fn ago(since: u64, now: u64) -> String {
    let s = now.saturating_sub(since) / 1000;
    match s {
        0..60 => format!("{s} s"),
        60..3600 => format!("{} min", s / 60),
        _ => format!("{} h {} min", s / 3600, s % 3600 / 60),
    }
}

/// A click that closed the panel (by taking the keyboard) mustn't open it again.
fn just_closed(at: Option<Instant>) -> bool {
    at.is_some_and(|at| at.elapsed() < Duration::from_millis(350))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn task(state: State) -> Task {
        Task { terminal: "t1".into(), title: "x".into(), place: "y".into(), detail: String::new(), state, since: None }
    }

    #[test]
    fn it_says_what_runs_and_what_waits() {
        let now = |states: &[State]| Now { tasks: states.iter().map(|s| task(*s)).collect(), coordinator: None };
        assert_eq!(now(&[]).line(), "Nothing is running");
        assert_eq!(now(&[State::Working, State::Running]).line(), "2 running");
        assert_eq!(now(&[State::Waiting]).line(), "1 needs you");
        assert_eq!(now(&[State::Working, State::Waiting, State::Waiting]).line(), "1 running, 2 need you");
        assert_eq!(now(&[State::Waiting]).busy(), 0, "waiting for an answer isn't running");
    }

    #[test]
    fn the_icon_turns_and_carries_a_dot() {
        let still = picture(None, false);
        assert_eq!(still.len(), (SIDE * SIDE * 4) as usize);
        let (a, b) = (picture(Some(0), false), picture(Some(4), false));
        assert_ne!(a, b, "each step looks different");
        let at = |p: &[u8], x: u32, y: u32| { let i = ((y * SIDE + x) * 4) as usize; [p[i], p[i + 1], p[i + 2], p[i + 3]] };
        assert!(at(&a, 15, 2)[2] > 200 && at(&a, 15, 2)[3] > 200, "the head starts at the top: {:?}", at(&a, 15, 2));
        let dot = at(&picture(None, true), SIDE - 7, 6);
        assert!(dot[0] > 220 && dot[1] < 120 && dot[3] == 255, "{dot:?}");
    }

    #[test]
    fn times_read_like_a_person_says_them() {
        assert_eq!(ago(0, 12_000), "12 s");
        assert_eq!(ago(0, 190_000), "3 min");
        assert_eq!(ago(0, 3_900_000), "1 h 5 min");
        assert_eq!(ago(5_000, 0), "0 s", "a clock that went back");
    }
}
