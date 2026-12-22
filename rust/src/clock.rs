//! Decides when the Hub shows a dim clock instead of the deck.

use std::time::{Duration, Instant};

use serde::Deserialize;
use windows::Win32::Globalization::{GetTimeFormatEx, TIME_NOSECONDS};
use windows::Win32::System::SystemInformation::GetLocalTime;
use windows::core::PCWSTR;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum When {
    Never,
    Night,
    Always,
}

/// The "clock" setting.
#[derive(Clone, Debug, Deserialize)]
pub struct Rule {
    pub when: When,
    /// Minutes without a touch.
    pub after: u64,
    pub from: String,
    pub to: String,
}

fn minutes(time: &str) -> u32 {
    let (hours, minutes) = time.split_once(':').unwrap_or(("0", "0"));
    hours.parse().unwrap_or(0) * 60 + minutes.parse().unwrap_or(0)
}

/// `now` in minutes since midnight. The span may pass midnight; equal times mean all day.
pub fn is_between(now: u32, start: &str, end: &str) -> bool {
    let (first, last) = (minutes(start), minutes(end));
    if first < last { first <= now && now < last } else { now >= first || now < last }
}

/// The time, written the way Windows is set to write it.
pub fn time_text() -> String {
    let mut text = [0; 80];
    unsafe { GetTimeFormatEx(PCWSTR::null(), TIME_NOSECONDS, None, PCWSTR::null(), Some(&mut text)) };
    crate::display::text(&text)
}

/// The time of day in minutes.
pub fn minute_of_day() -> u32 {
    let time = unsafe { GetLocalTime() };
    u32::from(time.wHour) * 60 + u32::from(time.wMinute)
}

/// Knows how long nobody has touched the deck.
pub struct Idle(Instant);

impl Idle {
    pub fn new(now: Instant) -> Self {
        Self(now)
    }

    pub fn touch(&mut self, now: Instant) {
        self.0 = now;
    }

    /// `minute` is the time of day in minutes.
    pub fn wants_clock(&self, now: Instant, minute: u32, rule: &Rule) -> bool {
        let waited = now.duration_since(self.0) >= Duration::from_secs(rule.after * 60);
        waited
            && match rule.when {
                When::Never => false,
                When::Always => true,
                When::Night => is_between(minute, &rule.from, &rule.to),
            }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hours() {
        for (now, start, end, inside) in [
            ("23:00", "23:00", "07:00", true),
            ("06:59", "23:00", "07:00", true),
            ("07:00", "23:00", "07:00", false),
            ("12:00", "23:00", "07:00", false),
            ("13:00", "13:00", "14:30", true),
            ("14:30", "13:00", "14:30", false),
            ("00:00", "13:00", "14:30", false),
            ("12:00", "08:00", "08:00", true),
        ] {
            assert_eq!(is_between(minutes(now), start, end), inside, "{now} {start} {end}");
        }
    }

    #[test]
    fn waits_for_the_last_touch() {
        let start = Instant::now();
        let at = |seconds| start + Duration::from_secs(seconds);
        let night = Rule { when: When::Night, after: 5, from: "23:00".into(), to: "07:00".into() };
        let (midnight, noon) = (0, 720);
        let mut idle = Idle::new(start);
        assert!(!idle.wants_clock(at(299), midnight, &night));
        assert!(idle.wants_clock(at(300), midnight, &night));
        assert!(!idle.wants_clock(at(300), noon, &night));
        assert!(idle.wants_clock(at(300), noon, &Rule { when: When::Always, ..night.clone() }));
        assert!(!idle.wants_clock(at(99999), midnight, &Rule { when: When::Never, ..night.clone() }));
        idle.touch(at(300));
        assert!(!idle.wants_clock(at(599), midnight, &night));
    }

    #[test]
    fn time_has_no_seconds() {
        let text = time_text();
        assert_eq!(
            text.split(|each: char| !each.is_ascii_digit()).filter(|part| !part.is_empty()).count(),
            2,
            "{text}"
        );
    }
}
