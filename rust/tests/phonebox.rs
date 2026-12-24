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
    for stream in listener.incoming() {
        let (mut stream, mut question) = (stream.unwrap(), [0; 1024]);
        let length = stream.read(&mut question).unwrap_or(0);
        if question[..length].starts_with(b"GET /quit") {
            return;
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
    std::net::TcpStream::connect(("127.0.0.1", port)).unwrap().write_all(b"GET /quit").unwrap();
    std::thread::sleep(Duration::from_millis(200));
    assert_eq!(phonebox.state(), State::Stopped);
    println!("PhoneBox starts on a port of its own ... ok");
}
