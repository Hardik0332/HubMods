//! The Stream Deck models HubMods can present itself as.

#[derive(Debug, PartialEq, Eq)]
pub struct Model {
    pub id: &'static str,
    pub name: &'static str,
    pub product_id: u16,
    pub columns: u8,
    pub rows: u8,
    /// In pixels, square.
    pub key_size: u16,
    /// Pixels of the whole screen behind the keys.
    pub panel: (u16, u16),
    /// Bytes after the panel size, meaning unknown; empty = never recorded.
    pub caps_tail: &'static [u8],
    /// Degrees the page has to turn incoming images.
    pub image_rotation: u16,
    pub dials: u8,
    /// Pixels of the touch strip above the dials, or of the info bar.
    pub strip: (u16, u16),
    /// Touch points, which the app counts as further keys.
    pub points: u8,
    /// The app refuses a model whose version is too old for it.
    pub firmware: &'static str,
}

impl Model {
    pub fn keys(&self) -> u8 {
        self.columns * self.rows
    }

    /// Keys and touch points.
    pub fn inputs(&self) -> u8 {
        self.keys() + self.points
    }

    pub fn find(id: &str) -> Option<&'static Self> {
        MODELS.iter().find(|model| model.id == id)
    }
}

const PLAIN: Model = Model {
    id: "",
    name: "",
    product_id: 0,
    columns: 0,
    rows: 0,
    key_size: 0,
    panel: (0, 0),
    caps_tail: &[],
    image_rotation: 180,
    dials: 0,
    strip: (0, 0),
    points: 0,
    firmware: "1.02.000",
};

pub static MODELS: [Model; 5] = [
    // Sizes from the deck-emulator project.
    Model {
        id: "xl",
        name: "Stream Deck XL",
        product_id: 0x006C,
        columns: 8,
        rows: 4,
        key_size: 96,
        panel: (1024, 600),
        ..PLAIN
    },
    // Values from a recording of a real dock with an MK.2 (Haukcode.StreamDeck project).
    Model {
        id: "mk2",
        name: "Stream Deck MK.2",
        product_id: 0x0080,
        columns: 5,
        rows: 3,
        key_size: 72,
        panel: (480, 272),
        caps_tail: &[4, 5, 1, 4, 4],
        ..PLAIN
    },
    // Values from the python-elgato-streamdeck and DeckBridge projects.
    Model {
        id: "plus",
        name: "Stream Deck +",
        product_id: 0x0084,
        columns: 4,
        rows: 2,
        key_size: 120,
        panel: (800, 480),
        image_rotation: 0,
        dials: 4,
        strip: (800, 100),
        firmware: "2.00.026",
        ..PLAIN
    },
    // Values from Elgato's HID documentation.
    Model {
        id: "neo",
        name: "Stream Deck Neo",
        product_id: 0x009A,
        columns: 4,
        rows: 2,
        key_size: 96,
        panel: (480, 320),
        strip: (248, 58),
        points: 2,
        ..PLAIN
    },
    Model {
        id: "plusxl",
        name: "Stream Deck + XL",
        product_id: 0x00C6,
        columns: 9,
        rows: 4,
        key_size: 112,
        panel: (1280, 800),
        image_rotation: 90,
        dials: 6,
        strip: (1200, 100),
        ..PLAIN
    },
];
