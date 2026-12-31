//! Notifications in the system's own place: Windows' notification centre, macOS's, or a Linux
//! desktop's. Zendr's pop-ups are inside its window; these reach a person who's elsewhere.
//! Settings → Notifications says when (settings.json `notifications.system`: `away`, the
//! default, only while another app is in front; `always`; `off`). Silent: Zendr plays its own sound.

/// Shows one. `clicked` runs when it's clicked, where the system says so (Windows).
pub fn show(title: &str, body: &str, clicked: impl Fn() + Send + 'static) {
    if cfg!(test) || std::env::var_os("HERDR_APP_NO_SYSTEM_NOTIFY").is_some() {
        return;
    }
    let (title, body) = (title.to_owned(), body.to_owned());
    std::thread::spawn(move || {
        if let Err(e) = post(&title, &body, clicked) {
            tracing::warn!("system notification: {e}");
        }
    });
}

/// Writes one to the person's own Saved Messages through the Telegram MCP, if they turned that
/// on (settings.json `notifications.telegram`). Its own rules still decide whether it goes.
pub fn telegram(title: &str, body: &str) {
    if cfg!(test) || std::env::var_os("HERDR_APP_NO_SYSTEM_NOTIFY").is_some() {
        return;
    }
    let args = telegram_args(title, body);
    std::thread::spawn(move || match crate::spawn::command("tgmcp").args(["call", "telegram_send_message", &args]).stdin(std::process::Stdio::null()).output() {
        Ok(out) if out.status.success() => {}
        Ok(out) => tracing::warn!("telegram: {}", String::from_utf8_lossy(&out.stderr).trim()),
        Err(e) => tracing::warn!("telegram: {e}"),
    });
}

fn telegram_args(title: &str, body: &str) -> String {
    let short: String = body.chars().take(600).collect();
    let text = if short.trim().is_empty() { title.to_owned() } else { format!("{title}\n{short}") };
    serde_json::json!({ "to": "me", "text": text }).to_string()
}

/// Whether to send one, from the setting and whether Zendr is the app in front.
pub fn wanted(setting: Option<&str>, in_front: bool) -> bool {
    match setting {
        Some("off") => false,
        Some("always") => true,
        _ => !in_front,
    }
}

#[cfg(windows)]
fn post(title: &str, body: &str, clicked: impl Fn() + Send + 'static) -> Result<(), String> {
    use std::collections::VecDeque;
    use std::sync::Mutex;
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::TypedEventHandler;
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
    use windows::core::{HSTRING, IInspectable};
    // One that's dropped can't report its click.
    static SHOWN: Mutex<VecDeque<ToastNotification>> = Mutex::new(VecDeque::new());

    let id = register()?;
    let xml = format!(
        "<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual><audio silent=\"true\"/></toast>",
        escape(title),
        escape(body)
    );
    let send = || -> windows::core::Result<()> {
        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from(xml))?;
        let toast = ToastNotification::CreateToastNotification(&doc)?;
        let clicked = Mutex::new(clicked);
        toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(move |_, _| {
            (clicked.lock().unwrap_or_else(std::sync::PoisonError::into_inner))();
            Ok(())
        }))?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(id.as_str()))?.Show(&toast)?;
        let mut shown = SHOWN.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        shown.push_back(toast);
        if shown.len() > 24 {
            shown.pop_front();
        }
        Ok(())
    };
    send().map_err(|e| e.to_string())
}

/// Tells Windows the name and picture its notifications carry (this account's registry), once.
#[cfg(windows)]
fn register() -> Result<String, String> {
    use std::sync::OnceLock;
    static ID: OnceLock<Result<String, String>> = OnceLock::new();
    ID.get_or_init(|| {
        use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, REG_SZ, RegSetKeyValueW};
        let app = std::env::var("HERDR_APP_ID").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "Zendr".into());
        let icon = crate::mods::app_dir().join("data").join("zendr.png");
        if !icon.is_file() {
            let _ = std::fs::create_dir_all(icon.parent().unwrap());
            std::fs::write(&icon, include_bytes!("../assets/icons/herdr-ui-icon-clean.png")).map_err(|e| e.to_string())?;
        }
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let key = wide(&format!("Software\\Classes\\AppUserModelId\\{app}"));
        for (name, value) in [("DisplayName", "Zendr".to_owned()), ("IconUri", icon.display().to_string())] {
            let (name, value) = (wide(name), wide(&value));
            // SAFETY: every string is NUL-terminated and outlives the call; the size is in bytes.
            let code = unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr(), REG_SZ, value.as_ptr().cast(), (value.len() * 2) as u32) };
            if code != 0 {
                return Err(format!("registry error {code}"));
            }
        }
        Ok(app)
    })
    .clone()
}

#[cfg(any(windows, test))]
fn escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\n' | '\t' => out.push(' '),
            // XML has no way to write the other control characters.
            c if c.is_control() => {}
            c => out.push(c),
        }
    }
    out
}

/// The text goes in as arguments, never as script.
#[cfg(target_os = "macos")]
fn post(title: &str, body: &str, _clicked: impl Fn() + Send + 'static) -> Result<(), String> {
    let script = "on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run";
    run(crate::spawn::command("/usr/bin/osascript").args(["-e", script, "--", title, body]))
}

#[cfg(all(unix, not(target_os = "macos")))]
fn post(title: &str, body: &str, _clicked: impl Fn() + Send + 'static) -> Result<(), String> {
    run(crate::spawn::command("notify-send").args(["--app-name=Zendr", "--", title, body]))
}

#[cfg(unix)]
fn run(command: &mut std::process::Command) -> Result<(), String> {
    let out = command.stdin(std::process::Stdio::null()).output().map_err(|e| e.to_string())?;
    if out.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&out.stderr).trim().to_owned()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sends_when_the_person_is_elsewhere_unless_told_otherwise() {
        assert!(wanted(None, false) && !wanted(None, true));
        assert!(wanted(Some("away"), false) && !wanted(Some("away"), true));
        assert!(wanted(Some("always"), true));
        assert!(!wanted(Some("off"), false));
    }

    #[test]
    fn a_telegram_alert_goes_to_the_person_only() {
        let v: serde_json::Value = serde_json::from_str(&telegram_args("Claude needs you", "say \"yes\"")).unwrap();
        assert_eq!((v["to"].as_str(), v["text"].as_str()), (Some("me"), Some("Claude needs you\nsay \"yes\"")));
    }

    #[test]
    fn a_title_cannot_become_markup() {
        assert_eq!(escape("a <b> & \"c\"\u{1b}[0m\nd"), "a &lt;b&gt; &amp; &quot;c&quot;[0m d");
    }
}
