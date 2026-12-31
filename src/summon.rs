//! The key that brings Zendr up from anywhere, and puts it away again
//! (settings.json `summon_key`). Windows only: other systems bind such keys in
//! their own settings, to `herdr-app` itself.

#[cfg(windows)]
mod imp {
    use std::sync::Mutex;
    use windows_sys::Win32::System::Threading::GetCurrentThreadId;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, MOD_WIN, RegisterHotKey, UnregisterHotKey};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, PostThreadMessageW, WM_HOTKEY, WM_QUIT};

    /// The key now held, and the thread that holds it.
    static HELD: Mutex<Option<(String, u32)>> = Mutex::new(None);

    pub fn set(key: Option<&str>) -> Result<(), String> {
        let mut held = HELD.lock().unwrap();
        if held.as_ref().map(|(k, _)| k.as_str()) == key {
            return Ok(());
        }
        if let Some((_, thread)) = held.take() {
            unsafe { PostThreadMessageW(thread, WM_QUIT, 0, 0) };
        }
        let Some(key) = key else { return Ok(()) };
        let (mods, vk) = super::parse(key).ok_or_else(|| format!("summon_key {key:?} is not a key with Ctrl, Alt or Win, such as ctrl-alt-z"))?;
        let mut flags = MOD_NOREPEAT;
        for (on, flag) in [(mods.control, MOD_CONTROL), (mods.alt, MOD_ALT), (mods.shift, MOD_SHIFT), (mods.platform, MOD_WIN)] {
            if on {
                flags |= flag;
            }
        }
        // The hotkey belongs to the thread that asked for it, which waits for it.
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::Builder::new().name("summon-key".into()).spawn(move || unsafe {
            // The key just given up may still be going.
            let ok = (0..10).any(|n| {
                if n > 0 {
                    std::thread::sleep(std::time::Duration::from_millis(20));
                }
                RegisterHotKey(std::ptr::null_mut(), 1, flags, vk) != 0
            });
            let _ = tx.send(ok.then(|| GetCurrentThreadId()));
            if !ok {
                return;
            }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_HOTKEY {
                    crate::mods::request(crate::mods::Request::Run { name: "app.summon".into(), args: serde_json::Value::Null });
                }
            }
            UnregisterHotKey(std::ptr::null_mut(), 1);
        }).map_err(|e| e.to_string())?;
        match rx.recv() {
            Ok(Some(thread)) => {
                *held = Some((key.to_owned(), thread));
                Ok(())
            }
            _ => Err(format!("summon_key {key}: another program already uses that key")),
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn set(_: Option<&str>) -> Result<(), String> {
        Ok(())
    }
}

pub use imp::set;

/// The modifiers and virtual-key code. A bare key (or one with Shift alone)
/// would be taken from every program, so it's refused.
#[cfg(any(windows, test))]
fn parse(key: &str) -> Option<(gpui::Modifiers, u32)> {
    let stroke = gpui::Keystroke::parse_with_os(key, gpui::OperatingSystem::Windows).ok()?;
    let m = stroke.modifiers;
    if !(m.control || m.alt || m.platform) {
        return None;
    }
    let vk = match stroke.key.as_str() {
        k if k.len() == 1 && k.as_bytes()[0].is_ascii_alphanumeric() => k.as_bytes()[0].to_ascii_uppercase() as u32,
        "space" => 0x20,
        "`" => 0xC0,
        "enter" => 0x0D,
        k => {
            let n: u32 = k.strip_prefix('f')?.parse().ok()?;
            (1..=24).contains(&n).then_some(0x6F + n)?
        }
    };
    Some((m, vk))
}

#[cfg(test)]
mod tests {
    use super::parse;

    #[test]
    fn only_keys_with_a_modifier_that_types_nothing() {
        let (m, vk) = parse("ctrl-alt-z").unwrap();
        assert!(m.control && m.alt && !m.shift);
        assert_eq!(vk, b'Z' as u32);
        assert_eq!(parse("ctrl-`").unwrap().1, 0xC0);
        assert_eq!(parse("alt-f12").unwrap().1, 0x7B);
        for bad in ["z", "shift-z", "ctrl-pageup", "ctrl-f25", "nonsense-"] {
            assert!(parse(bad).is_none(), "{bad}");
        }
    }
}
