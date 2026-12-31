//! Keeping the computer awake while an agent works (settings.json `keep_awake`): it doesn't go to
//! sleep by itself then, though its screen may turn off. It sleeps as usual once they're done.

use std::sync::atomic::{AtomicBool, Ordering};

static ON: AtomicBool = AtomicBool::new(false);

/// Called whenever what's running may have changed, always from the main thread.
pub fn keep(on: bool) {
    if ON.swap(on, Ordering::Relaxed) != on && !cfg!(test) {
        hold(on);
    }
}

// Windows forgets it when the thread that asked ends: the main one lasts as long as Zendr does.
#[cfg(windows)]
fn hold(on: bool) {
    use windows_sys::Win32::System::Power::{ES_CONTINUOUS, ES_SYSTEM_REQUIRED, SetThreadExecutionState};
    // SAFETY: flags only.
    if unsafe { SetThreadExecutionState(if on { ES_CONTINUOUS | ES_SYSTEM_REQUIRED } else { ES_CONTINUOUS }) } == 0 {
        tracing::warn!("keep awake: Windows refused");
    }
}

// A helper that holds it for as long as it runs, and that ends with Zendr.
#[cfg(not(windows))]
fn hold(on: bool) {
    use std::process::{Child, Stdio};
    static HELPER: std::sync::Mutex<Option<Child>> = std::sync::Mutex::new(None);
    let mut helper = HELPER.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some(mut old) = helper.take() {
        let _ = old.kill();
        let _ = old.wait();
    }
    if !on {
        return;
    }
    let me = std::process::id().to_string();
    let argv: Vec<String> = if cfg!(target_os = "macos") {
        ["caffeinate", "-i", "-w", &me].map(str::to_owned).into()
    } else {
        let watch = format!("while kill -0 {me} 2>/dev/null; do sleep 5; done");
        ["systemd-inhibit", "--what=idle:sleep", "--who=Zendr", "--why=An agent is working", "sh", "-c", &watch].map(str::to_owned).into()
    };
    match std::process::Command::new(&argv[0]).args(&argv[1..]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() {
        Ok(child) => *helper = Some(child),
        Err(e) => tracing::warn!("keep awake: {}: {e}", argv[0]),
    }
}
