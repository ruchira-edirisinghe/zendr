//! What shows while Zendr starts: its mark builds up out of pixels, its name is typed at a
//! prompt, and below it each thing the app is waiting for ticks off as it really happens
//! (herdr-core, the mods, the terminals). The app then takes the same window over and this
//! opens onto it, still on top.

use crate::hc::Core;
use crate::mods::Request;
use crate::settings;
use crate::setup::Need;
use crate::window::AppWindow;
use gpui::prelude::FluentBuilder as _;
use gpui::*;
use std::cell::Cell;
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};

pub const ICON: &[u8] = include_bytes!("../assets/icons/herdr-ui-icon-clean.png");
pub static MARK: LazyLock<Arc<Image>> = LazyLock::new(|| Arc::new(Image::from_bytes(ImageFormat::Png, ICON.to_vec())));

/// Shown at least this long: the mark is there by then, and a shorter flash reads as a flicker.
const LEAST: Duration = Duration::from_millis(1300);
/// The same for a person who asked for less motion: nothing builds up.
const LEAST_STILL: Duration = Duration::from_millis(350);
/// Everything ticked and the bar full, to be seen before it opens.
const HOLD: Duration = Duration::from_millis(260);
/// From here on it says it's slow, and a click opens the app as it is.
const SLOW: Duration = Duration::from_secs(5);
/// Gone by then, whatever is still attaching: a terminal on a machine that doesn't answer.
const MOST: Duration = Duration::from_secs(20);
/// How fast the bar fills, whole bars a second: a start that takes no time still fills it.
const FILL: f32 = 1.5;
pub const FADE: Duration = Duration::from_millis(340);

/// The colours and font it's drawn in: those of the last look Zendr had. The first frames
/// come before the layout and its theme are read, and mustn't change colour when they are.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
struct Paint {
    chrome: String,
    foreground: String,
    muted: String,
    accent: String,
    done: String,
    selected: String,
    font: String,
}

fn paint_file() -> std::path::PathBuf {
    crate::mods::app_dir().join("data").join("start-look.json")
}

fn paint_now() -> Paint {
    let hex = |n: &str| {
        let p = Rgba::from(settings::color(n));
        let b = |v: f32| (v.clamp(0.0, 1.0) * 255.0).round() as u8;
        format!("#{:02x}{:02x}{:02x}", b(p.r), b(p.g), b(p.b))
    };
    Paint { chrome: hex("chrome"), foreground: hex("foreground"), muted: hex("muted"), accent: hex("accent"), done: hex("done"), selected: hex("selected"), font: settings::get().font_family.clone() }
}

/// Remembers the look for the next start.
pub fn keep_look() {
    let now = paint_now();
    let path = paint_file();
    let text = serde_json::to_string(&now).unwrap_or_default();
    if std::fs::read_to_string(&path).is_ok_and(|t| t == text) {
        return;
    }
    let _ = std::fs::create_dir_all(path.parent().unwrap()).and_then(|()| std::fs::write(&path, text));
}

thread_local! {
    static PAINT: Paint = std::fs::read_to_string(paint_file()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_else(|| Paint {
        chrome: "#2b2c2e".into(), foreground: "#eeeeef".into(), muted: "#98999b".into(), accent: "#3b9eff".into(), done: "#3ddc84".into(), selected: "#4a4b4e".into(), font: settings::get().font_family.clone(),
    });
}

fn c(name: &str) -> Hsla {
    settings::color_or_literal(&PAINT.with(|p| match name {
        "chrome" => p.chrome.clone(),
        "muted" => p.muted.clone(),
        "accent" => p.accent.clone(),
        "done" => p.done.clone(),
        "selected" => p.selected.clone(),
        _ => p.foreground.clone(),
    }))
}

/// What the start has got to.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Stage {
    pub core: bool,
    pub mods: Option<usize>,
    /// Terminals attached, of how many.
    pub terminals: Option<(usize, usize)>,
}

impl Stage {
    fn terminals_done(&self) -> bool {
        self.terminals.is_some_and(|(have, all)| have >= all)
    }

    fn ready(&self) -> bool {
        self.core && self.mods.is_some() && self.terminals_done()
    }

    /// How much of the start is behind it, 0 to 1. The terminals are most of the wait.
    fn far(&self) -> f32 {
        let part = match self.terminals {
            Some((_, 0)) => 1.0,
            Some((have, all)) => (have as f32 / all as f32).min(1.0),
            None => 0.0,
        };
        0.2 * f32::from(self.core) + 0.3 * f32::from(self.mods.is_some()) + 0.5 * part
    }
}

/// Its own clock. The mods load on the UI thread, which draws nothing meanwhile: the
/// animation goes on from where it stood then, where the wall clock would jump.
#[derive(Clone, Copy)]
struct Clock {
    shown: Duration,
    last: Option<Instant>,
    leaving: Option<Duration>,
    /// How full the bar is drawn, on its way to `Stage::far`.
    bar: f32,
    /// Since the bar filled up.
    full: Duration,
    /// A click asked for the app now.
    skip: bool,
}

thread_local! {
    static STAGE: Cell<Stage> = const { Cell::new(Stage { core: false, mods: None, terminals: None }) };
    static CLOCK: Cell<Clock> = const { Cell::new(Clock { shown: Duration::ZERO, last: None, leaving: None, bar: 0.0, full: Duration::ZERO, skip: false }) };
}

pub fn stage(change: impl FnOnce(&mut Stage)) {
    let mut s = STAGE.get();
    change(&mut s);
    STAGE.set(s);
}

fn tick() -> Clock {
    const FRAME: Duration = Duration::from_millis(34);
    let now = Instant::now();
    let mut c = CLOCK.get();
    let step = c.last.map_or(Duration::ZERO, |l| now.saturating_duration_since(l).min(FRAME));
    c.last = Some(now);
    c.shown += step;
    if let Some(l) = &mut c.leaving {
        *l += step;
    }
    c.bar = fill_to(c.bar, STAGE.get().far(), step);
    if c.bar >= 1.0 {
        c.full += step;
    }
    CLOCK.set(c);
    c
}

/// Reaches the core, off the UI thread.
pub type Connect = Box<dyn FnOnce() -> Result<Arc<Core>, Need> + Send>;

/// The window's first root, until the app is ready to be it.
pub struct Boot;

impl Boot {
    pub fn new(connect: Connect, requests: async_channel::Receiver<Request>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let since = Instant::now();
        cx.spawn_in(window, async move |this, cx| {
            let core = cx.background_executor().spawn(async move { connect() }).await;
            stage(|s| s.core = core.is_ok());
            // Some frames on screen before the mods load: that part holds the UI thread.
            cx.background_executor().timer(Duration::from_millis(60)).await;
            let _ = this.update_in(cx, |_, window, cx| match core {
                Ok(core) => {
                    let app = window.replace_root(cx, |window, cx| AppWindow::new(core, requests, window, cx));
                    app.update(cx, |app, cx| app.start_splash(since, window, cx));
                }
                Err(need) => {
                    window.remove_window();
                    crate::setup::open(need, requests, cx);
                }
            });
        })
        .detach();
        Self
    }
}

impl Render for Boot {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        window.set_rem_size(px(settings::ui_font_size()));
        div().size_full().font_family(settings::get().ui_font_family.clone()).child(layer(false, window, cx))
    }
}

fn fill_to(bar: f32, far: f32, step: Duration) -> f32 {
    let next = (bar + FILL * step.as_secs_f32()).min(far).max(bar);
    if next > 0.999 { 1.0 } else { next }
}

/// Whether the splash has done its part: everything it lists is there, its mark is built and
/// its bar was seen full. `waited`: since the window opened.
pub fn done(waited: Duration, still: bool) -> bool {
    let c = CLOCK.get();
    finished(waited, STAGE.get().ready(), &c, still)
}

fn finished(waited: Duration, ready: bool, c: &Clock, still: bool) -> bool {
    if waited >= MOST || c.skip {
        return true;
    }
    ready && if still { waited >= LEAST_STILL } else { c.shown >= LEAST && c.full >= HOLD }
}

/// The mark as this many squares a side, each in its colour.
const GRID: usize = 40;
struct Dot {
    x: u8,
    y: u8,
    color: Hsla,
    /// When it lands, 0 to 1 of the build.
    at: f32,
}

static DOTS: LazyLock<Vec<Dot>> = LazyLock::new(|| {
    let Ok(mark) = image::load_from_memory(ICON) else { return Vec::new() };
    let small = image::imageops::resize(&mark.to_rgba8(), GRID as u32, GRID as u32, image::imageops::FilterType::Triangle);
    small
        .enumerate_pixels()
        .filter(|(_, _, p)| p.0[3] > 96)
        .map(|(x, y, p)| {
            // From the bottom left up, each with a little luck of its own.
            let sweep = (x as f32 + (GRID as f32 - y as f32)) / (2.0 * GRID as f32);
            let luck = (x.wrapping_mul(73_856_093) ^ y.wrapping_mul(19_349_663)) % 1000;
            let [r, g, b, _] = p.0;
            Dot { x: x as u8, y: y as u8, color: Rgba { r: r as f32 / 255.0, g: g as f32 / 255.0, b: b as f32 / 255.0, a: 1.0 }.into(), at: sweep * 0.72 + luck as f32 / 1000.0 * 0.28 }
        })
        .collect()
});

/// 0 to 1 as `t` goes from `from` for `long`, slowing down at the end.
fn ease(t: f32, from: f32, long: f32) -> f32 {
    1.0 - (1.0 - ((t - from) / long).clamp(0.0, 1.0)).powi(3)
}

/// The mark, `built` of the way there: squares fall into place lit up, then take their colour.
fn mark(side: f32, built: f32) -> impl IntoElement {
    let glow = c("accent");
    canvas(|_, _, _| (), move |bounds, (), window, _| {
        let cell = bounds.size.width / GRID as f32;
        for d in DOTS.iter() {
            let t = ((built - d.at * 0.75) / 0.25).clamp(0.0, 1.0);
            if t <= 0.0 {
                continue;
            }
            let drop = cell * (4.0 * (1.0 - t) * (1.0 - t));
            let at = bounds.origin + point(cell * d.x as f32, cell * d.y as f32 - drop);
            // A hair over its cell, so the finished mark has no seams.
            window.paint_quad(fill(Bounds::new(at, size(cell + px(0.4), cell + px(0.4))), glow.blend(d.color.opacity(t)).opacity(t.sqrt())));
        }
    })
    .size(px(side))
}

/// One thing the start waits for: a turning mark, then a tick.
fn line(text: String, done: bool, now: f32, from: f32) -> impl IntoElement {
    const TURNS: [&str; 10] = ["\u{280b}", "\u{2819}", "\u{2839}", "\u{2838}", "\u{283c}", "\u{2834}", "\u{2826}", "\u{2827}", "\u{2807}", "\u{280f}"];
    let there = ease(now, from, 0.22);
    div().flex().items_center().gap(settings::z(10.0)).opacity(there).ml(settings::z(-8.0 * (1.0 - there)))
        .child(div().w(settings::z(12.0)).text_color(c(if done { "done" } else { "accent" })).child(if done { "\u{2713}" } else { TURNS[(now * 14.0) as usize % TURNS.len()] }))
        .child(div().text_color(c(if done { "muted" } else { "foreground" })).child(text))
}

/// The whole of it. `leaving`: the app is ready beneath, so it opens onto it.
pub fn layer(leaving: bool, window: &mut Window, cx: &App) -> Div {
    let z = settings::z;
    let still = cx.reduce_motion();
    if leaving && CLOCK.get().leaving.is_none() {
        let mut clock = CLOCK.get();
        clock.leaving = Some(Duration::ZERO);
        CLOCK.set(clock);
    }
    let clock = tick();
    window.request_animation_frame();
    let t = if still { 10.0 } else { clock.shown.as_secs_f32() };
    let out = clock.leaving.map_or(0.0, |l| ease(l.as_secs_f32(), 0.0, FADE.as_secs_f32()));
    let grow = if still { 0.0 } else { out };
    let s = STAGE.get();

    const NAME: &str = "zendr";
    let typed = ((t - 0.22) / 0.085).clamp(0.0, NAME.len() as f32) as usize;
    let caret = typed < NAME.len() || (t * 1.9) as usize % 2 == 0;
    let prompt = div().flex().items_center().text_size(z(30.0)).font_weight(FontWeight::BOLD)
        .child(div().mr(z(13.0)).text_color(c("done")).child("\u{276f}"))
        .child(div().text_color(c("foreground")).child(&NAME[..typed]))
        .child(div().ml(z(3.0)).w(z(13.0)).h(z(28.0)).rounded(z(2.0)).bg(c("accent")).opacity(if caret { 1.0 } else { 0.0 }));
    let terminals = match s.terminals {
        Some((_, 0)) => ("terminals".to_owned(), true),
        Some((have, all)) => (format!("terminals {have}/{all}"), have >= all),
        None => ("terminals".to_owned(), false),
    };
    let lines = div().flex().flex_col().gap(z(7.0)).text_size(z(13.0))
        .child(line("herdr-core".into(), s.core, t, 0.45))
        .child(line(s.mods.map_or("mods".into(), |n| format!("{n} mods")), s.mods.is_some(), t, 0.57))
        .child(line(terminals.0, terminals.1, t, 0.69));
    let ready = s.ready();
    let bar = if still { s.far() } else { clock.bar };
    let slow = !leaving && !ready && clock.shown >= SLOW;
    let below = div().flex().items_center().justify_between().text_size(z(12.0)).text_color(c("muted"))
        .child(if ready && bar >= 1.0 { "ready" } else if slow { "still starting, click to open now" } else { "starting" })
        .child(format!("{}%", (bar * 100.0).round() as u32));
    // Behind it, a faint grid, brighter in a band that sweeps down once.
    let dot = c("foreground");
    let grid = canvas(|_, _, _| (), move |bounds, (), window, _| {
        let step = z(34.0);
        let (w, h) = (f32::from(bounds.size.width / step) as usize + 1, f32::from(bounds.size.height / step) as usize + 1);
        let sweep = t * 1.15 - 0.1;
        for y in 0..h {
            let near = (1.0 - ((y as f32 / h as f32 - sweep).abs() * 7.0)).max(0.0);
            let color = dot.opacity(0.055 + 0.16 * near);
            for x in 0..w {
                window.paint_quad(fill(Bounds::new(bounds.origin + point(step * x as f32, step * y as f32), size(z(2.0), z(2.0))), color));
            }
        }
    })
    .absolute().inset_0().size_full();

    div().absolute().inset_0().bg(c("chrome")).opacity(1.0 - out).flex().flex_col().items_center().justify_center()
        .child(grid)
        .child(div().h(z(150.0)).flex().items_center().justify_center().child(mark(f32::from(z(138.0 + 46.0 * grow)), ease(t, 0.0, 0.85))))
        .child(
            div().w(z(236.0)).mt(z(20.0 + 14.0 * grow)).flex().flex_col().gap(z(20.0)).font_family(PAINT.with(|p| p.font.clone()))
                .child(prompt)
                .child(lines)
                .child(
                    div().flex().flex_col().gap(z(9.0)).opacity(ease(t, 0.45, 0.25))
                        .child(div().w_full().h(z(3.0)).rounded_full().overflow_hidden().bg(c("selected")).child(div().h_full().rounded_full().bg(c(if ready && bar >= 1.0 { "done" } else { "accent" })).w(relative(0.04 + 0.96 * bar))))
                        .child(below),
                ),
        )
}

/// The app's own copy, on its way out once `leaving`.
pub fn over(leaving: bool, window: &mut Window, cx: &App) -> Div {
    layer(leaving, window, cx).when(!leaving, |d| {
        d.occlude().on_mouse_down(MouseButton::Left, |_, _, cx| {
            cx.stop_propagation();
            let mut c = CLOCK.get();
            c.skip = c.shown >= SLOW;
            CLOCK.set(c);
        })
    })
}

#[cfg(test)]
mod tests {
    use super::{Clock, DOTS, GRID, HOLD, LEAST, LEAST_STILL, MOST, Stage, ease, fill_to, finished};
    use std::time::Duration;

    #[test]
    fn it_opens_only_once_everything_is_there_and_the_bar_was_full() {
        let clock = |shown, full| Clock { shown, last: None, leaving: None, bar: 1.0, full, skip: false };
        let sec = Duration::from_secs(1);
        assert!(finished(2 * sec, true, &clock(LEAST, HOLD), false));
        assert!(!finished(2 * sec, true, &clock(LEAST, Duration::ZERO), false), "the full bar is seen");
        assert!(!finished(2 * sec, true, &clock(sec, HOLD), false), "the mark is built");
        assert!(!finished(10 * sec, false, &clock(10 * sec, Duration::ZERO), false), "a slow start is waited for");
        assert!(finished(MOST, false, &clock(10 * sec, Duration::ZERO), false), "a machine that never answers isn't");
        assert!(finished(6 * sec, false, &Clock { skip: true, ..clock(6 * sec, Duration::ZERO) }, false));
        assert!(finished(LEAST_STILL, true, &clock(Duration::ZERO, Duration::ZERO), true), "less motion, less waiting");
    }

    #[test]
    fn the_bar_follows_what_is_done_and_ends_full() {
        let mut stage = Stage::default();
        assert_eq!(stage.far(), 0.0);
        stage.core = true;
        stage.mods = Some(12);
        stage.terminals = Some((2, 4));
        assert!((stage.far() - 0.75).abs() < 1e-5 && !stage.ready());
        stage.terminals = Some((4, 4));
        assert!(stage.ready());
        let frame = Duration::from_millis(16);
        let mut bar = 0.0;
        for _ in 0..60 {
            bar = fill_to(bar, stage.far(), frame);
        }
        assert_eq!(bar, 1.0);
        assert_eq!(fill_to(0.6, 0.5, frame), 0.6, "it never goes back");
        stage.terminals = Some((0, 0));
        assert!(stage.ready() && stage.far() > 0.999);
    }

    #[test]
    fn the_mark_is_whole_once_built() {
        assert!(DOTS.len() > GRID * GRID / 4, "{}", DOTS.len());
        assert!(DOTS.iter().all(|d| d.at * 0.75 + 0.25 <= 1.0));
        assert_eq!((ease(0.0, 0.0, 1.0), ease(2.0, 0.0, 1.0)), (0.0, 1.0));
    }
}
