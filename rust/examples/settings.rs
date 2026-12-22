//! Prints the settings in a folder as Rust reads them, to compare with the Python version. Changes nothing.

fn main() {
    let folder = std::env::args_os().nth(1).expect("settings <folder>");
    let settings = hubmods::settings::Settings::load(folder.as_ref());
    println!("{}", serde_json::Value::Object(settings.values().clone()));
}
