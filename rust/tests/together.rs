//! Programs that end together with HubMods, played by copies of this program.

use std::fs;
use std::path::Path;
use std::process::{Child, Command};
use std::thread::sleep;
use std::time::{Duration, Instant};

use hubmods::together::Together;
use windows::Win32::System::JobObjects::{AssignProcessToJobObject, CreateJobObjectW};
use windows::Win32::System::Threading::GetCurrentProcess;

const PART: &str = "HUBMODS_PLAYS";
const LONG: Duration = Duration::from_secs(20);

#[allow(clippy::zombie_processes)] // an installer does not wait for what it starts
fn main() {
    match std::env::var(PART).as_deref() {
        Ok("hubmods") => {
            let mut together = Together::new(vec![std::env::args().nth(1).unwrap().into()]);
            let end = Instant::now() + LONG;
            while Instant::now() < end {
                together.look();
                sleep(Duration::from_millis(50));
            }
        }
        Ok("opens another") => {
            sleep(Duration::from_millis(700)); // by then it is taken in
            beats(Some(Path::new(&std::env::args().nth(1).unwrap())));
        }
        // Windows puts installers into a job, and what they start is in it too.
        Ok("installs") => {
            unsafe {
                let job = CreateJobObjectW(None, None).unwrap();
                AssignProcessToJobObject(job, GetCurrentProcess()).unwrap();
            }
            play(Path::new(&std::env::args().nth(1).unwrap()), "beats", None);
        }
        Ok("beats") => beats(None),
        _ => ends_with_it_but_not_what_they_opened(),
    }
}

/// Shows that it is alive in a file next to it, until it is told to stop.
fn beats(other: Option<&Path>) {
    let own = std::env::current_exe().unwrap();
    let _other = other.map(|other| play(other, "beats", None));
    let end = Instant::now() + LONG;
    let mut count = 0_u64;
    while Instant::now() < end && !own.with_extension("stop").exists() {
        count += 1;
        let _ = fs::write(own.with_extension("beat"), count.to_string());
        sleep(Duration::from_millis(20));
    }
}

fn play(program: &Path, part: &str, word: Option<&Path>) -> Child {
    let mut command = Command::new(program);
    command.env(PART, part).args(word).spawn().unwrap()
}

fn is_alive(program: &Path) -> bool {
    let beat = || fs::read_to_string(program.with_extension("beat")).unwrap_or_default();
    let before = beat();
    sleep(Duration::from_millis(300));
    beat() != before
}

fn ends_with_it_but_not_what_they_opened() {
    let own = std::env::current_exe().unwrap();
    let place = tempfile::tempdir().unwrap();
    let folder = place.path().join("Its Folder");
    fs::create_dir_all(folder.join("server")).unwrap();
    let copy = |to: std::path::PathBuf| {
        fs::copy(&own, &to).unwrap();
        to
    };
    let (program, server) = (copy(folder.join("program.exe")), copy(folder.join("server").join("server.exe")));
    let (uninstaller, browser) = (copy(folder.join("unins000.exe")), copy(place.path().join("browser.exe")));

    let mut running = play(&server, "beats", None); // was there first
    let mut hubmods = play(&own, "hubmods", Some(Path::new(&folder.to_string_lossy().to_uppercase())));
    let mut opens = play(&program, "opens another", Some(&browser));
    let mut leaves = play(&uninstaller, "beats", None);
    sleep(Duration::from_millis(1000));
    // The others are taken in already.
    let updated = copy(folder.join("updated.exe"));
    play(&own, "installs", Some(&updated)).wait().unwrap();
    sleep(Duration::from_millis(700));
    for each in [&program, &server, &updated, &uninstaller, &browser] {
        assert!(is_alive(each), "{} did not start", each.display());
    }

    hubmods.kill().unwrap(); // as the Task Manager does
    hubmods.wait().unwrap();
    sleep(Duration::from_millis(500));
    assert!(running.try_wait().unwrap().is_some(), "the server is still there");
    assert!(opens.try_wait().unwrap().is_some(), "the program is still there");
    assert!(!is_alive(&updated), "what an installer started is still there");
    assert!(is_alive(&browser), "what the program had opened is gone");
    assert!(is_alive(&uninstaller), "the uninstaller is gone");

    for each in [&uninstaller, &browser] {
        fs::write(each.with_extension("stop"), "").unwrap();
    }
    leaves.wait().unwrap();
    sleep(Duration::from_millis(300)); // the browser, or its file cannot be removed
    println!("test ends_with_it_but_not_what_they_opened ... ok");
}
