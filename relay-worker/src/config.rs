//! Налаштування й маршрути Worker без типів Cloudflare (перевіряються тестами на хості).

use collective_core::epoch::CollectiveId;
use collective_core::relay::MAX_ENVELOPE_BYTES;
use collective_core::relay_node::HostedCollective;
use collective_core::{fingerprint, KEY_LEN};

/// Найбільше тіло запиту — як `MAX_RELAY_BODY` у `pair_relay.rs`: конверт ≤ 1 МБ і запас на
/// колектив, підпис і поля запиту.
pub const MAX_BODY_BYTES: usize = MAX_ENVELOPE_BYTES + 1024;

/// Дії, які обробляє Durable Object колективу (`node` відповідає сам Worker).
pub const COLLECTIVE_ACTIONS: [&str; 4] = ["journal", "put", "fetch", "ack"];

/// Маршрут: лише `POST /v1/relay/<дія>`; решта (зокрема `/v1/pair/*`) — 404.
pub fn route(method_is_post: bool, path: &str) -> Option<&str> {
    let action = path.strip_prefix("/v1/relay/")?;
    (method_is_post && (action == "node" || COLLECTIVE_ACTIONS.contains(&action))).then_some(action)
}

/// Секрет `RELAY_NODE_KEY`: 64 шістнадцяткові символи.
pub fn parse_node_key(text: &str) -> Result<[u8; KEY_LEN], String> {
    let text = text.trim();
    if text.len() != KEY_LEN * 2 || !text.is_ascii() {
        return Err("RELAY_NODE_KEY: очікується 64 шістнадцяткові символи".to_owned());
    }
    let mut key = [0u8; KEY_LEN];
    for (i, byte) in key.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[2 * i..2 * i + 2], 16)
            .map_err(|_| "RELAY_NODE_KEY: очікується 64 шістнадцяткові символи".to_owned())?;
    }
    Ok(key)
}

/// Змінна `RELAY_COLLECTIVES`: рядки `XXXXX-XXXXX/YYYYY-YYYYY` через кому чи перенесення.
pub fn parse_collectives(text: &str) -> Result<Vec<HostedCollective>, String> {
    text.split([',', '\n', '\r'])
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(HostedCollective::parse)
        .collect()
}

/// Чи є колектив у списку оператора (за відбитком колективу). Перевірка до звернення до
/// Durable Object: сторонні ідентифікатори не створюють об'єктів і не займають сховища.
pub fn listed(allowed: &[HostedCollective], collective: &CollectiveId) -> bool {
    let wanted = fingerprint(collective);
    allowed.iter().any(|entry| entry.collective == wanted)
}

/// Ім'я Durable Object колективу: `hex(колектив)`.
pub fn object_name(collective: &CollectiveId) -> String {
    collective.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_post_relay_actions_are_routed() {
        assert_eq!(route(true, "/v1/relay/node"), Some("node"));
        assert_eq!(route(true, "/v1/relay/put"), Some("put"));
        assert_eq!(route(false, "/v1/relay/put"), None);
        assert_eq!(route(true, "/v1/relay/other"), None);
        assert_eq!(route(true, "/v1/pair/open"), None);
        assert_eq!(route(true, "/"), None);
        assert_eq!(route(true, "/v1/relay/put/x"), None);
    }

    #[test]
    fn node_key_and_collectives_are_parsed_strictly() {
        let key = parse_node_key(&format!(" {} ", "0a".repeat(32))).unwrap();
        assert_eq!(key, [0x0a; KEY_LEN]);
        assert!(parse_node_key("0a").is_err());
        assert!(parse_node_key(&"zz".repeat(32)).is_err());
        assert!(parse_node_key(&"ї".repeat(32)).is_err());

        let list =
            parse_collectives("MZXW6-YTBOI/MZXW6-YTBOJ,\n mzxw6ytboa/MZXW6-YTBOB\r\n\n").unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[1].collective, "MZXW6YTBOA");
        assert!(parse_collectives("").unwrap().is_empty());
        assert!(parse_collectives("MZXW6-YTBOI/MZXW6-YTBOJ, погано").is_err());
    }

    #[test]
    fn unlisted_collectives_do_not_reach_a_durable_object() {
        let collective: CollectiveId = *b"foobar\0\0\0\0\0\0\0\0\0\0";
        let allowed =
            parse_collectives(&format!("{}/MZXW6-YTBOJ", fingerprint(&collective))).unwrap();
        assert!(listed(&allowed, &collective));
        assert!(!listed(&allowed, &[7; 16]));
        assert_eq!(object_name(&[0xab; 16]), "ab".repeat(16));
    }
}
