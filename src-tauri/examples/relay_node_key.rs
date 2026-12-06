//! Ключ вузла EasyWAR Relay для Cloudflare Worker (`docs/RELAY_CLOUDFLARE.md`).
//!
//! `cargo run --example relay_node_key` — новий випадковий секрет: друкує
//! `RELAY_NODE_KEY=<64 hex>` (значення для `wrangler secret put RELAY_NODE_KEY`) і відбиток
//! відкритого ключа вузла, який учасники звіряють у налаштуваннях колективу.
//!
//! `cargo run --example relay_node_key -- --check` — читає вже наявний секрет (64 hex) зі
//! стандартного входу й друкує лише його відбиток (секрет не потрапляє в історію оболонки).
//!
//! Секрет не зберігається ніде, крім виводу: не комітьте його й не пересилайте в чатах.

use std::io::Read;
use std::process::ExitCode;

use collective_core::identity::DeviceIdentity;
use collective_core::{fingerprint, random_array, KEY_LEN};

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn from_hex(text: &str) -> Option<[u8; KEY_LEN]> {
    let text = text.trim();
    if text.len() != KEY_LEN * 2 || !text.is_ascii() {
        return None;
    }
    let mut out = [0u8; KEY_LEN];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[2 * i..2 * i + 2], 16).ok()?;
    }
    Some(out)
}

fn node_fingerprint(secret: &[u8; KEY_LEN]) -> String {
    fingerprint(&DeviceIdentity::from_secret(secret).public().0)
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.as_slice() {
        [] => {
            let secret: [u8; KEY_LEN] = random_array();
            println!("RELAY_NODE_KEY={}", to_hex(&secret));
            println!("Відбиток ключа вузла: {}", node_fingerprint(&secret));
            ExitCode::SUCCESS
        }
        [flag] if flag == "--check" => {
            let mut text = String::new();
            if std::io::stdin().read_to_string(&mut text).is_err() {
                eprintln!("не вдалося прочитати секрет зі стандартного входу");
                return ExitCode::FAILURE;
            }
            let text = text.trim().trim_start_matches("RELAY_NODE_KEY=");
            match from_hex(text) {
                Some(secret) => {
                    println!("Відбиток ключа вузла: {}", node_fingerprint(&secret));
                    ExitCode::SUCCESS
                }
                None => {
                    eprintln!("секрет має бути 64 шістнадцяткові символи");
                    ExitCode::FAILURE
                }
            }
        }
        _ => {
            eprintln!("використання: relay_node_key [--check]");
            ExitCode::FAILURE
        }
    }
}
