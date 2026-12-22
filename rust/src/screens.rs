//! Other screens that show the deck in their browser: Echo Show, tablets, phones.
//!
//! A deck can start programs on this PC, so a screen has to be allowed once. It shows a code,
//! the window shows the same code, and the user compares them. The screen then keeps a secret,
//! of which only a fingerprint is saved here.

use std::time::{Duration, Instant};

use log::info;
use serde::{Deserialize, Serialize};

use crate::secrets::{below, fingerprint, hex, random, token};

pub const WAITING_AT_MOST: usize = 5;
/// A waiting screen asks every two seconds.
const GONE: Duration = Duration::from_secs(10);

/// What the browser calls itself, and what people call it.
const KINDS: [(&str, &str); 10] = [
    ("Kepler", "Echo Show"),
    ("; AEO", "Echo Show"),
    ("Silk", "Echo Show or Fire tablet"),
    ("iPad", "iPad"),
    ("iPhone", "iPhone"),
    ("Android", "Android device"),
    ("CrOS", "Chromebook"),
    ("Macintosh", "Mac or iPad"),
    ("Windows", "Windows PC"),
    ("Linux", "Linux device"),
];

pub fn name_for(agent: &str) -> &'static str {
    KINDS.iter().find(|(sign, _)| agent.contains(sign)).map_or("Browser", |(_, name)| name)
}

/// An allowed screen, as the settings keep it.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct Known {
    pub id: String,
    pub name: String,
    /// The fingerprint of its secret.
    pub key: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Answer {
    Undecided,
    /// With the secret it has to keep. Given out once.
    Allowed(String),
    Refused,
}

struct Waiting {
    ticket: String,
    name: &'static str,
    code: String,
    seen: Instant,
    answer: Answer,
}

type Save = Box<dyn Fn(&[Known]) + Send>;

pub struct Screens {
    pub known: Vec<Known>,
    save: Save,
    waiting: Vec<Waiting>,
}

impl Screens {
    pub fn new(known: Vec<Known>, save: impl Fn(&[Known]) + Send + 'static) -> Self {
        Self { known, save: Box::new(save), waiting: Vec::new() }
    }

    // ---- for the screen

    /// (ticket, code) for a new screen, or none if too many are waiting.
    pub fn ask(&mut self, agent: &str, now: Instant) -> Option<(String, String)> {
        self.clean(now);
        if self.waiting.len() >= WAITING_AT_MOST {
            return None;
        }
        let code = loop {
            let code = format!("{:04}", below(10_000));
            if self.waiting.iter().all(|each| each.code != code) {
                break code;
            }
        };
        let (ticket, name) = (token::<24>(), name_for(agent));
        info!("a new screen ({name}) asks to show the deck");
        let waiting =
            Waiting { ticket: ticket.clone(), name, code: code.clone(), seen: now, answer: Answer::Undecided };
        self.waiting.push(waiting);
        Some((ticket, code))
    }

    pub fn answer(&mut self, ticket: &str, now: Instant) -> Answer {
        self.clean(now);
        let Some(at) = self.waiting.iter().position(|each| each.ticket == ticket) else {
            return Answer::Refused;
        };
        self.waiting[at].seen = now;
        if self.waiting[at].answer == Answer::Undecided { Answer::Undecided } else { self.waiting.remove(at).answer }
    }

    /// The id of the allowed screen that keeps this secret.
    pub fn find(&self, secret: &str) -> Option<&str> {
        let key = fingerprint(secret); // which tells nothing about the secret, however long comparing takes
        self.known.iter().find(|each| each.key == key).map(|each| each.id.as_str())
    }

    // ---- for the window

    /// (code, name) of the screens that wait for the user.
    pub fn waiting(&mut self, now: Instant) -> Vec<(String, &'static str)> {
        self.clean(now);
        let open = self.waiting.iter().filter(|each| each.answer == Answer::Undecided);
        open.map(|each| (each.code.clone(), each.name)).collect()
    }

    pub fn allow(&mut self, code: &str) {
        let Some(waiting) = self.undecided(code) else { return };
        let (secret, name) = (token::<32>(), waiting.name);
        waiting.answer = Answer::Allowed(secret.clone());
        self.known.push(Known { id: hex(&random::<4>()), name: name.into(), key: fingerprint(secret) });
        (self.save)(&self.known);
        info!("allowed a new screen: {name}");
    }

    pub fn refuse(&mut self, code: &str) {
        if let Some(waiting) = self.undecided(code) {
            waiting.answer = Answer::Refused;
        }
    }

    pub fn forget(&mut self, id: &str) {
        self.known.retain(|each| each.id != id);
        (self.save)(&self.known);
    }

    fn undecided(&mut self, code: &str) -> Option<&mut Waiting> {
        self.waiting.iter_mut().find(|each| each.code == code && each.answer == Answer::Undecided)
    }

    fn clean(&mut self, now: Instant) {
        self.waiting.retain(|each| now.duration_since(each.seen) < GONE);
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use super::*;

    const SILK: &str = "Mozilla/5.0 (Linux; Android 9; AEOCH) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.4.1 like Chrome/120 Safari/537.36";
    const NEW_ECHO: &str =
        "Mozilla/5.0 (Linux; Kepler 2.0; AEOMD user/197; wv) AppleWebKit/537.36 Chrome/144.0.7559.246";

    type Saved = Arc<Mutex<Vec<Vec<Known>>>>;

    fn screens() -> (Screens, Saved) {
        let saved = Saved::default();
        let copy = saved.clone();
        (Screens::new(vec![], move |known| copy.lock().unwrap().push(known.to_vec())), saved)
    }

    #[test]
    fn allowed_after_comparing_the_code() {
        let ((mut screens, saved), now) = (screens(), Instant::now());
        let (ticket, code) = screens.ask(SILK, now).unwrap();
        assert!(code.len() == 4 && code.bytes().all(|each| each.is_ascii_digit()));
        assert_eq!(screens.waiting(now), [(code.clone(), "Echo Show")]);
        assert_eq!(screens.answer(&ticket, now), Answer::Undecided);
        screens.allow("no such code");
        assert_eq!(screens.answer(&ticket, now), Answer::Undecided);
        screens.allow(&code);
        assert_eq!(screens.waiting(now), []);
        let Answer::Allowed(secret) = screens.answer(&ticket, now) else { panic!("not allowed") };
        let known = saved.lock().unwrap().last().unwrap().clone();
        assert_eq!(screens.find(&secret), Some(known[0].id.as_str()));
        assert!(!format!("{known:?}").contains(&secret)); // only a fingerprint is kept
        assert_eq!(screens.answer(&ticket, now), Answer::Refused); // given out once
        assert_eq!(screens.find(""), None);
        screens.forget(&known[0].id);
        assert_eq!((screens.find(&secret), saved.lock().unwrap().last().unwrap().len()), (None, 0));
    }

    #[test]
    fn refused_gone_and_too_many() {
        let ((mut screens, saved), start) = (screens(), Instant::now());
        let (ticket, code) = screens.ask("", start).unwrap();
        screens.refuse(&code);
        assert_eq!((screens.answer(&ticket, start), saved.lock().unwrap().len()), (Answer::Refused, 0));
        let tickets: Vec<_> = (0..WAITING_AT_MOST).map(|_| screens.ask("", start).unwrap()).collect();
        let codes: std::collections::HashSet<_> = tickets.iter().map(|(_, code)| code).collect();
        assert_eq!(codes.len(), WAITING_AT_MOST);
        assert_eq!(screens.ask("", start), None);
        screens.answer(&tickets[0].0, start + Duration::from_secs(9));
        // Only the first asked again.
        assert_eq!(screens.waiting(start + Duration::from_secs(15)), [(tickets[0].1.clone(), "Browser")]);
    }

    #[test]
    fn names() {
        for (agent, name) in [
            (NEW_ECHO, "Echo Show"),
            ("... Android 11; KFTRWI) ... Silk/1", "Echo Show or Fire tablet"),
            ("(iPad; CPU OS 12_5)", "iPad"),
            ("curl/8", "Browser"),
        ] {
            assert_eq!(name_for(agent), name);
        }
    }
}
