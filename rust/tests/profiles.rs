//! Makes profiles in a stand-in for the Stream Deck app.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use hubmods::app_keys::{APPS, App, BROWSER_DIALS, CHROME, EXPLORER, EXPLORER_DIALS, VLC, VLC_DIALS};
use hubmods::elgato::{ConnectorError, StreamDeck};
use hubmods::key_icons::{can_be_drawn, is_colour};
use hubmods::profiles::{AppProfiles, AppState, HOTKEY, PAGE_ON, ProfileError, Shape, Spot, arrange, read, read_dials};
use serde_json::{Value, json};
use tempfile::TempDir;

const SERIAL: &str = "NDXL";

#[derive(Clone, Debug)]
struct Placed {
    id: String,
    page: String,
    spot: Spot,
    dial: bool,
    title: String,
    action: String,
    settings: Value,
    icon: Vec<u8>,
}

struct Profile {
    id: String,
    name: String,
    app: String,
    pages: Vec<String>,
}

/// Decides whether a call fails, and may change what is showing.
type Failure = Box<dyn FnMut(&str, usize, &mut String) -> bool + Send>;

struct World {
    exists: bool,
    shape: Shape,
    profiles: Vec<Profile>,
    keys: Vec<Placed>,
    showing: String,
    calls: usize,
    fail: Option<Failure>,
}

/// Plays the Stream Deck app behind its connector.
struct Fake(Mutex<World>);

impl World {
    fn create(&mut self, name: &str, app: &str) -> String {
        let id = format!("p{}", self.profiles.len());
        // The first page is called like the profile.
        self.profiles.push(Profile { id: id.clone(), name: name.into(), app: app.into(), pages: vec![id.clone()] });
        id
    }

    fn profile(&mut self, id: &str) -> &mut Profile {
        self.profiles.iter_mut().find(|each| each.id == id).unwrap()
    }

    fn named(&self, name: &str) -> Vec<&Profile> {
        self.profiles.iter().filter(|each| each.name == name).collect()
    }

    fn keys(&self, page: &str) -> Vec<&Placed> {
        self.keys.iter().filter(|each| each.page == page && !each.dial).collect()
    }

    fn key(&self, page: &str, spot: Spot) -> &Placed {
        self.keys(page).into_iter().find(|each| each.spot == spot).unwrap()
    }

    fn dials(&self, page: &str) -> Vec<&Placed> {
        self.keys.iter().filter(|each| each.page == page && each.dial).collect()
    }

    fn put(&mut self, page: &str, spot: Spot, title: &str) {
        let id = format!("{title}{}", self.keys.len());
        self.keys.push(Placed {
            id,
            page: page.into(),
            spot,
            dial: false,
            title: title.into(),
            action: String::new(),
            settings: json!({}),
            icon: vec![],
        });
    }
}

impl Fake {
    fn new(columns: u32, rows: u32, dials: u32) -> Self {
        let shape = Shape { columns, rows, dials };
        let mut world =
            World { exists: true, shape, profiles: vec![], keys: vec![], showing: String::new(), calls: 0, fail: None };
        world.create("Default Profile", "*");
        for column in 0..3 {
            world.put("p0", (column, 0), "mine");
        }
        Self(Mutex::new(world))
    }

    fn world(&self) -> MutexGuard<'_, World> {
        self.0.lock().unwrap()
    }
}

impl StreamDeck for Fake {
    fn exists(&self) -> bool {
        self.world().exists
    }

    async fn call(&self, tool: &str, a: Value) -> Result<Value, ConnectorError> {
        let world = &mut *self.world();
        world.calls += 1;
        let refuse = |why: &str| Err(ConnectorError(format!("{tool}: {why}")));
        if let Some(fail) = &mut world.fail
            && fail(tool, world.keys.len(), &mut world.showing)
        {
            return refuse("made to fail");
        }
        let text = |name: &str| String::from(a[name].as_str().unwrap_or_else(|| panic!("{tool} without {name}: {a}")));
        let spot = || (a["col"].as_u64().unwrap() as u32, a["row"].as_u64().unwrap() as u32);
        Ok(match tool {
            "device_list" => {
                let Shape { columns, rows, dials } = world.shape;
                let mut device = json!({"id": format!("@(128)[4057/108/{SERIAL}]"), "button_layout": {"columns": columns, "rows": rows}});
                if dials > 0 {
                    device["encoder_layout"] = json!({"columns": dials, "rows": 1});
                }
                json!({"devices": [{"id": "another"}, device]})
            }
            "profile_list" => {
                let all =
                    world.profiles.iter().map(|each| json!({"id": each.id, "name": each.name, "app_path": each.app}));
                json!({"profiles": all.collect::<Vec<_>>()})
            }
            "profile_create" => json!({"id": world.create(&text("name"), "")}),
            "profile_duplicate" => {
                let id = world.create(&text("name"), "");
                let copies: Vec<_> =
                    world.keys.iter().filter(|each| each.page == text("profile_id")).cloned().collect();
                world.keys.extend(copies.into_iter().map(|each| Placed {
                    id: format!("{id}{}", each.id),
                    page: id.clone(),
                    ..each
                }));
                json!({"id": id})
            }
            "layer_list" => {
                let pages = world.profile(&text("profile_id")).pages.clone();
                let mut layers = vec![json!({"id": "pinned", "page_index": -1})];
                layers.extend(pages.iter().enumerate().map(|(at, id)| json!({"id": id, "page_index": at})));
                json!({"layers": layers})
            }
            "layer_create" => {
                let profile = world.profile(&text("profile_id"));
                let id = format!("{}/{}", profile.id, profile.pages.len());
                profile.pages.insert(a["index"].as_u64().unwrap() as usize, id.clone());
                let first = profile.pages[0].clone();
                if world.shape.columns == 5 {
                    // Stream Deck adds keys for turning pages.
                    for (page, spot) in [(first, (3, 2)), (id.clone(), (0, 0))] {
                        if world.keys(&page).iter().all(|each| each.spot != spot) {
                            world.put(&page, spot, "auto");
                        }
                    }
                }
                json!({"id": id})
            }
            "layer_get_visible" => json!({"id": world.showing}),
            "profile_switch" => {
                world.showing = text("layer_id");
                json!({"ok": true})
            }
            "layer_list_actions" => {
                let on = world.keys.iter().filter(|each| each.page == text("layer_id"));
                let show = |each: &Placed| {
                    let mut action = json!({"id": each.id, "col": each.spot.0, "row": each.spot.1});
                    if each.dial {
                        action["controller"] = "Encoder".into();
                    }
                    action
                };
                json!({"actions": on.map(show).collect::<Vec<_>>()})
            }
            "action_place" => {
                let (page, spot, dial) = (text("layer_id"), spot(), text("controller") == "Encoder");
                let there = if dial { world.dials(&page) } else { world.keys(&page) };
                if page != world.showing || there.iter().any(|each| each.spot == spot) {
                    return refuse("not showing, or taken");
                }
                if dial && !a["settings"]["rotate_left"].is_null() {
                    return refuse("failed to save settings");
                }
                assert!(a["style"]["outline"] == 2);
                let (title, action) = (text("title"), text("action_type"));
                let (id, settings) = (format!("k{}", world.calls), a["settings"].clone());
                world.keys.push(Placed { id: id.clone(), page, spot, dial, title, action, settings, icon: vec![] });
                json!({"id": id})
            }
            "action_set_icon" => {
                let icon = fs::read(text("icon")).unwrap();
                world.keys.iter_mut().find(|each| each.id == text("action_id")).unwrap().icon = icon;
                json!({"ok": true})
            }
            "action_set_settings" => {
                world.keys.iter_mut().find(|each| each.id == text("id")).unwrap().settings = a["settings"].clone();
                json!({"ok": true})
            }
            "action_delete" => {
                world.keys.retain(|each| each.id != text("action_id"));
                json!({"ok": true})
            }
            "profile_set_app" => {
                world.profile(&text("profile_id")).app = text("app_path");
                json!({"ok": true})
            }
            "profile_delete" => {
                world.profiles.retain(|each| each.id != text("profile_id"));
                json!({"ok": true})
            }
            _ => panic!("there is no {tool}"),
        })
    }
}

/// Programs in a folder, and the apps that know where.
struct Programs {
    folder: TempDir,
    apps: Vec<App>,
}

impl Programs {
    fn new() -> Self {
        let folder = tempfile::tempdir().unwrap();
        for place in ["VLC 2/vlc.exe", "VLC 10/vlc.exe", "explorer.exe"] {
            let path = folder.path().join(place);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "").unwrap();
        }
        let app = |name, table, dials, place: &str| {
            let place: &'static str = folder.path().join(place).to_string_lossy().into_owned().leak();
            App { name, table, dials, places: vec![place].leak() }
        };
        let apps = vec![
            app("VLC", VLC, VLC_DIALS, r"VLC *\vlc.exe"),
            app("Chrome", CHROME, BROWSER_DIALS, "chrome.exe"),
            app("File Explorer", EXPLORER, EXPLORER_DIALS, "explorer.exe"),
        ];
        Self { folder, apps }
    }

    fn path(&self, name: &str) -> String {
        let root = PathBuf::from(self.folder.path().canonicalize().unwrap().to_str().unwrap().replace(r"\\?\", ""));
        root.join(name).to_string_lossy().into()
    }

    fn maker<'a>(&'a self, fake: &'a Fake) -> AppProfiles<'a, Fake> {
        AppProfiles::new(fake, SERIAL.into(), &self.apps)
    }
}

fn sizes(world: &World, profile: &str) -> Vec<usize> {
    let pages = &world.named(profile)[0].pages;
    pages.iter().map(|page| world.keys(page).len()).collect()
}

#[tokio::test]
async fn adds_keys_once() {
    let (programs, fake) = (Programs::new(), Fake::new(8, 4, 0));
    let maker = programs.maker(&fake);
    assert_eq!(maker.offer().await, Ok(vec![("VLC", AppState::New), ("File Explorer", AppState::New)]));
    maker.add("VLC").await.unwrap();
    maker.add("VLC").await.unwrap();
    assert_eq!(maker.offer().await.unwrap()[0], ("VLC", AppState::Done));
    let world = fake.world();
    let [profile] = world.named("VLC")[..] else { panic!("not one") };
    assert_eq!(profile.app, programs.path(r"VLC 10\vlc.exe")); // the newest
    assert_eq!(sizes(&world, "VLC"), [31]);
    assert_eq!(world.key(&profile.id, (0, 0)).settings, json!({"press": {"modifiers": [], "key": "Space"}}));
    assert_eq!(world.key(&profile.id, (0, 3)).settings["ProfileUUID"], "p0");
    assert_ne!(world.key(&profile.id, (2, 1)).icon, world.key(&profile.id, (3, 1)).icon); // -3 and +3
    assert_eq!(world.showing, "p0");
}

#[tokio::test]
async fn explorer_keeps_the_default_keys() {
    let (programs, fake) = (Programs::new(), Fake::new(8, 4, 0));
    programs.maker(&fake).add("File Explorer").await.unwrap();
    let world = fake.world();
    let page = &world.named("File Explorer")[0].id;
    let titles: Vec<_> = (0..4).map(|column| world.key(page, (column, 0)).title.as_str()).collect();
    assert_eq!(titles, ["mine", "mine", "mine", "New folder"]);
    assert_eq!((world.keys(page).len(), world.keys("p0").len()), (13, 3));
}

#[tokio::test]
async fn pages_and_dials() {
    let (programs, fake) = (Programs::new(), Fake::new(4, 2, 4));
    programs.maker(&fake).add("VLC").await.unwrap();
    let world = fake.world();
    assert_eq!(sizes(&world, "VLC"), [8, 8, 8, 7]);
    let pages = &world.named("VLC")[0].pages;
    for page in pages {
        let titles: Vec<_> = world.dials(page).iter().map(|each| each.title.clone()).collect();
        assert_eq!(titles, ["10 s", "3 s", "Speed", "Volume"]);
    }
    let turn = &world.dials(&pages[1])[0].settings;
    assert_eq!(turn["rotate_left"], json!({"modifiers": ["Alt"], "key": "Left"}));
    assert_eq!(turn["press"], json!({"modifiers": [], "key": "Space"}));
    assert!(world.keys.iter().filter(|each| pages.contains(&each.page)).all(|each| !each.icon.is_empty()));
    assert_eq!(world.showing, "p0");
}

#[tokio::test]
async fn marks_what_was_showing_as_the_default() {
    let (programs, fake) = (Programs::new(), Fake::new(8, 4, 0));
    {
        let mut world = fake.world();
        world.profile("p0").app.clear(); // as on every new deck
        world.create("Work", "");
        world.profile("p1").pages.push("p1/1".into());
        world.showing = "p1/1".into();
    }
    programs.maker(&fake).add("VLC").await.unwrap();
    {
        let mut world = fake.world();
        assert_eq!(["p0", "p1"].map(|id| world.profile(id).app.clone()), ["", "*"]);
        let page = world.named("VLC")[0].id.clone();
        assert_eq!(world.key(&page, (0, 3)).settings["ProfileUUID"], "p1");
        assert_eq!(world.showing, "p1");
    }
    programs.maker(&fake).add("File Explorer").await.unwrap();
    assert_eq!(fake.world().profiles.iter().filter(|each| each.app == "*").count(), 1);
}

#[tokio::test]
async fn five_by_three_turns_pages_with_keys() {
    let (programs, fake) = (Programs::new(), Fake::new(5, 3, 0));
    programs.maker(&fake).add("VLC").await.unwrap();
    let world = fake.world();
    assert_eq!(sizes(&world, "VLC"), [15, 15]);
    for page in &world.named("VLC")[0].pages {
        let titles: Vec<_> = (2..5).map(|column| world.key(page, (column, 2)).title.as_str()).collect();
        assert_eq!(titles, ["Default", "Page -", "Page +"]);
    }
}

#[tokio::test]
async fn explorer_on_a_full_deck_gets_a_page_of_its_own() {
    for ((columns, rows, dials), taken, wanted) in
        [((5, 3, 0), 14, &[15, 12][..]), ((4, 2, 0), 8, &[8, 8, 2, 6]), ((9, 4, 6), 36, &[36, 16])]
    {
        let (programs, fake) = (Programs::new(), Fake::new(columns, rows, dials));
        {
            let mut world = fake.world();
            world.keys.clear();
            for at in 0..taken {
                world.put("p0", (at % columns, at / columns), "mine");
            }
        }
        programs.maker(&fake).add("File Explorer").await.unwrap();
        let world = fake.world();
        assert_eq!(sizes(&world, "File Explorer"), wanted, "{columns}");
        let pages = &world.named("File Explorer")[0].pages;
        assert_eq!(world.keys(&pages[0]).iter().filter(|each| each.title == "mine").count(), taken as usize);
        if columns == 5 {
            assert_eq!(world.key(&pages[0], (4, 2)).action, PAGE_ON);
        }
        assert_eq!(world.key(&pages[1], (0, 0)).title, "New folder"); // right after the first
    }
}

#[tokio::test]
async fn leaves_the_users_own_profiles_alone() {
    let (programs, fake) = (Programs::new(), Fake::new(8, 4, 0));
    fake.world().create("Films", &programs.path(r"VLC 10\vlc.exe").to_uppercase());
    let maker = programs.maker(&fake);
    assert_eq!(maker.offer().await.unwrap()[0], ("VLC", AppState::Done));
    maker.add("VLC").await.unwrap();
    assert!(fake.world().named("VLC").is_empty());
}

#[tokio::test]
async fn links_again_after_an_update_of_the_app() {
    let (programs, fake) = (Programs::new(), Fake::new(8, 4, 0));
    let id = fake.world().create("VLC", &programs.path(r"VLC 1\vlc.exe"));
    let maker = programs.maker(&fake);
    assert_eq!(maker.offer().await.unwrap()[0], ("VLC", AppState::Moved));
    maker.add("VLC").await.unwrap();
    let mut world = fake.world();
    assert_eq!(world.profile(&id).app, programs.path(r"VLC 10\vlc.exe"));
    assert!(world.keys(&id).is_empty());
}

#[tokio::test]
async fn goes_on_when_the_profile_was_switched() {
    let (programs, fake) = (Programs::new(), Fake::new(8, 4, 0));
    let mut done = false;
    fake.world().fail = Some(Box::new(move |tool, keys, showing| {
        let now = !done && tool == "action_set_icon" && keys == 10;
        if now {
            (done, *showing) = (true, "p0".into()); // another app came to the front
        }
        now
    }));
    programs.maker(&fake).add("VLC").await.unwrap();
    let world = fake.world();
    let keys = world.keys(&world.named("VLC")[0].id);
    assert_eq!((keys.len(), keys.iter().all(|each| !each.icon.is_empty())), (31, true));
}

#[tokio::test]
async fn leaves_nothing_half_made() {
    let (programs, fake) = (Programs::new(), Fake::new(8, 4, 0));
    fake.world().fail = Some(Box::new(|tool, keys, _| tool == "action_place" && keys > 12));
    assert!(programs.maker(&fake).add("VLC").await.is_err());
    let world = fake.world();
    assert_eq!((world.named("VLC").len(), world.showing.as_str()), (0, "p0"));
}

#[tokio::test]
async fn says_what_is_missing() {
    let (programs, fake) = (Programs::new(), Fake::new(8, 4, 0));
    let maker = programs.maker(&fake);
    let says = |error: ProfileError, what: &str| assert!(error.0.contains(what), "{error:?}");
    says(maker.add("Chrome").await.unwrap_err(), "not found");
    says(AppProfiles::new(&fake, "NDOTHER".into(), &programs.apps).offer().await.unwrap_err(), "does not know");
    fake.world().fail = Some(Box::new(|_, _, _| true));
    says(maker.offer().await.unwrap_err(), "does not answer");
    fake.world().exists = false;
    says(maker.offer().await.unwrap_err(), "newer");
}

/// The names that Stream Deck 8 has for keys, from its own description of a hotkey.
fn is_key(name: &str) -> bool {
    const OTHERS: &str = "Left Right Up Down Home End PageUp PageDown Insert Delete Backspace Space Tab Return Escape \
                          Minus Equal Comma Period Slash Semicolon Apostrophe QuoteLeft BracketLeft BracketRight \
                          Backslash Pause Menu Clear Help Sleep PrintScreen Enter NumpadMinus NumpadPeriod NumpadSlash \
                          NumpadClear NumpadPlus NumpadAsterisk";
    let one =
        |text: &str| text.len() == 1 && text.bytes().all(|each| each.is_ascii_uppercase() || each.is_ascii_digit());
    let function =
        name.strip_prefix('F').and_then(|text| text.parse().ok()).is_some_and(|at: u8| (1..=24).contains(&at));
    let numpad = name.strip_prefix("Numpad").is_some_and(|text| one(text) && text.as_bytes()[0].is_ascii_digit());
    one(name) || function || numpad || OTHERS.split(' ').any(|each| each == name)
}

#[test]
fn every_app_fits_every_deck() {
    for app in &APPS {
        let (keys, dials) = (read(app.table), read_dials(app.dials));
        assert_eq!((keys.len(), dials.len()), (if app.is_explorer() { 10 } else { 24 }, 5), "{}", app.name);
        for things in [&keys, &dials] {
            let what: std::collections::HashSet<_> = things.iter().map(|key| key.settings.to_string()).collect();
            assert_eq!(what.len(), things.len(), "{} has two for one shortcut", app.name);
        }
        for key in keys.iter().chain(&dials) {
            for press in key.settings.as_object().unwrap().values() {
                assert!(is_key(press["key"].as_str().unwrap()), "{}: {press}", app.name);
            }
            assert!(can_be_drawn(&key.symbol), "{} has no picture for {}", app.name, key.label);
        }
        for key in &keys {
            assert!(key.action == HOTKEY && key.label.chars().count() <= 10 && is_colour(&key.colour), "{key:?}");
        }
        for (columns, rows, dials) in [(8, 4, 0), (5, 3, 0), (4, 2, 0), (4, 2, 4), (9, 4, 6)] {
            let shape = Shape { columns, rows, dials };
            for default in [None, Some("p0")] {
                let pages = arrange(app.table, app.dials, shape, default);
                let placed: Vec<_> = pages.iter().flat_map(|page| &page.keys).collect();
                for key in &keys {
                    assert_eq!(placed.iter().filter(|(_, each)| each == key).count(), 1, "{} {shape:?}", app.name);
                }
                for page in &pages {
                    let spots: std::collections::HashSet<_> = page.keys.iter().map(|(spot, _)| *spot).collect();
                    assert_eq!(spots.len(), page.keys.len());
                    assert!(spots.iter().all(|spot| shape.spots().contains(spot)));
                    assert_eq!(page.dials.len(), dials as usize);
                }
                assert!(pages.len() <= 10); // Stream Deck allows no more
            }
        }
    }
    assert!(Path::new(&std::env::var("SystemRoot").unwrap()).exists());
}
