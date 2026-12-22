//! Keeps profiles linked to apps whose folder name changes with every update.
//!
//! Discord, for example, runs from Discord\app-1.0.9274\Discord.exe. The Elgato app switches
//! profiles only on an exact match, so an update breaks the link. The Discord\Discord.exe it
//! offers in its own list never matches at all.

use std::time::Duration;

use log::{info, warn};
use serde_json::{Value, json};
use tokio::time::sleep;
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
use windows::core::PWSTR;

use crate::elgato::{ConnectorError, StreamDeck};

pub const POLL: Duration = Duration::from_millis(500);

/// Path of the program whose window is in front, or nothing if Windows won't say.
pub fn front_program() -> String {
    let (mut path, mut number) = (vec![0_u16; 32768], 0);
    let mut length = path.len() as u32;
    unsafe {
        GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut number));
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, number) else { return String::new() };
        let found = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut length);
        let _ = CloseHandle(process);
        if found.is_err() {
            return String::new();
        }
    }
    String::from_utf16_lossy(&path[..length as usize])
}

/// The folder and the program of a path like Discord\app-1.0.9274\Discord.exe.
fn versioned(path: &str) -> Option<(&str, &str)> {
    let (folder, program) = path.rsplit_once('\\')?;
    let (root, version) = folder.rsplit_once('\\')?;
    let numbers = version.get(..4).filter(|start| start.eq_ignore_ascii_case("app-")).map(|_| &version[4..])?;
    let numbered = !numbers.is_empty() && numbers.bytes().all(|each| each == b'.' || each.is_ascii_digit());
    (numbered && !root.is_empty() && program.len() > 4 && program.to_lowercase().ends_with(".exe"))
        .then_some((root, program))
}

/// Whether `linked` means the app that is `running`, but at another path.
pub fn is_outdated(linked: &str, running: &str) -> bool {
    let Some((root, program)) = versioned(running) else { return false };
    if linked.to_lowercase() == running.to_lowercase() {
        return false;
    }
    let starter = format!("{root}\\{program}");
    let meant = versioned(linked).map_or(linked.into(), |(root, program)| format!("{root}\\{program}"));
    meant.to_lowercase() == starter.to_lowercase()
}

/// The id of our deck in Stream Deck.
pub fn find_deck<'a>(devices: &'a Value, serial: &str) -> Option<&'a Value> {
    let mut all = devices["devices"].as_array().into_iter().flatten();
    all.find(|device| device["id"].as_str().is_some_and(|id| id.contains(serial)))
}

pub async fn repair(stream_deck: &impl StreamDeck, serial: &str, running: &str) -> Result<(), ConnectorError> {
    let devices = stream_deck.call("device_list", json!({})).await?;
    let Some(device) = find_deck(&devices, serial) else { return Ok(()) };
    let profiles = stream_deck.call("profile_list", json!({"device_id": device["id"]})).await?;
    for profile in profiles["profiles"].as_array().into_iter().flatten() {
        if !is_outdated(profile["app_path"].as_str().unwrap_or(""), running) {
            continue;
        }
        let id = &profile["id"];
        stream_deck.call("profile_set_app", json!({"profile_id": id, "app_path": running})).await?;
        info!("profile {} now follows {running}", profile["name"].as_str().unwrap_or("without a name"));
        // The Elgato app looks at links only when another window comes to the front, so show
        // the profile for the window that is there already.
        let layers = stream_deck.call("layer_list", json!({"profile_id": id})).await?;
        let first = &layers["layers"][0]["id"];
        stream_deck.call("profile_switch", json!({"profile_id": id, "layer_id": first})).await?;
    }
    Ok(())
}

/// Checks the links each time a window of a versioned app comes to the front.
/// Until it is cancelled, or `front` has nothing more to say.
pub async fn watch(
    stream_deck: &impl StreamDeck,
    serial: impl Fn() -> String,
    mut front: impl FnMut() -> Option<String>,
    poll: Duration,
) {
    if !stream_deck.exists() {
        warn!("cannot keep app links up to date: this Stream Deck has no connector");
        return std::future::pending().await;
    }
    let mut previous = String::new();
    while let Some(running) = front() {
        if running != previous
            && versioned(&running).is_some()
            && let Err(error) = repair(stream_deck, &serial(), &running).await
        {
            warn!("could not check the app links: {error}");
        }
        previous = running;
        sleep(poll).await;
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;

    const NEW: &str = r"C:\Users\me\AppData\Local\Discord\app-1.0.9300\Discord.exe";
    const OLD: &str = r"C:\Users\me\AppData\Local\Discord\app-1.0.9274\Discord.exe";
    const STARTER: &str = r"C:\Users\me\AppData\Local\Discord\Discord.exe";
    const DECK: &str = "@(1)[4057/108/ND1]";

    struct Fake {
        paths: Mutex<Vec<(&'static str, String)>>,
        calls: Mutex<Vec<(String, Value)>>,
        fail: Mutex<bool>,
    }

    impl Fake {
        fn new(paths: &[(&'static str, &str)]) -> Self {
            let paths = paths.iter().map(|(name, path)| (*name, String::from(*path))).collect();
            Self { paths: Mutex::new(paths), calls: Mutex::default(), fail: Mutex::new(false) }
        }
        fn path(&self, name: &str) -> String {
            self.paths.lock().unwrap().iter().find(|(each, _)| *each == name).unwrap().1.clone()
        }
    }

    impl StreamDeck for Fake {
        fn exists(&self) -> bool {
            true
        }
        async fn call(&self, tool: &str, arguments: Value) -> Result<Value, ConnectorError> {
            if *self.fail.lock().unwrap() {
                return Err(ConnectorError("no answer".into()));
            }
            match tool {
                "device_list" => return Ok(json!({"devices": [{"id": "@(1)[other]"}, {"id": DECK}]})),
                "profile_list" => {
                    assert_eq!(arguments, json!({"device_id": DECK}));
                    let paths = self.paths.lock().unwrap();
                    let all: Vec<_> =
                        paths.iter().map(|(name, path)| json!({"id": name, "name": name, "app_path": path})).collect();
                    return Ok(json!({"profiles": all}));
                }
                "layer_list" => return Ok(json!({"layers": [{"id": "first"}, {"id": "second"}]})),
                "profile_set_app" => {
                    let mut paths = self.paths.lock().unwrap();
                    let place = paths.iter_mut().find(|(name, _)| arguments["profile_id"] == *name).unwrap();
                    place.1 = arguments["app_path"].as_str().unwrap().into();
                }
                _ => {}
            }
            self.calls.lock().unwrap().push((tool.into(), arguments));
            Ok(json!({"ok": true}))
        }
    }

    #[test]
    fn knows_an_outdated_link() {
        for (linked, running, wanted) in [
            (OLD, NEW, true),
            (STARTER, NEW, true),
            (&OLD.to_uppercase(), NEW, true),
            (NEW, NEW, false),
            (&NEW.to_lowercase(), NEW, false),
            ("", NEW, false),
            ("*", NEW, false),
            (&OLD.replace("Discord.exe", "Update.exe"), NEW, false),
            (&OLD.replace(r"Local\Discord", r"Local\DiscordPTB"), NEW, false),
            (r"C:\Windows\notepad.exe", r"C:\Other\notepad.exe", false),
        ] {
            assert_eq!(is_outdated(linked, running), wanted, "{linked} {running}");
        }
    }

    #[tokio::test]
    async fn repairs_only_what_is_outdated() {
        let fake = Fake::new(&[("start", "*"), ("chat", OLD), ("other", r"C:\other.exe")]);
        repair(&fake, "ND1", NEW).await.unwrap();
        let wanted = [
            (String::from("profile_set_app"), json!({"profile_id": "chat", "app_path": NEW})),
            (String::from("profile_switch"), json!({"profile_id": "chat", "layer_id": "first"})),
        ];
        assert_eq!(std::mem::take(&mut *fake.calls.lock().unwrap()), wanted);
        repair(&fake, "ND1", NEW).await.unwrap();
        repair(&fake, "unknown", NEW).await.unwrap();
        assert_eq!(*fake.calls.lock().unwrap(), []);
    }

    #[tokio::test]
    async fn survives_a_failure_and_tries_again_next_time() {
        let fake = Fake::new(&[("chat", OLD)]);
        *fake.fail.lock().unwrap() = true;
        let mut seen = [NEW, NEW, "other", NEW, NEW].into_iter();
        let front = || {
            let path = seen.next()?;
            if path == "other" {
                *fake.fail.lock().unwrap() = false;
            }
            Some(path.into())
        };
        watch(&fake, || "ND1".into(), front, Duration::ZERO).await;
        assert_eq!(fake.path("chat"), NEW);
    }

    #[test]
    fn sees_the_program_in_front() {
        let path = front_program();
        assert!(path.is_empty() || path.to_lowercase().ends_with(".exe"), "{path}");
    }
}
