//! Налаштування й маршрути Worker без типів Cloudflare (перевіряються тестами на хості).

use collective_core::epoch::CollectiveId;
use collective_core::relay::MAX_ENVELOPE_BYTES;
use collective_core::relay_node::HostedPolicy;
use collective_core::{fingerprint, KEY_LEN};
use futures_util::{Stream, StreamExt};

/// Найбільше тіло запиту — як `MAX_RELAY_BODY` у `pair_relay.rs`: конверт ≤ 1 МБ і запас на
/// колектив, підпис і поля запиту.
pub const MAX_BODY_BYTES: usize = MAX_ENVELOPE_BYTES + 1024;

/// Чи вкладається заявлена довжина тіла (`Content-Length`) у межу. Заголовка немає (тіло
/// частинами) — вирішує читання з межею [`read_capped`]; нечислове значення — відмова.
pub fn declared_length_fits(header: Option<&str>, cap: usize) -> bool {
    match header {
        None => true,
        Some(text) => text
            .trim()
            .parse::<u64>()
            .is_ok_and(|length| length <= cap as u64),
    }
}

/// Прочитати тіло частинами, не більше `cap` байтів: щойно межу перевищено, читання
/// припиняється (потік скасовується) і повертається `None`. Так у пам'яті ізолята ніколи не
/// лежить більше `cap` і однієї частини — як `Limited` у `pair_relay.rs`.
pub async fn read_capped<S, E>(mut stream: S, cap: usize) -> Result<Option<Vec<u8>>, E>
where
    S: Stream<Item = Result<Vec<u8>, E>> + Unpin,
{
    let mut body = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        if chunk.len() > cap - body.len() {
            return Ok(None);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(Some(body))
}

/// Дії, які обробляє Durable Object колективу (`node` відповідає сам Worker).
pub const COLLECTIVE_ACTIONS: [&str; 4] = ["journal", "put", "fetch", "ack"];

/// Маршрут: лише `POST /v1/relay/<дія>`; решта (зокрема `/v1/pair/*`) — 404.
pub fn route(method_is_post: bool, path: &str) -> Option<&str> {
    let action = path.strip_prefix("/v1/relay/")?;
    (method_is_post && (action == "node" || COLLECTIVE_ACTIONS.contains(&action))).then_some(action)
}

/// Дії сервера зустрічі для вступу за кодом (рішення власника 07.12.2026: код і
/// підтвердження запрошувача). Обробляє один Durable Object [`PAIR_OBJECT`].
pub const PAIR_ACTIONS: [&str; 5] = ["open", "join", "post", "take", "close"];
/// Ім'я єдиного Durable Object скриньок (стан — лише в пам'яті).
pub const PAIR_OBJECT: &str = "pair";
/// Найбільше тіло запиту до сервера зустрічі: повідомлення в межах Worker, номер скриньки,
/// ключ доступу й запас.
pub const MAX_PAIR_BODY_BYTES: usize =
    collective_core::rendezvous::RendezvousLimits::worker().max_message + 64;

/// Маршрут сервера зустрічі: лише `POST /v1/pair/<дія>`.
pub fn pair_route(method_is_post: bool, path: &str) -> Option<&str> {
    let action = path.strip_prefix("/v1/pair/")?;
    (method_is_post && PAIR_ACTIONS.contains(&action)).then_some(action)
}

/// Скільки нових скриньок і спроб приєднатися дозволено з однієї адреси за хвилину: сервер
/// один на всіх, тож одна адреса не має вичерпати спільні ліміти.
pub const PAIR_PER_ADDRESS: usize = 12;
const PAIR_WINDOW_SECONDS: i64 = 60;
const PAIR_ADDRESSES: usize = 4096;

/// Ліміт `open`/`join` за адресою клієнта (пам'ять Durable Object скриньок).
#[derive(Default)]
pub struct PairLimiter {
    seen: std::collections::HashMap<String, std::collections::VecDeque<i64>>,
}

impl PairLimiter {
    /// Чи можна ще одну дію `open`/`join` з адреси `address` у момент `now`. Решта дій
    /// (обмін повідомленнями у вже відкритій скриньці) не рахується.
    pub fn allow(&mut self, address: &str, now: i64) -> bool {
        self.seen.retain(|_, times| {
            while times
                .front()
                .is_some_and(|at| now - at >= PAIR_WINDOW_SECONDS || *at > now)
            {
                times.pop_front();
            }
            !times.is_empty()
        });
        if !self.seen.contains_key(address) && self.seen.len() >= PAIR_ADDRESSES {
            return false;
        }
        let times = self.seen.entry(address.to_owned()).or_default();
        if times.len() >= PAIR_PER_ADDRESS {
            return false;
        }
        times.push_back(now);
        true
    }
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

/// Змінна `RELAY_COLLECTIVES`: `*` (відкритий режим) або рядки `XXXXX-XXXXX/YYYYY-YYYYY`
/// через кому чи перенесення.
pub fn parse_collectives(text: &str) -> Result<HostedPolicy, String> {
    HostedPolicy::parse(text)
}

/// Чи обслуговує оператор колектив (за відбитком колективу). Перевірка до звернення до
/// Durable Object: у режимі списку сторонні ідентифікатори не створюють об'єктів і не займають
/// сховища; у відкритому режимі не відсікається ніхто (захист — засновник першого журналу й
/// квота на колектив).
pub fn listed(allowed: &HostedPolicy, collective: &CollectiveId) -> bool {
    allowed.lists_collective(&fingerprint(collective))
}

/// Ім'я Durable Object колективу: `hex(колектив)`.
pub fn object_name(collective: &CollectiveId) -> String {
    collective.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::future::Future;
    use std::pin::pin;
    use std::task::{Context, Poll, Waker};

    /// Потоки в тестах завжди готові: одного опитування досить.
    fn ready<T>(future: impl Future<Output = T>) -> T {
        match pin!(future).poll(&mut Context::from_waker(Waker::noop())) {
            Poll::Ready(value) => value,
            Poll::Pending => panic!("потік у тесті не готовий"),
        }
    }

    #[test]
    fn oversized_or_garbled_content_length_is_rejected_before_reading() {
        assert!(declared_length_fits(None, 10));
        assert!(declared_length_fits(Some("10"), 10));
        assert!(declared_length_fits(Some(" 0 "), 10));
        assert!(!declared_length_fits(Some("11"), 10));
        assert!(!declared_length_fits(Some("104857600"), MAX_BODY_BYTES));
        assert!(!declared_length_fits(Some("-1"), 10));
        assert!(!declared_length_fits(Some("ten"), 10));
        assert!(!declared_length_fits(Some("99999999999999999999999"), 10));
        assert!(declared_length_fits(
            Some(&MAX_BODY_BYTES.to_string()),
            MAX_BODY_BYTES
        ));
    }

    #[test]
    fn body_is_read_with_a_cap_and_stops_at_the_first_excess_chunk() {
        let chunks = |sizes: &[usize]| {
            futures_util::stream::iter(
                sizes
                    .iter()
                    .map(|&n| Ok::<_, ()>(vec![7u8; n]))
                    .collect::<Vec<_>>(),
            )
        };
        assert_eq!(ready(read_capped(chunks(&[]), 10)), Ok(Some(Vec::new())));
        assert_eq!(
            ready(read_capped(chunks(&[4, 6]), 10)),
            Ok(Some(vec![7; 10]))
        );
        assert_eq!(ready(read_capped(chunks(&[4, 7]), 10)), Ok(None));
        // Після перевищення решта потоку не читається (третя частина — помилка, її не видно).
        let mut seen = 0;
        let stream = futures_util::stream::iter([Ok(vec![0; 6]), Ok(vec![0; 6]), Err("далі")])
            .inspect(|_| seen += 1);
        assert_eq!(ready(read_capped(stream, 10)), Ok(None));
        assert_eq!(seen, 2);
        let failing = futures_util::stream::iter([Ok(vec![0; 2]), Err("обрив")]);
        assert_eq!(ready(read_capped(failing, 10)), Err("обрив"));
    }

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
    fn only_post_pair_actions_are_routed_and_addresses_are_limited() {
        assert_eq!(pair_route(true, "/v1/pair/open"), Some("open"));
        assert_eq!(pair_route(true, "/v1/pair/take"), Some("take"));
        assert_eq!(pair_route(false, "/v1/pair/open"), None);
        assert_eq!(pair_route(true, "/v1/pair/other"), None);
        assert_eq!(pair_route(true, "/v1/relay/put"), None);
        assert!(MAX_PAIR_BODY_BYTES < MAX_BODY_BYTES);

        let mut limiter = PairLimiter::default();
        for _ in 0..PAIR_PER_ADDRESS {
            assert!(limiter.allow("198.51.100.7", 1_000));
        }
        assert!(!limiter.allow("198.51.100.7", 1_001));
        assert!(limiter.allow("198.51.100.8", 1_001), "інша адреса");
        assert!(limiter.allow("198.51.100.7", 1_000 + 60), "нове вікно");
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
        let HostedPolicy::Listed(list) = list else {
            panic!("очікувався список")
        };
        assert_eq!(list.len(), 2);
        assert_eq!(list[1].collective, "MZXW6YTBOA");
        assert_eq!(parse_collectives("").unwrap(), HostedPolicy::Listed(vec![]));
        assert_eq!(parse_collectives(" * ").unwrap(), HostedPolicy::Any);
        assert!(parse_collectives("*,MZXW6-YTBOI/MZXW6-YTBOJ").is_err());
        assert!(parse_collectives("MZXW6-YTBOI/MZXW6-YTBOJ, погано").is_err());
    }

    #[test]
    fn unlisted_collectives_do_not_reach_a_durable_object() {
        let collective: CollectiveId = *b"foobar\0\0\0\0\0\0\0\0\0\0";
        let allowed =
            parse_collectives(&format!("{}/MZXW6-YTBOJ", fingerprint(&collective))).unwrap();
        assert!(listed(&allowed, &collective));
        assert!(!listed(&allowed, &[7; 16]));
        assert!(!listed(&parse_collectives("").unwrap(), &collective));
        assert_eq!(object_name(&[0xab; 16]), "ab".repeat(16));
    }

    #[test]
    fn open_mode_does_not_filter_before_the_durable_object() {
        let open = parse_collectives("*").unwrap();
        assert!(listed(&open, &[7; 16]));
        assert!(listed(&open, &[0; 16]));
    }
}
