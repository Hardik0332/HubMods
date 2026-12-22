//! Finds devices with Google Cast on the network.

use std::collections::HashMap;
use std::time::Duration;

use log::warn;
use mdns_sd::{ServiceDaemon, ServiceEvent};
use tokio::time::{Instant, timeout_at};

use crate::cast::tidy_id;

const CAST: &str = "_googlecast._tcp.local.";
const SEARCH: Duration = Duration::from_secs(5);
/// Google's own displays, and those of Lenovo, JBL and LG.
const DISPLAYS: [&str; 5] = ["hub", "smart display", "link view", "thinq", "wk9"];
/// A bit in what a device says about itself: it can show a picture.
const PICTURE: u32 = 1;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Device {
    pub host: String,
    pub name: String,
    pub id: String,
    pub model: String,
    pub shows_pictures: bool,
}

impl Device {
    /// From what it says about itself.
    fn read(host: String, said: impl Fn(&str) -> Option<String>) -> Option<Self> {
        let can: u32 = said("ca")?.parse().ok()?;
        Some(Self {
            name: said("fn").filter(|name| !name.is_empty()).unwrap_or_else(|| host.clone()),
            id: tidy_id(&said("id")?)?,
            model: said("md").unwrap_or_default(),
            shows_pictures: can & PICTURE != 0,
            host,
        })
    }

    /// Whether it is known to have a touch screen. A TV says the same about itself.
    pub fn is_display(&self) -> bool {
        let model = self.model.to_lowercase();
        DISPLAYS.iter().any(|sign| model.contains(sign))
    }

    /// The model, for the user.
    pub fn about(&self) -> String {
        if self.is_display() { self.model.clone() } else { format!("{}, may have no touch screen", self.model) }
    }
}

/// Listens for a while, or until `enough`. Every device counts once, where it was seen last.
async fn listen(length: Duration, enough: impl Fn(&Device) -> bool) -> Vec<Device> {
    let mut found: HashMap<String, Device> = HashMap::new();
    let network = match ServiceDaemon::new() {
        Ok(network) => network,
        Err(error) => {
            warn!("cannot look for displays: {error}");
            return vec![];
        }
    };
    let end = Instant::now() + length;
    match network.browse(CAST) {
        Ok(events) => {
            while let Ok(Ok(event)) = timeout_at(end, events.recv_async()).await {
                let ServiceEvent::ServiceResolved(service) = event else { continue };
                let Some(host) = service.get_addresses_v4().into_iter().next() else { continue };
                let said = |name: &str| service.get_property_val_str(name).map(String::from);
                if let Some(device) = Device::read(host.to_string(), said) {
                    let done = enough(&device);
                    found.insert(device.id.clone(), device);
                    if done {
                        break;
                    }
                }
            }
        }
        Err(error) => warn!("cannot look for displays: {error}"),
    }
    let _ = network.shutdown();
    found.into_values().collect()
}

/// Devices that can show a page, smart displays first.
pub async fn search() -> Vec<Device> {
    let mut found = listen(SEARCH, |_| false).await;
    found.retain(|each| each.shows_pictures);
    sort(&mut found);
    found
}

fn sort(devices: &mut [Device]) {
    devices.sort_by_key(|each| (!each.is_display(), each.name.clone()));
}

/// The present address of the device with this id.
pub async fn locate(id: &str) -> Option<String> {
    let id = tidy_id(id)?;
    listen(SEARCH, |each| each.id == id).await.into_iter().find(|each| each.id == id).map(|each| each.host)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn device(name: &str, model: &str, can: &str) -> Option<Device> {
        let said = [("fn", name), ("md", model), ("ca", can), ("id", "3083479e00004000800000000000000A")];
        Device::read("10.0.0.5".into(), |wanted| {
            said.iter().find(|(each, _)| *each == wanted).map(|(_, value)| String::from(*value))
        })
    }

    #[test]
    fn knows_displays_by_their_model() {
        for model in [
            "Google Nest Hub Max",
            "Google Nest Hub",
            "Google Home Hub",
            "Lenovo Smart Display 8",
            "JBL Link View",
            "LG WK9 ThinQ",
        ] {
            assert!(device("x", model, "231941").unwrap().is_display(), "{model}");
        }
        for model in ["Chromecast", "Google TV Streamer", "BRAVIA 4K", ""] {
            assert!(!device("x", model, "231941").unwrap().is_display(), "{model}");
        }
        assert_eq!(device("x", "Chromecast", "5").unwrap().about(), "Chromecast, may have no touch screen");
    }

    #[test]
    fn reads_what_a_device_says() {
        let hub = device("Küche", "Google Nest Hub", "231941").unwrap();
        assert_eq!((hub.name.as_str(), hub.id.as_str()), ("Küche", "3083479e-0000-4000-8000-00000000000a"));
        assert!(hub.shows_pictures);
        assert!(!device("", "Google Home Mini", "199172").unwrap().shows_pictures); // a speaker
        assert_eq!(device("", "Google Nest Hub", "231941").unwrap().name, "10.0.0.5");
        assert_eq!(device("x", "x", "?"), None);
    }

    #[test]
    fn displays_come_first() {
        let mut all: Vec<_> = [("TV", "BRAVIA"), ("Z", "Google Nest Hub"), ("A", "Google Nest Hub")]
            .into_iter()
            .map(|(name, model)| device(name, model, "5").unwrap())
            .collect();
        sort(&mut all);
        assert_eq!(all.iter().map(|each| each.name.as_str()).collect::<Vec<_>>(), ["A", "Z", "TV"]);
    }
}
