//! Starting with the computer. The system itself holds the setting, so what Settings shows is
//! what will happen: a value under the Run key on Windows, a LaunchAgent on macOS, an autostart
//! entry on Linux. `--background` in it starts Zendr in the tray, without its window.

use serde_json::{Value, json};

/// The argument that starts Zendr without showing its window.
pub const BACKGROUND: &str = "--background";

/// Whether it's on, and whether it starts in the background.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Start {
    pub on: bool,
    pub background: bool,
}

/// This build's own name: a copy that runs beside the installed one keeps its own setting.
fn name() -> String {
    std::env::var("HERDR_APP_ID").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "Zendr".into())
}

fn read(entry: Option<String>) -> Start {
    entry.map_or(Start::default(), |e| Start { on: true, background: e.contains(BACKGROUND) })
}

pub fn get() -> Start {
    read(imp::get(&name()))
}

pub fn set(start: Start) -> Result<(), String> {
    if !start.on {
        return imp::remove(&name());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    imp::write(&name(), &exe.to_string_lossy(), start.background)
}

/// For Settings (`shared("app.autostart")`).
pub fn publish() -> Value {
    let s = get();
    let v = json!({ "on": s.on, "background": s.background });
    crate::mods::set_shared("app.autostart".into(), v.clone());
    v
}

#[cfg(any(windows, test))]
fn run_line(exe: &str, background: bool) -> String {
    format!("\"{exe}\"{}", if background { format!(" {BACKGROUND}") } else { String::new() })
}

#[cfg(any(target_os = "macos", test))]
fn plist(label: &str, exe: &str, background: bool) -> String {
    let safe = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    let more = if background { format!("\t\t<string>{BACKGROUND}</string>\n") } else { String::new() };
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\">\n<dict>\n\t<key>Label</key>\n\t<string>{}</string>\n\t<key>ProgramArguments</key>\n\t<array>\n\t\t<string>{}</string>\n{more}\t</array>\n\t<key>RunAtLoad</key>\n\t<true/>\n</dict>\n</plist>\n",
        safe(label),
        safe(exe)
    )
}

#[cfg(any(all(unix, not(target_os = "macos")), test))]
fn desktop(exe: &str, background: bool) -> String {
    // The desktop entry format's own quoting.
    let quoted: String = exe.chars().flat_map(|c| if "\"`$\\".contains(c) { vec!['\\', c] } else { vec![c] }).collect::<String>().replace('%', "%%");
    format!("[Desktop Entry]\nType=Application\nName=Zendr\nExec=\"{quoted}\"{}\nTerminal=false\n", if background { format!(" {BACKGROUND}") } else { String::new() })
}

#[cfg(windows)]
mod imp {
    use windows_sys::Win32::Foundation::ERROR_FILE_NOT_FOUND;
    use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ, RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW};

    const RUN: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    pub fn get(name: &str) -> Option<String> {
        let (key, name) = (wide(RUN), wide(name));
        let mut text = vec![0u16; 1024];
        let mut bytes = (text.len() * 2) as u32;
        // SAFETY: every string is NUL-terminated; `bytes` is the buffer's size in bytes.
        let code = unsafe { RegGetValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(), text.as_mut_ptr().cast(), &mut bytes) };
        (code == 0).then(|| String::from_utf16_lossy(&text[..(bytes as usize / 2).saturating_sub(1)]))
    }

    pub fn write(name: &str, exe: &str, background: bool) -> Result<(), String> {
        let (key, name, value) = (wide(RUN), wide(name), wide(&super::run_line(exe, background)));
        // SAFETY: every string is NUL-terminated and outlives the call; the size is in bytes.
        let code = unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr(), REG_SZ, value.as_ptr().cast(), (value.len() * 2) as u32) };
        if code == 0 { Ok(()) } else { Err(format!("Windows didn't save it (registry error {code})")) }
    }

    pub fn remove(name: &str) -> Result<(), String> {
        let (key, name) = (wide(RUN), wide(name));
        // SAFETY: both strings are NUL-terminated.
        let code = unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr()) };
        if code == 0 || code == ERROR_FILE_NOT_FOUND { Ok(()) } else { Err(format!("Windows didn't save it (registry error {code})")) }
    }
}

#[cfg(unix)]
mod imp {
    use std::path::PathBuf;

    #[cfg(target_os = "macos")]
    fn file(name: &str) -> PathBuf {
        crate::mods::home().join("Library/LaunchAgents").join(format!("dev.zendr.{}.plist", name.to_lowercase()))
    }

    #[cfg(not(target_os = "macos"))]
    fn file(name: &str) -> PathBuf {
        let config = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).filter(|p| p.is_absolute()).unwrap_or_else(|| crate::mods::home().join(".config"));
        config.join("autostart").join(format!("{}.desktop", name.to_lowercase()))
    }

    pub fn get(name: &str) -> Option<String> {
        std::fs::read_to_string(file(name)).ok()
    }

    pub fn write(name: &str, exe: &str, background: bool) -> Result<(), String> {
        let path = file(name);
        #[cfg(target_os = "macos")]
        let text = super::plist(&format!("dev.zendr.{}", name.to_lowercase()), exe, background);
        #[cfg(not(target_os = "macos"))]
        let text = super::desktop(exe, background);
        std::fs::create_dir_all(path.parent().unwrap()).and_then(|()| std::fs::write(&path, text)).map_err(|e| e.to_string())
    }

    pub fn remove(name: &str) -> Result<(), String> {
        match std::fs::remove_file(file(name)) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_system_gets_an_entry_that_reads_back_as_it_was_set() {
        for background in [false, true] {
            for entry in [run_line("C:\\Program Files\\Zendr\\herdr-app.exe", background), plist("dev.zendr.zendr", "/Applications/A & B.app/x", background), desktop("/opt/zendr", background)] {
                assert_eq!(read(Some(entry.clone())), Start { on: true, background }, "{entry}");
            }
        }
        assert_eq!(read(None), Start::default());
        assert!(run_line("C:\\Program Files\\Z\\a.exe", false).starts_with("\"C:\\Program Files"), "a space in the path needs its quotes");
        assert!(plist("l", "/A & B", false).contains("/A &amp; B"));
        assert!(desktop("/a$b%c", false).contains("Exec=\"/a\\$b%%c\""));
    }
}
