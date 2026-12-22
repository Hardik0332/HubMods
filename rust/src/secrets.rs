//! Random numbers nobody can guess, and fingerprints.

use base64::Engine;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};

pub fn random<const LENGTH: usize>() -> [u8; LENGTH] {
    let mut bytes = [0; LENGTH];
    getrandom::fill(&mut bytes).expect("Windows always has random numbers");
    bytes
}

/// A number below `end`, each as likely as the others.
pub fn below(end: u32) -> u32 {
    let fair = u32::MAX - u32::MAX % end;
    loop {
        let number = u32::from_le_bytes(random());
        if number < fair {
            return number % end;
        }
    }
}

/// Text for addresses and cookies, made from `LENGTH` random bytes.
pub fn token<const LENGTH: usize>() -> String {
    BASE64_URL_SAFE_NO_PAD.encode(random::<LENGTH>())
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|each| format!("{each:02x}")).collect()
}

pub fn fingerprint(data: impl AsRef<[u8]>) -> String {
    hex(&Sha256::digest(data))
}
