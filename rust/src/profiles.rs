//! Makes Stream Deck profiles with keys for apps, through Stream Deck's own connector.
//!
//! Stream Deck shows the profile when a window of its app is in front.

use std::fs;
use std::path::Path;

use log::{info, warn};
use serde_json::{Value, json};

use crate::app_keys::App;
use crate::elgato::{ConnectorError, StreamDeck};
use crate::key_icons;
use crate::links::find_deck;

pub const HOTKEY: &str = "com.elgato.streamdeck.system.hotkey";
const MEDIA: &str = "com.elgato.streamdeck.system.multimedia";
const SWITCH: &str = "com.elgato.streamdeck.profile.rotate";
const PAGE_BACK: &str = "com.elgato.streamdeck.page.previous";
pub const PAGE_ON: &str = "com.elgato.streamdeck.page.next";
const MODIFIERS: [&str; 4] = ["Ctrl", "Shift", "Alt", "Win"];
const TRIES: u32 = 3;
const TABLE_COLUMNS: u32 = 8;

/// Column and row.
pub type Spot = (u32, u32);

/// What went wrong, for the user.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProfileError(pub String);

#[derive(Clone, Debug, PartialEq)]
pub struct Key {
    pub label: String,
    pub symbol: String,
    /// Empty on a dial, which shows only the symbol.
    pub colour: String,
    pub action: &'static str,
    pub settings: Value,
}

impl Key {
    fn new(label: &str, symbol: &str, colour: &str, action: &'static str, settings: Value) -> Self {
        Self { label: label.into(), symbol: symbol.into(), colour: colour.into(), action, settings }
    }

    pub fn picture(&self) -> Result<Vec<u8>, String> {
        let picture = if self.colour.is_empty() {
            key_icons::draw_dial(&self.symbol)
        } else {
            key_icons::draw(&self.symbol, &self.colour)
        };
        picture?.png()
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Page {
    pub keys: Vec<(Spot, Key)>,
    pub dials: Vec<Key>,
}

/// What a deck has.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Shape {
    pub columns: u32,
    pub rows: u32,
    pub dials: u32,
}

impl Shape {
    pub fn spots(&self) -> Vec<Spot> {
        (0..self.rows).flat_map(|row| (0..self.columns).map(move |column| (column, row))).collect()
    }
}

fn shortcut(text: &str) -> Value {
    let mut parts: Vec<&str> = text.split('+').collect();
    let key = parts.pop().unwrap_or("");
    assert!(parts.iter().all(|each| MODIFIERS.contains(each)), "unknown shortcut {text}");
    json!({"modifiers": parts, "key": key})
}

fn lines<const PARTS: usize>(table: &str) -> impl Iterator<Item = [&str; PARTS]> {
    let filled = table.lines().map(str::trim).filter(|line| !line.is_empty());
    filled.map(|line| {
        let parts: Vec<&str> = line.split(" | ").collect();
        parts.try_into().unwrap_or_else(|_| panic!("a damaged line: {line}"))
    })
}

/// The keys of a table in app_keys.rs.
pub fn read(table: &str) -> Vec<Key> {
    lines(table)
        .map(|[label, symbol, press, colour]| {
            Key::new(label, symbol, colour, HOTKEY, json!({"press": shortcut(press)}))
        })
        .collect()
}

pub fn read_dials(table: &str) -> Vec<Key> {
    let turns = |[label, symbol, left, right, press]: [&str; 5]| {
        let settings =
            json!({"rotate_left": shortcut(left), "rotate_right": shortcut(right), "press": shortcut(press)});
        Key::new(label, symbol, "", HOTKEY, settings)
    };
    lines(table).map(turns).collect()
}

fn media_keys() -> Vec<Key> {
    [
        ("Prev", "E892", 0),
        ("Play", "E768", 1),
        ("Next", "E893", 2),
        ("Mute", "E74F", 4),
        ("Vol -", "E993", 6),
        ("Vol +", "E767", 5),
    ]
    .map(|(label, symbol, index)| Key::new(label, symbol, "grey", MEDIA, json!({"actionIdx": index})))
    .into()
}

fn to_default(default: &str) -> Key {
    let settings = json!({"DeviceUUID": "", "ProfileUUID": default, "PageIndex": 0});
    Key::new("Default", "E80F", "grey", SWITCH, settings)
}

/// The volume is always the fourth, so that it is easy to find.
fn dials_for(table: &str, shape: Shape) -> Vec<Key> {
    let mut dials = read_dials(table);
    dials.insert(3.min(dials.len()), Key::new("Volume", "E767", "", MEDIA, json!({}))); // on a dial this action is the volume
    dials.truncate(shape.dials as usize);
    dials
}

fn part(keys: &[Key], spots: &[Spot]) -> Vec<(Spot, Key)> {
    spots.iter().copied().zip(keys.iter().cloned()).collect()
}

/// The pages of an app's profile on a deck of this shape.
pub fn arrange(table: &str, dials: &str, shape: Shape, default: Option<&str>) -> Vec<Page> {
    let keys = read(table);
    let home: Vec<Key> = default.map(to_default).into_iter().collect();
    let spots = shape.spots();
    let pages: Vec<Vec<(Spot, Key)>> = if shape.columns >= TABLE_COLUMNS {
        // Everything on one page, the shared keys in the last row.
        let last = shape.rows - 1;
        let own = (0..).map(|at| (at % TABLE_COLUMNS, at / TABLE_COLUMNS)).zip(keys);
        let shared = (2..).map(|column| (column, last)).zip(media_keys());
        vec![own.chain(shared).chain(home.into_iter().map(|key| ((0, last), key))).collect()]
    } else if spots.len() > 10 {
        // Pages turn with keys, so three places at the end are the same on each.
        let turn = [("Page -", "E76B", PAGE_BACK), ("Page +", "E76C", PAGE_ON)];
        let mut fixed = home;
        fixed.extend(turn.map(|(label, symbol, action)| Key::new(label, symbol, "grey", action, json!({}))));
        let (free, end) = spots.split_at(spots.len() - fixed.len());
        keys.chunks(free.len()).map(|each| [part(each, free), part(&fixed, end)].concat()).collect()
    } else {
        // The deck turns pages by itself, with its touch points or its strip.
        let shared = [home, media_keys()].concat();
        keys.chunks(spots.len()).chain([&shared[..]]).map(|each| part(each, &spots)).collect()
    };
    pages.into_iter().map(|keys| Page { keys, dials: dials_for(dials, shape) }).collect()
}

// ---- in Stream Deck

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AppState {
    New,
    /// It needs a new link.
    Moved,
    Done,
}

impl AppState {
    pub fn name(self) -> &'static str {
        match self {
            Self::New => "new",
            Self::Moved => "moved",
            Self::Done => "done",
        }
    }
}

struct Deck {
    id: String,
    shape: Shape,
    profiles: Vec<Value>,
}

type Answer<T> = Result<T, ConnectorError>;

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or("")
}

fn id_in(answer: &Value) -> Answer<String> {
    answer["id"].as_str().map(String::from).ok_or_else(|| ConnectorError("an answer without an id".into()))
}

fn list(answer: &Value, name: &str) -> Vec<Value> {
    answer[name].as_array().cloned().unwrap_or_default()
}

fn whole(value: &Value) -> u32 {
    value.as_u64().unwrap_or(0) as u32
}

pub struct AppProfiles<'a, S> {
    stream_deck: &'a S,
    /// The serial number of our deck.
    serial: String,
    apps: &'a [App],
}

impl<'a, S: StreamDeck> AppProfiles<'a, S> {
    pub fn new(stream_deck: &'a S, serial: String, apps: &'a [App]) -> Self {
        Self { stream_deck, serial, apps }
    }

    /// The apps on this PC, and what they have.
    pub async fn offer(&self) -> Result<Vec<(&'static str, AppState)>, ProfileError> {
        let deck = self.deck().await?;
        let installed = self.apps.iter().filter_map(|app| Some((app, app.program()?)));
        Ok(installed.map(|(app, program)| (app.name, state(app, &program, &deck.profiles).0)).collect())
    }

    /// Makes the profile of one app, or links it again if the app has moved. Leaves others alone.
    pub async fn add(&self, name: &str) -> Result<(), ProfileError> {
        let deck = self.deck().await?;
        let app = self.apps.iter().find(|app| app.name == name);
        let Some((app, program)) = app.and_then(|app| Some((app, app.program()?))) else {
            return Err(ProfileError(format!("{name} was not found on this PC.")));
        };
        let (state, profile) = state(app, &program, &deck.profiles);
        let done = match state {
            AppState::New => self.make(app, &program, &deck).await,
            AppState::Moved => {
                let link = json!({"profile_id": profile.map(|each| &each["id"]), "app_path": program});
                self.stream_deck.call("profile_set_app", link).await.map(|_| ())
            }
            AppState::Done => Ok(()),
        };
        done.map_err(|error| {
            warn!("could not make keys for {name}: {error}");
            ProfileError(format!("Stream Deck did not accept the keys for {name}. Try again."))
        })?;
        info!("{name}: {}", ["made a profile", "linked again", "has a profile"][state as usize]);
        Ok(())
    }

    async fn deck(&self) -> Result<Deck, ProfileError> {
        if !self.stream_deck.exists() {
            return Err(ProfileError("This needs a newer Stream Deck app. Update it, then try again.".into()));
        }
        let look = async {
            let devices = self.stream_deck.call("device_list", json!({})).await?;
            let Some(device) = find_deck(&devices, &self.serial) else { return Ok(None) };
            let grid = &device["button_layout"];
            let shape = Shape {
                columns: whole(&grid["columns"]),
                rows: whole(&grid["rows"]),
                dials: whole(&device["encoder_layout"]["columns"]),
            };
            let profiles = self.stream_deck.call("profile_list", json!({"device_id": device["id"]})).await?;
            Ok(Some(Deck { id: text(&device["id"]).into(), shape, profiles: list(&profiles, "profiles") }))
        };
        match look.await {
            Ok(Some(deck)) => Ok(deck),
            Ok(None) => Err(ProfileError("Stream Deck does not know this deck yet. Connect it first.".into())),
            Err(ConnectorError(error)) => {
                warn!("no answer about the profiles: {error}");
                Err(ProfileError("Stream Deck does not answer. Check that it is running, then try again.".into()))
            }
        }
    }

    async fn make(&self, app: &App, program: &Path, deck: &Deck) -> Answer<()> {
        let default = self.default(deck).await?;
        // Explorer is in front whenever the desktop is. So its profile is a copy of the default
        // one, with Explorer's keys where there is room.
        let made = match &default {
            Some(default) if app.is_explorer() => {
                self.stream_deck.call("profile_duplicate", json!({"profile_id": default, "name": app.name})).await
            }
            _ => self.stream_deck.call("profile_create", json!({"device_id": deck.id, "name": app.name})).await,
        };
        let filled = match made.and_then(|made| id_in(&made)) {
            Ok(profile) => {
                let filled = self.fill_all(app, program, deck.shape, &profile, default.as_deref()).await;
                if filled.is_err() {
                    let _ = self.stream_deck.call("profile_delete", json!({"profile_id": profile})).await;
                }
                filled
            }
            Err(error) => Err(error),
        };
        if let Some(default) = default {
            let first = self.first_page(&default).await?;
            self.show(&default, &first).await?;
        }
        filled
    }

    async fn fill_all(
        &self,
        app: &App,
        program: &Path,
        shape: Shape,
        profile: &str,
        default: Option<&str>,
    ) -> Answer<()> {
        let first = self.first_page(profile).await?;
        let pages = if app.is_explorer() && default.is_some() {
            self.pages_of_a_copy(app, shape, profile, &first).await?
        } else {
            arrange(app.table, app.dials, shape, default)
        };
        let layers = self.add_pages(profile, &first, pages.len()).await?;
        let folder = tempfile::tempdir().map_err(|error| ConnectorError(error.to_string()))?;
        for (layer, page) in layers.iter().zip(&pages) {
            self.show(profile, layer).await?;
            for (spot, key) in &page.keys {
                self.place(profile, layer, *spot, "Keypad", key, folder.path()).await?;
            }
            for (number, dial) in (0..).zip(&page.dials) {
                self.place(profile, layer, (number, 0), "Encoder", dial, folder.path()).await?;
            }
        }
        self.show(profile, &first).await?;
        // Last, so that the app does not show a half-made profile.
        self.stream_deck.call("profile_set_app", json!({"profile_id": profile, "app_path": program})).await?;
        Ok(())
    }

    /// The profile for all other apps. Marks one if there is none, as on every new deck.
    /// Without it the keys of an app would stay after leaving the app.
    async fn default(&self, deck: &Deck) -> Answer<Option<String>> {
        if let Some(marked) = deck.profiles.iter().find(|each| each["app_path"] == "*") {
            return id_in(marked).map(Some);
        }
        let unlinked: Vec<_> = deck.profiles.iter().filter(|each| text(&each["app_path"]).is_empty()).collect();
        let Some(mut chosen) = unlinked.first().copied() else { return Ok(None) };
        let showing = self.stream_deck.call("layer_get_visible", json!({"device_id": deck.id})).await?;
        for profile in unlinked {
            let layers = self.stream_deck.call("layer_list", json!({"profile_id": profile["id"]})).await?;
            if list(&layers, "layers").iter().any(|layer| layer["id"] == showing["id"]) {
                chosen = profile;
            }
        }
        let chosen = id_in(chosen)?;
        self.stream_deck.call("profile_set_app", json!({"profile_id": chosen, "app_path": "*"})).await?;
        Ok(Some(chosen))
    }

    /// What to add to the copied first page, and further pages if it has too little room.
    async fn pages_of_a_copy(&self, app: &App, shape: Shape, profile: &str, first: &str) -> Answer<Vec<Page>> {
        self.show(profile, first).await?;
        let placed = self.placed(first).await?;
        let on_keys = placed.iter().filter(|each| each["controller"] != "Encoder");
        let used: Vec<Spot> = on_keys.map(|each| (whole(&each["col"]), whole(&each["row"]))).collect();
        let spots = shape.spots();
        let free: Vec<Spot> = spots.iter().copied().filter(|spot| !used.contains(spot)).collect();
        let keys = read(app.table);
        if free.len() >= keys.len() {
            return Ok(vec![Page { keys: part(&keys, &free), dials: vec![] }]);
        }
        let mut pages = vec![Page::default()];
        if let Some(last) = free.last().filter(|_| (11..32).contains(&spots.len())) {
            // This deck needs a key to get to the new page.
            pages[0].keys.push((*last, Key::new("Explorer", "E838", "orange", PAGE_ON, json!({}))));
        }
        pages.extend(arrange(app.table, app.dials, shape, None));
        Ok(pages)
    }

    /// Adds pages after the first, up to `count`. Returns all that are to be filled.
    async fn add_pages(&self, profile: &str, first: &str, count: usize) -> Answer<Vec<String>> {
        self.show(profile, first).await?;
        let own: Vec<Value> = self.placed(first).await?.into_iter().map(|mut each| each["id"].take()).collect();
        let mut layers = vec![String::from(first)];
        for index in 1..count {
            let made = self.stream_deck.call("layer_create", json!({"profile_id": profile, "index": index})).await?;
            layers.push(id_in(&made)?);
        }
        if count > 1 {
            // With further pages, Stream Deck puts keys of its own for turning them on some
            // decks. Ours have fixed places, so take those away.
            for layer in &layers {
                self.show(profile, layer).await?;
                for action in self.placed(layer).await?.iter().filter(|each| !own.contains(&each["id"])) {
                    self.stream_deck.call("action_delete", json!({"action_id": action["id"]})).await?;
                }
            }
        }
        Ok(layers)
    }

    async fn first_page(&self, profile: &str) -> Answer<String> {
        let layers = self.stream_deck.call("layer_list", json!({"profile_id": profile})).await?;
        let layers = list(&layers, "layers");
        let first = layers.iter().find(|each| each["page_index"] == 0);
        first.map_or_else(|| Err(ConnectorError("a profile without pages".into())), id_in)
    }

    async fn show(&self, profile: &str, layer: &str) -> Answer<()> {
        self.stream_deck.call("profile_switch", json!({"profile_id": profile, "layer_id": layer})).await.map(|_| ())
    }

    async fn placed(&self, layer: &str) -> Answer<Vec<Value>> {
        let answer = self.stream_deck.call("layer_list_actions", json!({"layer_id": layer})).await?;
        Ok(list(&answer, "actions"))
    }

    async fn place(
        &self,
        profile: &str,
        layer: &str,
        spot: Spot,
        controller: &str,
        key: &Key,
        folder: &Path,
    ) -> Answer<()> {
        let letters: String = key.symbol.bytes().map(|each| format!("{each:02x}")).collect(); // + and - are no names for files
        let icon = folder.join(format!("{letters}-{}.png", key.colour));
        if !icon.exists() {
            let drawn = key.picture().and_then(|png| fs::write(&icon, png).map_err(|error| error.to_string()));
            drawn.map_err(ConnectorError)?;
        }
        let mut tries = 1;
        loop {
            match self.try_to_place(layer, spot, controller, key, &icon).await {
                Err(_) if tries < TRIES => tries += 1,
                other => return other,
            }
            // Opening another app switches the profile, and keys can only be placed on the one
            // that is showing.
            self.show(profile, layer).await?;
            for action in self.placed(layer).await? {
                let place = (whole(&action["col"]), whole(&action["row"]));
                if place == spot && action["controller"].as_str().unwrap_or("Keypad") == controller {
                    self.stream_deck.call("action_delete", json!({"action_id": action["id"]})).await?;
                }
            }
        }
    }

    async fn try_to_place(&self, layer: &str, spot: Spot, controller: &str, key: &Key, icon: &Path) -> Answer<()> {
        let dial = controller == "Encoder";
        let style = json!({
            "visible": true, "color": "#ffffff", "alignment": "bottom", "font_family": "", "font_size": 10,
            "bold": false, "italic": false, "underline": false, "outline": 2,
        });
        let placed = self
            .stream_deck
            .call(
                "action_place",
                json!({
                    "layer_id": layer, "col": spot.0, "row": spot.1, "controller": controller,
                    "action_type": key.action, "settings": if dial { json!({}) } else { key.settings.clone() },
                    "title": key.label, "style": style,
                }),
            )
            .await?;
        let id = id_in(&placed)?;
        if dial && key.settings != json!({}) {
            // Stream Deck takes the turns only after placing.
            self.stream_deck.call("action_set_settings", json!({"id": id, "settings": key.settings})).await?;
        }
        self.stream_deck.call("action_set_icon", json!({"action_id": id, "icon": icon})).await?;
        Ok(())
    }
}

fn state<'a>(app: &App, program: &Path, profiles: &'a [Value]) -> (AppState, Option<&'a Value>) {
    let program = program.to_string_lossy().to_lowercase();
    if let Some(linked) = profiles.iter().find(|each| text(&each["app_path"]).to_lowercase() == program) {
        return (AppState::Done, Some(linked));
    }
    let Some(named) = profiles.iter().find(|each| each["name"] == app.name) else { return (AppState::New, None) };
    // A new version of the app can be in another folder than the old one.
    let linked = text(&named["app_path"]);
    let gone = !["", "*"].contains(&linked) && !Path::new(linked).exists();
    (if gone { AppState::Moved } else { AppState::Done }, Some(named))
}
