//! What the phone app shows and does beyond a terminal's screen (remote.rs has the routes): the
//! desk as it is now, in one answer that waits until something changes, so the two stay in step.
//! It comes from the same shared state the window's own panels draw from (mods::shared): spaces
//! and their colours, what each agent asks, the queue, the inbox, how Claude Code starts.
//!
//! Everything here runs on the UI thread (window.rs `control`), except `watch`.

use crate::{mods, settings};
use serde_json::{Map, Value, json};
use std::hash::{Hash, Hasher};
use std::time::{Duration, Instant};

/// The most a phone waits for a change before it's told there was none.
pub const LONGEST: Duration = Duration::from_secs(25);
const LOOK: Duration = Duration::from_millis(400);
const INBOX: usize = 60;
const QUEUE: &str = "agent.queue";

/// Theme colours by name, as the phone's own theme uses them.
const COLORS: [&str; 21] = [
    "background", "chrome", "popover", "raised", "selected", "border", "input", "foreground", "muted", "dim", "accent", "accent_foreground", "working", "blocked", "done", "ansi1", "ansi2", "ansi3", "ansi4", "ansi5", "ansi6",
];

fn hex(name: &str) -> String {
    let p = gpui::Rgba::from(settings::color(name));
    let b = |v: f32| (v.clamp(0.0, 1.0) * 255.0).round() as u8;
    format!("#{:02x}{:02x}{:02x}{:02x}", b(p.a), b(p.r), b(p.g), b(p.b))
}

fn map(key: &str) -> Map<String, Value> {
    match mods::shared(key) {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    }
}

/// Agents the New session box offers, that are on this computer: what `start` may run.
fn agents() -> Vec<Value> {
    let all = map("new-menu.agents");
    all.get("").and_then(Value::as_array).into_iter().flatten().filter(|a| a["installed"] == json!(true) && a["run"].is_array()).cloned().collect()
}

/// The coordinator's terminal, when its agent runs.
fn coordinator(world: &Value) -> Option<String> {
    let id = map("coordinator").get("space")?.as_str()?.to_owned();
    let space = world["spaces"].as_array()?.iter().find(|s| s["id"] == json!(id))?;
    let mut terminals = space["tabs"].as_array()?.iter().flat_map(|t| t["terminals"].as_array().into_iter().flatten());
    terminals.find(|t| t["app"].is_string())?["terminal"].as_str().map(str::to_owned)
}

/// The desk now. `world`: what `herdr-app ls` answers.
pub fn desk(world: Value) -> Value {
    let inbox: Vec<Value> = match mods::shared("inbox.log") {
        Some(Value::Array(log)) => log
            .into_iter()
            .filter(|e| e["kind"] == json!("agent") && e["id"].is_string())
            .take(INBOX)
            .map(|e| json!({ "id": e["id"], "at": e["at"], "terminal": e["terminal"], "space": e["space_name"], "app": e["app"], "status": e["status"], "title": e["title"], "body": e["body"], "read": e["read"] == json!(true) }))
            .collect(),
        _ => Vec::new(),
    };
    let features = map("zendr.features");
    json!({
        "coordinator": { "terminal": coordinator(&world), "space": map("coordinator").get("space"), "always": features.get("coordinator_always") == Some(&json!(true)) },
        "spaces": world["spaces"],
        "colors": { "space": map("space.colors"), "agent": map("agent.colors") },
        "asks": map("agents.answers"),
        "says": map("agents.summaries"),
        "queue": if features.get("queue") == Some(&json!(false)) { Value::Null } else { Value::Object(map(QUEUE)) },
        "launch": map("claude.launch"),
        "agents": agents().iter().map(|a| json!({ "key": a["key"], "name": a["name"] })).collect::<Vec<_>>(),
        "inbox": inbox,
        "theme": { "dark": settings::get().dark, "colors": COLORS.iter().map(|n| ((*n).to_owned(), json!(hex(n)))).collect::<Map<_, _>>() },
    })
}

/// What a phone last saw, in a word: the same desk gives the same one.
pub fn rev(desk: &Value) -> String {
    let mut h = std::collections::hash_map::DefaultHasher::new();
    desk.to_string().hash(&mut h);
    format!("{:016x}", h.finish())
}

/// Looks until the desk isn't what the phone has (`since`), or `wait` is over.
pub fn watch(since: Option<&str>, wait: Duration, mut look: impl FnMut() -> (u16, Value)) -> (u16, Value) {
    let until = Instant::now() + wait.min(LONGEST);
    loop {
        let (code, mut desk) = look();
        if code != 200 {
            return (code, desk);
        }
        let now = rev(&desk);
        if since != Some(now.as_str()) {
            desk["rev"] = json!(now);
            return (200, desk);
        }
        if Instant::now() + LOOK > until {
            return (200, json!({ "rev": now, "same": true }));
        }
        std::thread::sleep(LOOK);
    }
}

fn text(v: &Value) -> Result<String, String> {
    let t = v.as_str().unwrap_or_default().trim().to_owned();
    if t.is_empty() || t.len() > 16 * 1024 { Err("text: 1 to 16384 bytes".into()) } else { Ok(t) }
}

/// A change the phone asks for: `queue`, `inbox` or `launch`. `now`: milliseconds, as the mods count.
pub fn change(cmd: &Value, now: u64) -> Result<Value, String> {
    match cmd["phone"].as_str().unwrap_or_default() {
        "queue" => {
            let terminal = cmd["terminal"].as_str().filter(|t| !t.is_empty()).ok_or("terminal: an address like t7")?;
            let mut all = map(QUEUE);
            let mut items = all.get(terminal).and_then(|q| q["items"].as_array()).cloned().unwrap_or_default();
            if let Some(id) = cmd["remove"].as_str() {
                items.retain(|i| i["id"] != json!(id));
            } else {
                if items.len() >= 50 {
                    return Err("That agent's queue is full.".into());
                }
                let mut item = json!({ "id": format!("{now}-p{}", items.len()), "text": text(&cmd["text"])? });
                if let Some(at) = cmd["at"].as_u64().filter(|at| *at > now) {
                    item["at"] = json!(at);
                }
                items.push(item);
            }
            if items.is_empty() {
                all.remove(terminal);
            } else {
                let name = cmd["name"].as_str().map(str::to_owned).or_else(|| all.get(terminal)?["name"].as_str().map(str::to_owned));
                all.insert(terminal.to_owned(), json!({ "name": name, "items": items }));
            }
            mods::set_shared(QUEUE.into(), Value::Object(all));
        }
        "inbox" => {
            let only: Option<Vec<&str>> = cmd["ids"].as_array().map(|a| a.iter().filter_map(Value::as_str).collect());
            if let Some(Value::Array(mut log)) = mods::shared("inbox.log") {
                for e in &mut log {
                    if e["kind"] == json!("agent") && only.as_ref().is_none_or(|ids| e["id"].as_str().is_some_and(|id| ids.contains(&id))) {
                        e["read"] = json!(true);
                    }
                }
                mods::set_shared("inbox.log".into(), Value::Array(log));
            }
        }
        "launch" => {
            let mut launch = map("claude.launch");
            for k in ["team", "skip"] {
                if let Some(on) = cmd[k].as_bool() {
                    launch.insert(k.into(), json!(on));
                }
            }
            mods::set_shared("claude.launch".into(), Value::Object(launch));
        }
        other => return Err(format!("no change called {other:?}")),
    }
    Ok(json!({ "ok": true }))
}

/// The tab.new that starts a session for the phone. `agent`: a key from `agents`, or none for a
/// shell. Only what the New session box offers here can be started by its key, never a command.
pub fn start(cmd: &Value) -> Result<Value, String> {
    let mut args = json!({ "focus": false });
    if let Some(s) = cmd["space"].as_str() {
        args["space"] = json!(s);
    }
    if let Some(key) = cmd["agent"].as_str() {
        let agent = agents().into_iter().find(|a| a["key"] == json!(key)).ok_or_else(|| format!("{key} isn't installed on this computer"))?;
        let mut argv: Vec<Value> = agent["run"].as_array().cloned().unwrap_or_default();
        if key == "claude" {
            let launch = map("claude.launch");
            let on = |k: &str| cmd[k].as_bool().unwrap_or(launch.get(k) == Some(&json!(true)));
            if on("team") {
                argv[0] = json!("tclaude");
            }
            let skip = json!("--dangerously-skip-permissions");
            if on("skip") && !argv.contains(&skip) {
                argv.push(skip);
            }
        }
        args["argv"] = Value::Array(argv);
    }
    Ok(args)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(key: &str, v: Value) {
        mods::set_shared(key.into(), v);
    }

    #[test]
    fn the_desk_changes_its_rev_only_when_it_changed() {
        let a = json!({ "spaces": [], "x": 1 });
        assert_eq!(rev(&a), rev(&a.clone()));
        assert_ne!(rev(&a), rev(&json!({ "spaces": [], "x": 2 })));
        let mut looks = 0;
        let (code, got) = watch(Some(&rev(&a)), Duration::from_secs(5), || {
            looks += 1;
            (200, if looks < 3 { a.clone() } else { json!({ "spaces": [1] }) })
        });
        assert_eq!((code, looks, got["spaces"].clone()), (200, 3, json!([1])));
        let (_, same) = watch(Some(&rev(&a)), Duration::ZERO, || (200, a.clone()));
        assert_eq!(same["same"], json!(true));
        assert_eq!(watch(None, Duration::ZERO, || (502, json!({ "error": "no" }))).0, 502);
    }

    #[test]
    fn a_phone_queues_reads_and_starts_only_what_is_offered() {
        set(QUEUE, json!({}));
        let queued = |t: &str| mods::shared(QUEUE).unwrap()[t]["items"].as_array().cloned().unwrap_or_default();
        change(&json!({ "phone": "queue", "terminal": "t1", "name": "Claude Code", "text": " then run the tests " }), 1000).unwrap();
        change(&json!({ "phone": "queue", "terminal": "t1", "text": "later", "at": 5000 }), 1001).unwrap();
        let items = queued("t1");
        assert_eq!((items[0]["text"].clone(), items[1]["at"].clone()), (json!("then run the tests"), json!(5000)));
        assert_eq!(mods::shared(QUEUE).unwrap()["t1"]["name"], json!("Claude Code"), "its name stays");
        change(&json!({ "phone": "queue", "terminal": "t1", "remove": items[0]["id"] }), 1002).unwrap();
        assert_eq!(queued("t1").len(), 1);
        assert!(change(&json!({ "phone": "queue", "terminal": "t1", "text": "  " }), 1003).is_err());
        assert!(change(&json!({ "phone": "settings" }), 0).is_err());

        set("inbox.log", json!([{ "id": "a", "kind": "agent", "read": false }, { "id": "b", "kind": "agent", "read": false }, { "id": "c", "kind": "toast", "read": false }]));
        change(&json!({ "phone": "inbox", "ids": ["a"] }), 0).unwrap();
        let read = |i: usize| mods::shared("inbox.log").unwrap()[i]["read"].clone();
        assert_eq!((read(0), read(1)), (json!(true), json!(false)));
        change(&json!({ "phone": "inbox" }), 0).unwrap();
        assert_eq!((read(1), read(2)), (json!(true), json!(false)), "the window's own notes aren't the phone's");

        set("new-menu.agents", json!({ "": [{ "key": "claude", "name": "Claude Code", "run": ["claude"], "installed": true }, { "key": "codex", "name": "Codex", "run": ["codex"], "installed": false }] }));
        change(&json!({ "phone": "launch", "team": true, "skip": false }), 0).unwrap();
        assert_eq!(start(&json!({ "agent": "claude", "space": "s1" })).unwrap(), json!({ "focus": false, "space": "s1", "argv": ["tclaude"] }));
        assert_eq!(start(&json!({ "agent": "claude", "team": false, "skip": true })).unwrap()["argv"], json!(["claude", "--dangerously-skip-permissions"]));
        assert!(start(&json!({ "agent": "codex" })).is_err());
        assert!(start(&json!({ "agent": "rm" })).is_err());
        assert_eq!(start(&json!({})).unwrap(), json!({ "focus": false }));
    }
}
