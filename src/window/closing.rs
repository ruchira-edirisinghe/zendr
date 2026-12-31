//! Putting the window away and closing for good. The close button asks which, until told to
//! remember (settings.json `close_button`: `ask`, `tray`, `quit`). Closing completely while
//! something runs asks what to do with it: herdr-core keeps terminals going without the app.

use super::*;
use crate::settings::CloseButton;
use crate::tray::{self, State, Task};

/// How long stopped programs get to end before the app closes anyway.
const STOPPING: Duration = Duration::from_secs(3);

impl AppWindow {
    /// What goes on in this app's terminals: agents at work or waiting, and commands.
    pub(super) fn running(&self, cx: &App) -> Vec<Task> {
        let home = home();
        let doing = mods::shared("agents.summaries").unwrap_or(Value::Null);
        let mut out = Vec::new();
        for space in &self.model.spaces {
            for (tab, pane) in space.tabs.iter().flat_map(|t| t.root.panes().into_iter().map(move |p| (t, p))) {
                let Some(addr) = pane.terminal() else { continue };
                let Some(rec) = self.live.get(addr) else { continue };
                let state = match self.model.status(addr) {
                    Some("blocked") => State::Waiting,
                    Some("working") => State::Working,
                    _ if busy(rec) => State::Running,
                    _ => continue,
                };
                let command = rec.as_object().and_then(running_argv).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" ")).unwrap_or_default();
                let program = self.program(addr)["name"].as_str().unwrap_or_default().to_owned();
                let shown = self.terms.get(&pane.id).map(|t| t.view.read(cx).title.clone()).or_else(|| rec["title"].as_str().map(|t| crate::terminal::shown_title(t).into_owned()));
                let title = [pane.title.clone(), Some(tab.name.clone()), if state == State::Running { None } else { shown }, Some(program)].into_iter().flatten().find(|t| !t.trim().is_empty()).unwrap_or_else(|| "Terminal".into());
                let detail = match state {
                    State::Running => command,
                    _ => doing.get(addr).and_then(Value::as_str).unwrap_or_default().to_owned(),
                };
                out.push(Task { terminal: addr.to_owned(), title, place: self.model.space_name(space, &home), detail, state, since: if state == State::Running { None } else { crate::hc::agent_since(rec) } });
            }
        }
        // What needs the person first.
        out.sort_by_key(|t| match t.state { State::Waiting => 0, State::Working => 1, State::Running => 2 });
        out
    }

    /// The agent in the coordinator's space (review-tabs keeps `coordinator` in shared state).
    fn coordinator(&self) -> Option<String> {
        let id = mods::shared("coordinator")?["space"].as_str()?.to_owned();
        let space = self.model.space(&id)?;
        space.tabs.iter().flat_map(|t| t.root.panes()).filter_map(|p| p.terminal()).find(|a| self.live.get(*a).is_some_and(|r| r["program"]["agent"] == true)).map(|a| a.to_owned())
    }

    /// Keeps the tray icon and the taskbar's button up to date.
    pub(super) fn tell_tray(&mut self, window: &Window, cx: &mut Context<Self>) {
        tray::show(self.person.tray);
        let now = tray::Now { tasks: self.running(cx), coordinator: self.coordinator() };
        crate::awake::keep(self.person.keep_awake && now.tasks.iter().any(|t| t.state == State::Working));
        tray::tell(now, cx);
        #[cfg(windows)]
        if let Some(h) = titlebar::hwnd(window) {
            tray::taskbar(h, window.is_window_active());
        }
        #[cfg(not(windows))]
        let _ = window;
    }

    /// The close button was pressed.
    pub(super) fn close_asked(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        match self.person.close_button {
            CloseButton::Tray => self.put_away(window, cx),
            CloseButton::Quit => self.quit_asked(false, window, cx),
            CloseButton::Ask => self.ask_close("choose", window, cx),
        }
    }

    /// Closes for good, after a question when something is running.
    pub(super) fn quit_asked(&mut self, confirmed: bool, window: &mut Window, cx: &mut Context<Self>) {
        if confirmed || !self.running(cx).iter().any(Task::busy) {
            return cx.quit();
        }
        self.come_back(window, cx);
        self.ask_close("running", window, cx);
    }

    fn ask_close(&mut self, step: &str, window: &mut Window, cx: &mut Context<Self>) {
        let tasks: Vec<Value> = self.running(cx).iter().map(|t| json!({ "title": t.title, "place": t.place, "detail": t.detail, "busy": t.busy(), "working": t.state == State::Working })).collect();
        self.remove_overlay("close", window, cx);
        let spec = json!({ "mod": "frame-close", "kind": "dialog", "width": 560, "props": { "step": step, "tasks": tasks, "tray": tray::is_on() } });
        self.open_overlay("close".into(), spec, window, cx);
    }

    /// The answer to that question.
    pub(super) fn close_answered(&mut self, how: CloseButton, remember: bool, window: &mut Window, cx: &mut Context<Self>) {
        if remember {
            self.write_person(|p| p.close_button = how, window, cx);
        }
        match how {
            CloseButton::Quit => self.quit_asked(false, window, cx),
            CloseButton::Tray => self.put_away(window, cx),
            CloseButton::Ask => {}
        }
    }

    /// Off the screen, everything still going: into the tray, or minimized where there's none.
    pub(super) fn put_away(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        crate::place::save(window, cx);
        if cfg!(target_os = "macos") {
            return cx.hide();
        }
        if !tray::is_on() {
            return window.minimize_window();
        }
        #[cfg(windows)]
        titlebar::set_shown(window, false);
        // Once: where it went.
        if mods::shared("tray.told").is_none() {
            mods::set_shared("tray.told".into(), json!(true));
            crate::system_notify::show("Zendr is still running", "Click its icon by the clock to see what's running or to open it again.", || {
                mods::request(Request::Run { name: "app.front".into(), args: json!({}) });
            });
        }
    }

    /// Back on the screen and in front.
    pub(super) fn come_back(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        #[cfg(windows)]
        titlebar::set_shown(window, true);
        cx.activate(true);
        window.activate_window();
    }

    /// Stops what runs (Ctrl+C, as a person would), then closes.
    pub(super) fn stop_and_quit(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let doomed: Vec<String> = self.running(cx).into_iter().filter(Task::busy).map(|t| t.terminal).collect();
        self._tasks.push(cx.spawn_in(window, async move |this, cx| {
            cx.background_executor()
                .spawn(async move {
                    std::thread::scope(|s| {
                        for t in &doomed {
                            s.spawn(move || crate::remote::hc(&["keys", "--json", "--", t, "ctrl+c"]));
                        }
                    })
                })
                .await;
            let began = Instant::now();
            while began.elapsed() < STOPPING {
                cx.background_executor().timer(Duration::from_millis(150)).await;
                if this.update(cx, |this, cx| !this.running(cx).iter().any(Task::busy)).unwrap_or(true) {
                    break;
                }
            }
            let _ = this.update(cx, |_, cx| cx.quit());
        }));
    }
}
