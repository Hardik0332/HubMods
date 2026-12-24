//! Starting PhoneBox, played by this program itself: it saves a port and answers on it as PhoneBox does.

use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::time::Duration;

use hubmods::phonebox::{PhoneBox, State};
use hubmods::settings::WEB_PORT;

const FOLDER: &str = "HUBMODS_PLAYS_PHONEBOX";

fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    match std::env::var_os(FOLDER).map(PathBuf::from) {
        Some(folder) => play(&folder, &words),
        None => starts_on_a_port_of_its_own(),
    }
}

fn play(folder: &Path, words: &[String]) {
    if let [first, second, port] = words {
        assert_eq!([first.as_str(), second.as_str()], ["--print-install-dir", "--save-port"]);
        return fs::write(folder.join("config.json"), format!("{{\"port\": {port}}}")).unwrap();
    }
    assert!(words.is_empty());
    let settings: serde_json::Value = serde_json::from_slice(&fs::read(folder.join("config.json")).unwrap()).unwrap();
    let port = settings["port"].as_u64().unwrap();
    std::thread::sleep(Duration::from_millis(400)); // it takes a moment too
    let listener = TcpListener::bind(format!("127.0.0.1:{port}")).unwrap();
    fs::write(folder.join("running-port"), port.to_string()).unwrap();
    let mut version = 7;
    for stream in listener.incoming() {
        let (mut stream, mut question) = (stream.unwrap(), [0; 4096]);
        let length = stream.read(&mut question).unwrap_or(0);
        let question = String::from_utf8_lossy(&question[..length]).into_owned();
        if question.starts_with("GET /quit") {
            return;
        }
        if question.starts_with("GET /api/settings ") {
            let settings = fs::read_to_string(folder.join("config.json")).unwrap();
            let _ = write!(stream, "HTTP/1.1 200 OK\r\nX-Config-Version: {version}\r\n\r\n{settings}");
            if version == 7 {
                version = 8; // somebody else saves just then
            }
            continue;
        }
        if question.starts_with("PUT /api/settings ") {
            let (head, body) = question.split_once("\r\n\r\n").unwrap();
            let fits = head.contains(&format!("X-Config-Version: {version}"));
            if fits {
                fs::write(folder.join("config.json"), body).unwrap();
                version += 1;
            }
            let _ = write!(stream, "HTTP/1.1 {}\r\n\r\n{{}}", if fits { "200 OK" } else { "409 Conflict" });
            continue;
        }
        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{\"name\": \"PhoneBox\"}");
    }
}

fn starts_on_a_port_of_its_own() {
    let folder = tempfile::tempdir().unwrap();
    // SAFETY: there is no other thread yet.
    unsafe { std::env::set_var(FOLDER, folder.path()) };
    let phonebox = PhoneBox::at(folder.path().into(), std::env::current_exe().unwrap());
    assert_eq!(phonebox.state(), State::Stopped);
    assert_eq!(phonebox.start(), Ok(()));
    let State::Running(port) = phonebox.state() else { panic!("{:?}", phonebox.state()) };
    assert!(port != WEB_PORT && port >= 8770, "{port}");
    assert_eq!(phonebox.settings(), Some(format!("http://127.0.0.1:{port}/")));
    assert_eq!(phonebox.start(), Ok(())); // it runs, so nothing happens

    // The clock is changed, although somebody else saves at the same time, and all else stays.
    assert_eq!((phonebox.counts_to_12(), phonebox.count_to_12(true).is_err()), (None, true)); // no such setting
    let settings =
        format!("{{\"port\": {port}, \"display\": {{\"theme\": \"x\", \"hour12\": \"auto\"}}, \"night\": 0.02}}");
    fs::write(folder.path().join("config.json"), &settings).unwrap();
    assert_eq!(phonebox.counts_to_12(), None); // it follows Windows
    assert_eq!((phonebox.count_to_12(true), phonebox.counts_to_12()), (Ok(()), Some(true)));
    assert_eq!((phonebox.count_to_12(false), phonebox.counts_to_12()), (Ok(()), Some(false)));
    let saved = fs::read_to_string(folder.path().join("config.json")).unwrap();
    assert_eq!(saved, settings.replace("\"auto\"", "false").replace(": ", ":").replace(", ", ","));
    std::net::TcpStream::connect(("127.0.0.1", port)).unwrap().write_all(b"GET /quit").unwrap();
    std::thread::sleep(Duration::from_millis(200));
    assert_eq!(phonebox.state(), State::Stopped);
    assert!(phonebox.count_to_12(true).unwrap_err().contains("not running"));
    println!("PhoneBox starts on a port of its own ... ok");
}
