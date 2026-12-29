//! What the user can change, saved in settings.json, and made-up serial numbers.
//!
//! The files are those of the Python version, so that an update loses nothing.

use std::fs;
use std::net::Ipv4Addr;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};

use crate::clock::Rule;
use crate::models::Model;
use crate::secrets::below;
use crate::stream::PANEL;

pub const WEB_PORT: u16 = 8765;

fn defaults() -> Map<String, Value> {
    let values = json!({
        "layout": "xl", // a model id, or "custom"
        "custom": [6, 3], // columns and rows of the custom layout
        "gap": 12, // pixels between keys on the Hub
        "radius": 14, // percent
        "background": "#000000",
        // The dim clock: never, night (between the two times) or always, after so many
        // minutes without a touch.
        "clock": {"when": "never", "after": 5, "from": "23:00", "to": "07:00"},
        "hub": {"host": "", "name": "", "id": ""}, // the id stays when the address changes
        "show": true, // keep the deck on the Hub
        "mode": "deck", // what the screens show: the "deck", a Windows screen ("display"), the "panel" or "dashhub"
        // The Windows screen to show ("" = the main one, "virtual" = the extra one), whether
        // touches go back, the quality of the pictures in percent, and whether the deck has a
        // button to switch over.
        "display": {"monitor": "", "touch": true, "quality": 70, "button": false},
        // Whether the screens have buttons to switch to the panel and away, how large all on it is,
        // in percent, and whether screens draw it themselves instead of getting pictures of it.
        "panel": {"button": false, "zoom": 125, "direct": true},
        "dashhub": {"button": false}, // whether the screens have buttons to switch to it and away
        "button_offered": false, // whether the display's button was turned on once, or the user decided about it
        "dashhub_offered": false, // the same for the button of DashHub
        "place": null, // where the extra monitor is on the desktop: [left, top], once Windows has placed it
        "screens": [], // allowed browsers: {id, name, key}, where key is the fingerprint of a secret
        "look_for_updates": true, // of HubMods, PhoneBox and DashHub
        "told_updates": {}, // the version of each that the user was told about
        "setup_done": false, // whether the first-start guide is finished
        "distro": "", // WSL distribution for the relay; "" = find one
    });
    let Value::Object(values) = values else { unreachable!("it is one") };
    values
}

/// What the screens show.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Deck,
    Display,
    Panel,
    DashHub,
}

impl Mode {
    pub const ALL: [Self; 4] = [Self::Deck, Self::Display, Self::Panel, Self::DashHub];

    /// Its name in the settings and for the pages.
    pub fn name(self) -> &'static str {
        match self {
            Self::Deck => "deck",
            Self::Display => "display",
            Self::Panel => "panel",
            Self::DashHub => "dashhub",
        }
    }

    pub fn find(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|mode| mode.name() == name)
    }
}

/// The "display" setting.
#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct DisplayChoice {
    pub monitor: String,
    pub touch: bool,
    pub quality: u8,
    pub button: bool,
}

/// The "hub" setting.
#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct HubChoice {
    pub host: String,
    pub name: String,
    pub id: String,
}

fn whole(value: &Value, low: i64, high: i64) -> bool {
    value.as_i64().is_some_and(|number| (low..=high).contains(&number))
}

fn is_time(value: &Value) -> bool {
    let Some(text) = value.as_str() else { return false };
    let shape = text.len() == 5
        && text.bytes().enumerate().all(|(at, each)| (at == 2) == (each == b':') && (at == 2 || each.is_ascii_digit()));
    shape && text[..2] <= *"23" && text[3..] <= *"59"
}

fn is_colour(text: &str) -> bool {
    text.strip_prefix('#')
        .is_some_and(|digits| digits.len() == 6 && digits.bytes().all(|each| each.is_ascii_hexdigit()))
}

fn is_uuid(text: &str) -> bool {
    let digits: String = text.replace("urn:", "").replace("uuid:", "").replace(['{', '}', '-'], "");
    digits.len() == 32 && digits.bytes().all(|each| each.is_ascii_hexdigit())
}

/// The parts of an object with exactly these names.
fn parts<'a, const COUNT: usize>(value: &'a Value, names: [&str; COUNT]) -> Option<[&'a Value; COUNT]> {
    let object = value.as_object().filter(|object| object.len() == COUNT)?;
    let mut found = [value; COUNT];
    for (place, name) in found.iter_mut().zip(names) {
        *place = object.get(name)?;
    }
    Some(found)
}

fn check(name: &str, value: &Value) -> bool {
    let text = value.as_str();
    let list = value.as_array();
    match name {
        "layout" => text.is_some_and(|id| id == "custom" || Model::find(id).is_some()),
        "custom" => {
            let xl = &crate::models::MODELS[0];
            list.is_some_and(|list| matches!(&list[..], [columns, rows] if whole(columns, 1, xl.columns.into()) && whole(rows, 1, xl.rows.into())))
        }
        "gap" => whole(value, 0, 40),
        "radius" => whole(value, 0, 50),
        "background" => text.is_some_and(is_colour),
        "clock" => parts(value, ["when", "after", "from", "to"]).is_some_and(|[when, after, from, to]| {
            when.as_str().is_some_and(|when| ["never", "night", "always"].contains(&when))
                && whole(after, 1, 240)
                && is_time(from)
                && is_time(to)
        }),
        "hub" => parts(value, ["host", "name", "id"]).is_some_and(|[host, name, id]| {
            host.as_str().is_some_and(|host| host.is_empty() || host.parse::<Ipv4Addr>().is_ok())
                && name.is_string()
                && id.as_str().is_some_and(|id| id.is_empty() || is_uuid(id))
        }),
        "mode" => text.is_some_and(|mode| Mode::find(mode).is_some()),
        "display" => {
            parts(value, ["monitor", "touch", "quality", "button"]).is_some_and(|[monitor, touch, quality, button]| {
                monitor.is_string() && touch.is_boolean() && whole(quality, 30, 95) && button.is_boolean()
            })
        }
        "panel" => parts(value, ["button", "zoom", "direct"])
            .is_some_and(|[button, zoom, direct]| button.is_boolean() && whole(zoom, 100, 200) && direct.is_boolean()),
        "dashhub" => parts(value, ["button"]).is_some_and(|[button]| button.is_boolean()),
        "place" => {
            value.is_null()
                || list.is_some_and(|list| list.len() == 2 && list.iter().all(|each| whole(each, -100_000, 100_000)))
        }
        "screens" => list.is_some_and(|list| {
            list.len() <= 100
                && list.iter().all(|each| {
                    parts(each, ["id", "name", "key"]).is_some_and(|texts| texts.iter().all(|text| text.is_string()))
                })
        }),
        "told_updates" => value.as_object().is_some_and(|told| told.len() <= 10 && told.values().all(Value::is_string)),
        "show" | "setup_done" | "look_for_updates" | "button_offered" | "dashhub_offered" => value.is_boolean(),
        "distro" => value.is_string(),
        _ => false,
    }
}

/// The value to store, or what is wrong with it.
fn checked(name: &str, mut value: Value) -> Result<Value, String> {
    if name == "hub"
        && let Some(hub) = value.as_object_mut()
    {
        hub.entry("id").or_insert_with(|| "".into()); // versions up to 0.1.2 did not save it
    }
    if name == "panel"
        && let Some(panel) = value.as_object_mut()
    {
        panel.entry("zoom").or_insert_with(|| 125.into()); // 0.8.0 had none
        panel.entry("direct").or_insert_with(|| true.into()); // nor had 0.11.0 this
    }
    if check(name, &value) { Ok(value) } else { Err(format!("{name} cannot be {value}")) }
}

pub struct Settings {
    path: PathBuf,
    serials: PathBuf,
    values: Map<String, Value>,
}

impl Settings {
    pub fn load(folder: &Path) -> Self {
        let path = folder.join("settings.json");
        let mut values = defaults();
        for (name, value) in read(&path) {
            // Edited by hand or from another version: keep the default.
            if let Ok(value) = checked(&name, value) {
                values.insert(name, value);
            }
        }
        Self { path, serials: folder.join("serials.json"), values }
    }

    /// All of them, as the window gets them.
    pub fn values(&self) -> &Map<String, Value> {
        &self.values
    }

    /// Stores all changes, or none of them if one is wrong or they cannot be saved.
    pub fn update(&mut self, changes: Map<String, Value>) -> Result<(), String> {
        let mut values = self.values.clone();
        for (name, value) in changes {
            let value = checked(&name, value)?;
            values.insert(name, value);
        }
        if values["display"]["button"] != self.values["display"]["button"] {
            values.insert("button_offered".into(), true.into()); // decided, so it stays that way
        } else if (values["mode"] == "display") != (self.values["mode"] == "display")
            && values["button_offered"] == false
        {
            // To the display, or away from one that was used before this existed.
            offer_button(&mut values);
        }
        if values["dashhub"]["button"] != self.values["dashhub"]["button"] {
            values.insert("dashhub_offered".into(), true.into());
        } else if (values["mode"] == "dashhub") != (self.values["mode"] == "dashhub")
            && values["dashhub_offered"] == false
            && (values["display"]["button"] == true || values["panel"]["button"] == true)
        {
            // Who switches with buttons wants to reach this one, too.
            values["dashhub"]["button"] = true.into();
            values.insert("dashhub_offered".into(), true.into());
        }
        write(&self.path, &values)?;
        self.values = values;
        Ok(())
    }

    /// A setting in its own type. All were checked when they were stored.
    fn get<T: DeserializeOwned>(&self, name: &str) -> T {
        serde_json::from_value(self.values[name].clone()).expect("a checked setting has the right form")
    }

    pub fn clock(&self) -> Rule {
        self.get("clock")
    }

    pub fn display(&self) -> DisplayChoice {
        self.get("display")
    }

    pub fn hub(&self) -> HubChoice {
        self.get("hub")
    }

    pub fn screens(&self) -> Vec<crate::screens::Known> {
        self.get("screens")
    }

    pub fn place(&self) -> Option<(i32, i32)> {
        self.get("place")
    }

    pub fn show(&self) -> bool {
        self.get("show")
    }

    pub fn mode(&self) -> Mode {
        self.values["mode"].as_str().and_then(Mode::find).unwrap_or(Mode::Deck)
    }

    /// What the screens have buttons for. From the display there is always a way back to the
    /// deck. Who only uses the panel or DashHub, and no buttons, sees none.
    pub fn ways(&self) -> Vec<Mode> {
        let button = |mode: Mode| self.values.get(mode.name()).is_some_and(|its| its["button"] == true);
        let now = self.mode();
        if matches!(now, Mode::Panel | Mode::DashHub) && !Mode::ALL.into_iter().any(button) {
            return vec![];
        }
        let wanted = |mode: &Mode| *mode != now && (*mode == Mode::Deck || button(*mode));
        Mode::ALL.into_iter().filter(wanted).collect()
    }

    /// How large all on the panel is, in percent.
    pub fn zoom(&self) -> u8 {
        self.values["panel"]["zoom"].as_u64().and_then(|zoom| zoom.try_into().ok()).unwrap_or(100)
    }

    /// Whether screens draw the panel themselves, if they can.
    pub fn direct(&self) -> bool {
        self.values["panel"]["direct"] == true
    }

    /// What pictures are sent of: the chosen Windows screen, or the panel, where touches always count.
    pub fn pictures(&self) -> DisplayChoice {
        let choice = self.display();
        match self.mode() {
            Mode::Panel => DisplayChoice { monitor: PANEL.into(), touch: true, ..choice },
            _ => choice,
        }
    }

    pub fn distro(&self) -> String {
        self.get("distro")
    }

    /// How the page looks: gap, radius and background.
    pub fn look(&self) -> Map<String, Value> {
        ["gap", "radius", "background"].into_iter().map(|name| (name.into(), self.values[name].clone())).collect()
    }

    /// The Stream Deck to emulate. A custom grid is a part of the XL's.
    pub fn model(&self) -> &'static Model {
        self.values["layout"].as_str().and_then(Model::find).unwrap_or(&crate::models::MODELS[0])
    }

    /// Columns and rows shown on the Hub.
    pub fn grid(&self) -> (u8, u8) {
        if self.values["layout"] == "custom" { self.get("custom") } else { (self.model().columns, self.model().rows) }
    }

    /// Made up on first use. The Elgato app ties profiles to it, so it must never change.
    pub fn serial(&self, name: &str) -> Result<String, String> {
        const ALPHABET: &[u8; 36] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        let mut serials = read(&self.serials);
        if let Some(serial) = serials.get(name).and_then(Value::as_str) {
            return Ok(serial.into());
        }
        let made: String = (0..12).map(|_| char::from(ALPHABET[below(36) as usize])).collect();
        serials.insert(name.into(), format!("ND{made}").into());
        write(&self.serials, &serials)?;
        Ok(format!("ND{made}"))
    }
}

/// Who has used the display wants a way back to it from the deck. Only once, so that the user
/// can turn it off.
fn offer_button(values: &mut Map<String, Value>) {
    values["display"]["button"] = true.into();
    values.insert("button_offered".into(), true.into());
}

fn read(path: &Path) -> Map<String, Value> {
    let text = fs::read(path).unwrap_or_default();
    match serde_json::from_slice(&text) {
        Ok(Value::Object(values)) => values,
        _ => Map::new(),
    }
}

/// Never leaves a half-written file.
fn write(path: &Path, values: &Map<String, Value>) -> Result<(), String> {
    let draft = path.with_extension("tmp");
    let text = serde_json::to_vec_pretty(values).expect("these values can always be written");
    path.parent()
        .map_or(Ok(()), fs::create_dir_all)
        .and_then(|()| fs::write(&draft, text))
        .and_then(|()| fs::rename(&draft, path))
        .map_err(|error| format!("cannot save {}: {error}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn changes(value: Value) -> Map<String, Value> {
        value.as_object().unwrap().clone()
    }

    #[test]
    fn saved_and_loaded() {
        let folder = tempfile::tempdir().unwrap();
        let folder = folder.path().join("new");
        let mut settings = Settings::load(&folder);
        assert_eq!(*settings.values(), defaults());
        let hub = json!({"host": "10.0.0.5", "name": "Küche", "id": "3083479e-0000-4000-8000-000000000001"});
        settings.update(changes(json!({"layout": "custom", "custom": [4, 3], "hub": hub}))).unwrap();
        let mut again = Settings::load(&folder);
        assert_eq!(again.values(), settings.values());
        assert_eq!((again.model().id, again.grid(), again.hub().name), ("xl", (4, 3), "Küche".into()));
        again.update(changes(json!({"layout": "mk2", "place": [-1024, 0]}))).unwrap();
        assert_eq!((again.model().id, again.grid(), again.place()), ("mk2", (5, 3), Some((-1024, 0))));
        // Every one can be read in its own type.
        let _ = (again.clock(), again.display(), again.screens(), again.show(), again.mode(), again.distro());
        assert_eq!(again.look(), changes(json!({"gap": 12, "radius": 14, "background": "#000000"})));
    }

    #[test]
    fn wrong_changes_change_nothing() {
        let folder = tempfile::tempdir().unwrap();
        let mut settings = Settings::load(folder.path());
        let night = |name: &str, value: Value| {
            let mut clock = json!({"when": "night", "after": 5, "from": "23:00", "to": "07:00"});
            clock[name] = value;
            json!({"clock": clock})
        };
        let screen = json!({"id": "a", "name": "Echo Show", "key": "b"});
        for wrong in [
            json!({"layout": "xxl"}),
            json!({"layout": ["xl"]}),
            json!({"custom": [9, 1]}),
            json!({"custom": [0, 1]}),
            json!({"custom": [true, 1]}),
            json!({"custom": [1]}),
            json!({"gap": "12"}),
            json!({"gap": 41}),
            json!({"gap": 1.5}),
            json!({"radius": -1}),
            json!({"background": "red"}),
            json!({"background": "#00000g"}),
            json!({"hub": {"host": "evil.example", "name": ""}}),
            json!({"hub": {"host": "10.0.0.5"}}),
            json!({"hub": {"host": "10.0.0.5", "name": "", "id": "mine"}}),
            json!({"show": 1}),
            json!({"mode": "tv"}),
            json!({"look_for_updates": 1}),
            json!({"told_updates": {"HubMods": 1}}),
            json!({"dashhub": {"button": "yes"}}),
            json!({"panel": {"button": 1}}),
            json!({"panel": {}}),
            json!({"panel": {"button": true, "zoom": 90}}),
            json!({"panel": {"button": true, "zoom": "125"}}),
            json!({"panel": {"button": true, "zoom": 125, "direct": "yes"}}),
            json!({"unknown": 1}),
            json!({"gap": 5, "radius": 99}),
            night("when", "noon".into()),
            night("after", 0.into()),
            night("from", "24:00".into()),
            night("to", "7:00".into()),
            json!({"clock": {"when": "night"}}),
            json!({"place": [1]}),
            json!({"place": [1, "2"]}),
            json!({"screens": "x"}),
            json!({"screens": [1]}),
            json!({"screens": [screen, {"id": "a"}]}),
            json!({"display": {"monitor": "", "touch": 1, "quality": 70, "button": false}}),
        ] {
            assert!(settings.update(changes(wrong.clone())).is_err(), "{wrong}");
        }
        assert_eq!(*settings.values(), defaults());
        settings.update(changes(json!({"screens": [screen]}))).unwrap();
        assert_eq!(Settings::load(folder.path()).screens()[0].name, "Echo Show");
    }

    #[test]
    fn hub_saved_before_it_had_an_id() {
        let folder = tempfile::tempdir().unwrap();
        fs::write(folder.path().join("settings.json"), r#"{"hub": {"host": "10.0.0.5", "name": "Hub"}}"#).unwrap();
        let hub = Settings::load(folder.path()).hub();
        assert_eq!(hub, HubChoice { host: "10.0.0.5".into(), name: "Hub".into(), id: String::new() });
    }

    #[test]
    fn damaged_file() {
        let folder = tempfile::tempdir().unwrap();
        for text in ["", "{", "[1]", r#"{"gap": "x", "radius": 20, "old": 1}"#] {
            fs::write(folder.path().join("settings.json"), text).unwrap();
            assert_eq!(Settings::load(folder.path()).values()["gap"], 12);
        }
        let settings = Settings::load(folder.path());
        assert_eq!((&settings.values()["radius"], settings.values().get("old")), (&json!(20), None));
    }

    #[test]
    fn the_first_use_of_the_display_brings_the_button_once() {
        let folder = tempfile::tempdir().unwrap();
        let mut settings = Settings::load(folder.path());
        settings.update(changes(json!({"gap": 5}))).unwrap();
        assert!(!settings.display().button); // who only uses the deck never sees it
        settings.update(changes(json!({"mode": "display"}))).unwrap();
        assert!(settings.display().button && Settings::load(folder.path()).display().button);
        let without = json!({"display": {"monitor": "", "touch": true, "quality": 70, "button": false}});
        settings.update(changes(without.clone())).unwrap();
        settings.update(changes(json!({"mode": "deck"}))).unwrap();
        settings.update(changes(json!({"mode": "display"}))).unwrap();
        assert!(!settings.display().button); // the user turned it off
        // On the display since a version that did not know this.
        let folder = tempfile::tempdir().unwrap();
        let old = json!({"mode": "display", "display": {"monitor": "", "touch": true, "quality": 70, "button": false}});
        fs::write(folder.path().join("settings.json"), old.to_string()).unwrap();
        let mut settings = Settings::load(folder.path());
        settings.update(changes(json!({"mode": "deck"}))).unwrap();
        assert!(settings.display().button);
        // Decided before the display was used for the first time.
        let folder = tempfile::tempdir().unwrap();
        let mut settings = Settings::load(folder.path());
        let mut with = without.clone();
        with["display"]["button"] = true.into();
        settings.update(changes(with)).unwrap();
        settings.update(changes(without)).unwrap();
        settings.update(changes(json!({"mode": "display"}))).unwrap();
        assert!(!settings.display().button);
    }

    #[test]
    fn dashhub_joins_the_buttons_that_are_used() {
        let folder = tempfile::tempdir().unwrap();
        let mut settings = Settings::load(folder.path());
        let mut ways = |value: Value| {
            settings.update(changes(value)).unwrap();
            settings.ways()
        };
        // Alone it has none and gets none.
        assert_eq!(ways(json!({"mode": "dashhub"})), []);
        assert_eq!(ways(json!({"mode": "deck"})), []);
        // With another one it can be left, and reached again.
        assert_eq!(ways(json!({"panel": {"button": true}})), [Mode::Panel]);
        assert_eq!(ways(json!({"mode": "dashhub"})), [Mode::Deck, Mode::Panel]);
        assert_eq!(ways(json!({"mode": "panel"})), [Mode::Deck, Mode::DashHub]);
        assert_eq!(ways(json!({"mode": "deck"})), [Mode::Panel, Mode::DashHub]);
        // The user does not want it, which stays so. There still is a way out of it.
        assert_eq!(ways(json!({"dashhub": {"button": false}})), [Mode::Panel]);
        assert_eq!(ways(json!({"mode": "dashhub"})), [Mode::Deck, Mode::Panel]);
        assert_eq!(ways(json!({"mode": "panel"})), [Mode::Deck]);

        // It was shown before this existed.
        let old = json!({"mode": "dashhub", "panel": {"button": true, "zoom": 100, "direct": true}});
        fs::write(folder.path().join("settings.json"), old.to_string()).unwrap();
        let mut settings = Settings::load(folder.path());
        assert_eq!(settings.ways(), [Mode::Deck, Mode::Panel]);
        settings.update(changes(json!({"mode": "deck"}))).unwrap();
        assert_eq!(settings.ways(), [Mode::Panel, Mode::DashHub]);
    }

    #[test]
    fn the_panel_stands_alone_unless_the_user_wants_buttons() {
        let folder = tempfile::tempdir().unwrap();
        let mut settings = Settings::load(folder.path());
        let mut ways = |value: Value| {
            settings.update(changes(value)).unwrap();
            (settings.mode(), settings.ways())
        };
        assert_eq!(ways(json!({"mode": "panel"})), (Mode::Panel, vec![]));
        assert_eq!(ways(json!({"mode": "deck"})), (Mode::Deck, vec![])); // nor does it bring the display's
        assert_eq!(ways(json!({"panel": {"button": true}})), (Mode::Deck, vec![Mode::Panel]));
        assert_eq!(ways(json!({"mode": "display"})), (Mode::Display, vec![Mode::Deck, Mode::Panel]));
        assert_eq!(ways(json!({"mode": "panel"})), (Mode::Panel, vec![Mode::Deck, Mode::Display]));
        settings.update(changes(json!({"panel": {"button": true, "zoom": 150}}))).unwrap();
        assert_eq!((settings.zoom(), Settings::load(folder.path()).zoom()), (150, 150));
        // Screens draw it themselves, also after an update, until the user does not want that.
        assert!(settings.direct() && Settings::load(folder.path()).direct());
        settings.update(changes(json!({"panel": {"button": true, "zoom": 150, "direct": false}}))).unwrap();
        assert!(!settings.direct());
        // Its touches count, whatever was chosen for the display.
        let display = json!({"monitor": "B", "touch": false, "quality": 85, "button": false});
        settings.update(changes(json!({"display": display}))).unwrap();
        assert_eq!(settings.ways(), [Mode::Deck]);
        let of = |monitor: &str, touch| DisplayChoice { monitor: monitor.into(), touch, quality: 85, button: false };
        assert_eq!(settings.pictures(), of(PANEL, true));
        settings.update(changes(json!({"mode": "display"}))).unwrap();
        assert_eq!(settings.pictures(), of("B", false));
    }

    #[test]
    fn serials_stay() {
        let folder = tempfile::tempdir().unwrap();
        let serial = |name| Settings::load(folder.path()).serial(name).unwrap();
        let first = serial("deck-xl");
        assert!(first.len() == 14 && first.starts_with("ND"));
        assert!(first.bytes().all(|each| each.is_ascii_uppercase() || each.is_ascii_digit()));
        assert_eq!(serial("deck-xl"), first);
        assert_ne!(serial("deck-mk2"), first);
    }
}
