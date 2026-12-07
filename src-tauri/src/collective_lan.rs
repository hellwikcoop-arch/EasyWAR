//! Обмін колективу в локальній мережі (рішення власника 07.12.2026: «Користувач не робить
//! технічні дії, все автоматично»; «LAN спершу, WAN запасний»).
//!
//! Як це працює:
//! - Щойно учасник у цьому сеансі ввів пароль профілю для будь-якої дії в «Колективах»,
//!   застосунок тримає пароль у пам'яті (до виходу з профілю) і сам піднімає вузол обміну —
//!   той самий вузол ретранслятора, що й на сервері EasyWAR, лише на цьому комп'ютері
//!   (`pair_relay::serve_relay_only`, `http` на випадковому порту).
//! - Кожні [`BEACON_EVERY`] він шле в локальну мережу маяк UDP на порт [`BEACON_PORT`]: порт
//!   вузла, його відкритий ключ і для кожного свого колективу мітку HMAC ключем, виведеним із
//!   ключа епохи колективу. Розпізнати мітку може лише учасник цього колективу; назв, імен,
//!   відбитків колективів чи учасників у маяку немає.
//! - Свої конверти (черга відправки) застосунок кладе у власний вузол; конверти сусідів
//!   забирає з їхніх вузлів тим самим підписаним `fetch`/`ack`, що й через сервер EasyWAR, і
//!   перевіряє тим самим шляхом (`accept_envelopes`). Вміст наскрізно зашифрований і
//!   підписаний; вузол сусіда його не читає.
//! - Через сервер EasyWAR (WAN) конверт іде, лише якщо поруч немає учасників колективу або
//!   він не дійшов локально за [`LAN_FIRST_SECONDS`] ([`LanShared::hold_for_lan`]).

use std::collections::{HashMap, HashSet};
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use hmac::{Hmac, Mac};
use sha2::Sha256;
use zeroize::Zeroizing;

use crate::collective::epoch::CollectiveId;
use crate::collective::identity::MemberId;
use crate::collective::relay::Page;
use crate::collective::relay_auth::{AckRequest, AckStatus, FetchRequest, COLLECTIVE_SCOPE};
use crate::collective::{hkdf, random_array, ID_LEN, KEY_LEN};

/// Порт маяків у локальній мережі.
pub const BEACON_PORT: u16 = 47913;
/// Як часто застосунок оголошує свій вузол і обмінюється з сусідами.
pub const BEACON_EVERY: Duration = Duration::from_secs(10);
/// Сусід, від якого стільки не було маяка, вважається відсутнім.
pub const PEER_TTL_SECONDS: i64 = 45;
/// Скільки конверт чекає доставки в локальній мережі, перш ніж піти через сервер EasyWAR.
pub const LAN_FIRST_SECONDS: i64 = 180;
/// Найбільше колективів в одному маяку.
pub const MAX_BEACON_TAGS: usize = 48;

const MAGIC: &[u8; 6] = b"EWLAN1";
const TAG_LEN: usize = 16;
const KEY_INFO: &[u8] = b"EasyWAR LAN beacon key v1";
const TAG_LABEL: &[u8] = b"EasyWAR LAN beacon v1";

type HmacSha256 = Hmac<Sha256>;

/// Маяк запрошення за кодом: `EWPAIR1 ‖ порт (2) ‖ скринька (1)`. Каже лише «на цій адресі
/// зараз хтось запрошує» і номер скриньки — дві перші цифри коду, які й так видно в мережі
/// під час вступу. Секретних чотирьох цифр, колективу й імен у маяку немає; справжність
/// перевіряє сам код (PAKE). За номером скриньки новий учасник звертається лише до свого
/// запрошувача й не витрачає чужі запрошення.
const PAIR_MAGIC: &[u8; 7] = b"EWPAIR1";
/// Скільки запрошувач, від якого не було маяка, ще вважається присутнім.
pub const PAIR_HOST_TTL_SECONDS: i64 = 12;

pub fn encode_pair_beacon(port: u16, slot: u8) -> Vec<u8> {
    [PAIR_MAGIC.as_slice(), &port.to_be_bytes(), &[slot]].concat()
}

/// `(порт, скринька)` з маяка запрошення.
pub fn parse_pair_beacon(bytes: &[u8]) -> Option<(u16, u8)> {
    match bytes.strip_prefix(PAIR_MAGIC.as_slice())? {
        [high, low, slot] => {
            let port = u16::from_be_bytes([*high, *low]);
            (port != 0 && *slot < crate::collective::rendezvous::SLOTS).then_some((port, *slot))
        }
        _ => None,
    }
}

/// Ключ міток маяка для колективу з ключа епохи.
pub fn beacon_key(epoch_key: &[u8; KEY_LEN], collective_id: &CollectiveId) -> [u8; KEY_LEN] {
    *hkdf(epoch_key, collective_id, KEY_INFO)
}

fn tag(
    key: &[u8; KEY_LEN],
    nonce: &[u8; ID_LEN],
    port: u16,
    node: &[u8; KEY_LEN],
) -> [u8; TAG_LEN] {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC приймає ключ будь-якої довжини");
    mac.update(TAG_LABEL);
    mac.update(nonce);
    mac.update(&port.to_be_bytes());
    mac.update(node);
    let full = mac.finalize().into_bytes();
    full[..TAG_LEN].try_into().expect("довжина мітки стала")
}

/// Маяк: `EWLAN1 ‖ nonce (16) ‖ порт (2) ‖ ключ вузла (32) ‖ n (1) ‖ n × мітка (16)`.
pub fn encode_beacon(
    nonce: &[u8; ID_LEN],
    port: u16,
    node: &[u8; KEY_LEN],
    keys: &[[u8; KEY_LEN]],
) -> Vec<u8> {
    let keys = &keys[..keys.len().min(MAX_BEACON_TAGS)];
    let mut out = Vec::with_capacity(MAGIC.len() + ID_LEN + 2 + KEY_LEN + 1 + keys.len() * TAG_LEN);
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(nonce);
    out.extend_from_slice(&port.to_be_bytes());
    out.extend_from_slice(node);
    out.push(keys.len() as u8);
    for key in keys {
        out.extend_from_slice(&tag(key, nonce, port, node));
    }
    out
}

/// Розпізнаний маяк: порт і ключ вузла сусіда та наші колективи, які він оголосив.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Heard {
    pub port: u16,
    pub node: [u8; KEY_LEN],
    pub collectives: Vec<CollectiveId>,
}

/// Розібрати маяк і знайти в ньому наші колективи (`mine`: колектив і ключі міток усіх
/// відомих нам епох). Чуже, пошкоджене чи без наших колективів — `None`.
pub fn match_beacon(bytes: &[u8], mine: &[(CollectiveId, Vec<[u8; KEY_LEN]>)]) -> Option<Heard> {
    let rest = bytes.strip_prefix(MAGIC.as_slice())?;
    if rest.len() < ID_LEN + 2 + KEY_LEN + 1 {
        return None;
    }
    let nonce: [u8; ID_LEN] = rest[..ID_LEN].try_into().ok()?;
    let port = u16::from_be_bytes([rest[ID_LEN], rest[ID_LEN + 1]]);
    let node: [u8; KEY_LEN] = rest[ID_LEN + 2..ID_LEN + 2 + KEY_LEN].try_into().ok()?;
    let count = rest[ID_LEN + 2 + KEY_LEN] as usize;
    let tags = &rest[ID_LEN + 2 + KEY_LEN + 1..];
    if port == 0 || count > MAX_BEACON_TAGS || tags.len() != count * TAG_LEN {
        return None;
    }
    let tags: HashSet<&[u8]> = tags.chunks(TAG_LEN).collect();
    let collectives: Vec<CollectiveId> = mine
        .iter()
        .filter(|(_, keys)| {
            keys.iter()
                .any(|key| tags.contains(tag(key, &nonce, port, &node).as_slice()))
        })
        .map(|(collective, _)| *collective)
        .collect();
    (!collectives.is_empty()).then_some(Heard {
        port,
        node,
        collectives,
    })
}

/// Сусід у локальній мережі: адреса його вузла, ключ із маяка й коли його чули востаннє.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct LanPeer {
    pub addr: SocketAddr,
    pub node_key: [u8; KEY_LEN],
    pub seen_at: i64,
}

/// Стан обміну в локальній мережі, спільний для фонового циклу, вузла й синхронізації через
/// сервер EasyWAR. Лише пам'ять: після перезапуску застосунку все починається спочатку.
#[derive(Default)]
pub struct LanShared {
    held: Mutex<HashMap<String, (u64, Zeroizing<String>)>>,
    peers: Mutex<HashMap<CollectiveId, HashMap<[u8; KEY_LEN], LanPeer>>>,
    /// Повне прочитання «усіх» на нашому вузлі: колектив і учасник → коли.
    fetched: Mutex<HashMap<(CollectiveId, MemberId), i64>>,
    /// Будь-який підписаний запит учасника до нашого вузла: колектив і учасник → коли.
    seen: Mutex<HashMap<(CollectiveId, MemberId), i64>>,
    /// Конверти, які адресат підтвердив на нашому вузлі.
    acked: Mutex<HashSet<[u8; ID_LEN]>>,
    /// Коли конверт уперше ліг у наш вузол.
    put_at: Mutex<HashMap<[u8; ID_LEN], i64>>,
    /// Додаткові діапазони адрес локальної мережі з налаштувань (стандартні — приватні).
    ranges: Mutex<Vec<crate::pair_relay::LanRange>>,
    /// Адреси, з яких щойно чути маяк запрошення за кодом: номер скриньки й коли.
    pair_hosts: Mutex<HashMap<SocketAddr, (u8, i64)>>,
}

impl LanShared {
    /// Задати додаткові діапазони адрес (з налаштувань).
    pub fn set_ranges(&self, ranges: Vec<crate::pair_relay::LanRange>) {
        if let Ok(mut current) = self.ranges.lock() {
            *current = ranges;
        }
    }

    pub fn ranges(&self) -> Vec<crate::pair_relay::LanRange> {
        self.ranges
            .lock()
            .map(|ranges| ranges.clone())
            .unwrap_or_default()
    }

    /// Почути маяк запрошення за кодом (адреса вже перевірена на дозволені межі).
    pub fn note_pair_host(&self, addr: SocketAddr, slot: u8, now: i64) {
        if let Ok(mut hosts) = self.pair_hosts.lock() {
            hosts.retain(|_, (_, at)| now - *at < PAIR_HOST_TTL_SECONDS && *at <= now);
            if hosts.len() < 64 || hosts.contains_key(&addr) {
                hosts.insert(addr, (slot, now));
            }
        }
    }

    /// Хто зараз запрошує поруч зі скринькою `slot` (чуті за [`PAIR_HOST_TTL_SECONDS`]).
    pub fn pair_hosts(&self, slot: u8, now: i64) -> Vec<SocketAddr> {
        let Ok(hosts) = self.pair_hosts.lock() else {
            return Vec::new();
        };
        let mut found: Vec<SocketAddr> = hosts
            .iter()
            .filter(|(_, (heard, at))| {
                *heard == slot && now - *at < PAIR_HOST_TTL_SECONDS && *at <= now
            })
            .map(|(addr, _)| *addr)
            .collect();
        found.sort_unstable();
        found
    }

    /// Тримати пароль профілю для обміну в локальній мережі до кінця сеансу входу.
    pub fn hold(&self, profile_id: &str, session: u64, password: Zeroizing<String>) {
        if let Ok(mut held) = self.held.lock() {
            held.insert(profile_id.to_owned(), (session, password));
        }
    }

    /// Пароль цього сеансу; пароль іншого (старого) сеансу стирається.
    pub fn held(&self, profile_id: &str, session: u64) -> Option<Zeroizing<String>> {
        let mut held = self.held.lock().ok()?;
        match held.get(profile_id) {
            Some((at, password)) if *at == session => Some(password.clone()),
            Some(_) => {
                held.remove(profile_id);
                None
            }
            None => None,
        }
    }

    /// Забути всі паролі (вихід із профілю).
    pub fn forget(&self) {
        if let Ok(mut held) = self.held.lock() {
            held.clear();
        }
    }

    pub fn note_peer(&self, collective_id: CollectiveId, peer: LanPeer) {
        if let Ok(mut peers) = self.peers.lock() {
            peers
                .entry(collective_id)
                .or_default()
                .insert(peer.node_key, peer);
        }
    }

    /// Сусіди колективу, чуті за останні [`PEER_TTL_SECONDS`]; старіші прибираються.
    pub fn peers_for(&self, collective_id: &CollectiveId, now: i64) -> Vec<LanPeer> {
        let Ok(mut peers) = self.peers.lock() else {
            return Vec::new();
        };
        let Some(known) = peers.get_mut(collective_id) else {
            return Vec::new();
        };
        known.retain(|_, peer| peer.seen_at >= now - PEER_TTL_SECONDS);
        let mut out: Vec<LanPeer> = known.values().copied().collect();
        out.sort_by_key(|peer| peer.node_key);
        out
    }

    /// Скільки учасників колективу зараз поруч (для інтерфейсу).
    pub fn nearby(&self, collective_id: &CollectiveId, now: i64) -> usize {
        self.peers_for(collective_id, now).len()
    }

    pub fn note_put(&self, envelope_id: [u8; ID_LEN], now: i64) -> i64 {
        self.put_at
            .lock()
            .map(|mut put| *put.entry(envelope_id).or_insert(now))
            .unwrap_or(now)
    }

    pub fn put_at(&self, envelope_id: &[u8; ID_LEN]) -> Option<i64> {
        self.put_at.lock().ok()?.get(envelope_id).copied()
    }

    pub fn note_fetch(&self, collective_id: CollectiveId, member: MemberId, now: i64) {
        if let Ok(mut fetched) = self.fetched.lock() {
            fetched.insert((collective_id, member), now);
        }
    }

    pub fn fetched_at(&self, collective_id: &CollectiveId, member: &MemberId) -> Option<i64> {
        self.fetched
            .lock()
            .ok()?
            .get(&(*collective_id, *member))
            .copied()
    }

    /// Чи звертався учасник до нашого вузла за останні [`PEER_TTL_SECONDS`] (він поруч у
    /// локальній мережі). Маяк учасника не називає, тому це єдине, що прив'язує сусіда до імені.
    pub fn member_nearby(&self, collective_id: &CollectiveId, member: &MemberId, now: i64) -> bool {
        self.seen.lock().is_ok_and(|seen| {
            seen.get(&(*collective_id, *member))
                .is_some_and(|at| *at >= now - PEER_TTL_SECONDS)
        })
    }

    pub fn note_ack(&self, envelope_id: [u8; ID_LEN]) {
        if let Ok(mut acked) = self.acked.lock() {
            acked.insert(envelope_id);
        }
    }

    pub fn acked(&self, envelope_id: &[u8; ID_LEN]) -> bool {
        self.acked
            .lock()
            .is_ok_and(|acked| acked.contains(envelope_id))
    }

    /// «LAN спершу»: чи притримати конверт від сервера EasyWAR. Так — лише коли поруч є
    /// учасники колективу й конверт ще не пролежав у нашому вузлі [`LAN_FIRST_SECONDS`]
    /// (або ще не ліг туди). Нікого поруч — конверт іде через сервер одразу.
    pub fn hold_for_lan(
        &self,
        collective_id: &CollectiveId,
        envelope_id: &[u8; ID_LEN],
        now: i64,
    ) -> bool {
        if self.peers_for(collective_id, now).is_empty() {
            return false;
        }
        match self.put_at(envelope_id) {
            Some(at) => now - at < LAN_FIRST_SECONDS,
            None => true,
        }
    }

    /// Спостерігач нашого вузла: хто дочитав «усіх» до кінця і які конверти адресати
    /// підтвердили.
    pub fn observe(&self, action: &str, body: &[u8], reply: &[u8], now: i64) {
        if body.len() < ID_LEN {
            return;
        }
        let (id, rest) = body.split_at(ID_LEN);
        let Ok(collective_id) = CollectiveId::try_from(id) else {
            return;
        };
        match action {
            "fetch" => {
                let (Ok(request), Ok(page)) =
                    (FetchRequest::from_bytes(rest), Page::from_bytes(reply))
                else {
                    return;
                };
                if let Ok(mut seen) = self.seen.lock() {
                    seen.insert((collective_id, request.auth.member_id), now);
                }
                if request.scope == COLLECTIVE_SCOPE && !page.has_more {
                    self.note_fetch(collective_id, request.auth.member_id, now);
                }
            }
            "ack" => {
                if let (Ok(request), Some(&code)) = (AckRequest::from_bytes(rest), reply.first()) {
                    if code == AckStatus::Removed.code() {
                        self.note_ack(request.envelope_id);
                    }
                }
            }
            _ => {}
        }
    }
}

/// Місце на диску для конвертів у вузлі застосунку.
const LAN_NODE_CAPACITY_BYTES: usize = 64 * 1024 * 1024;

type Mine = Arc<Mutex<Vec<(CollectiveId, Vec<[u8; KEY_LEN]>)>>>;

fn now_unix() -> i64 {
    chrono::Utc::now().timestamp()
}

/// Запущений вузол застосунку: HTTP для сусідів, сокет маяків і слухач чужих маяків.
pub(crate) struct Service {
    node: crate::collective_sync::LanNode,
    port: u16,
    node_pub: [u8; KEY_LEN],
    send: tokio::net::UdpSocket,
    mine: Mine,
    /// Куди слати маяки (у застосунку — широкомовна адреса локальної мережі).
    targets: Mutex<Vec<SocketAddr>>,
    /// Де цей вузол слухає чужі маяки; `None` — порт зайнятий іншим EasyWAR на цьому комп'ютері.
    #[cfg_attr(not(test), allow(dead_code))]
    beacon_addr: Option<SocketAddr>,
}

impl Service {
    /// Відкрити вузол і почати слухати. Викликається лише коли в профілі є колективи й пароль
    /// уже вводили: без колективів застосунок портів не відкриває.
    /// `listen_at` — де слухати маяки (у застосунку `0.0.0.0:47913`; у перевірках — loopback).
    pub(crate) async fn start(
        dir: &std::path::Path,
        shared: Arc<LanShared>,
        listen_at: SocketAddr,
    ) -> Result<Self, String> {
        use crate::collective::relay_node::{HostedCollective, RelayNode};
        let dir = dir.join("collective-lan");
        let node = tokio::task::spawn_blocking(move || {
            RelayNode::open(dir, Vec::<HostedCollective>::new(), LAN_NODE_CAPACITY_BYTES)
        })
        .await
        .map_err(|error| error.to_string())??;
        let node_pub = node.node_public();
        let node = Arc::new(Mutex::new(node));
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0))
            .await
            .map_err(|error| error.to_string())?;
        let port = listener
            .local_addr()
            .map_err(|error| error.to_string())?
            .port();
        let observer: crate::pair_relay::RelayObserver = {
            let shared = shared.clone();
            Arc::new(move |action, body, reply| shared.observe(action, body, reply, now_unix()))
        };
        tokio::spawn(crate::pair_relay::serve_relay_only(
            listener,
            node.clone(),
            Some(observer),
            std::future::pending(),
        ));
        let send = tokio::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))
            .await
            .map_err(|error| error.to_string())?;
        send.set_broadcast(true)
            .map_err(|error| error.to_string())?;
        let mine = Mine::default();
        // Порт маяків зайнятий (другий EasyWAR на цьому комп'ютері) — лише оголошуємо себе.
        let mut beacon_addr = None;
        if let Ok(socket) = tokio::net::UdpSocket::bind(listen_at).await {
            beacon_addr = socket.local_addr().ok();
            tokio::spawn(listen(socket, mine.clone(), shared, node_pub));
        }
        Ok(Self {
            node,
            port,
            node_pub,
            send,
            mine,
            targets: Mutex::new(broadcast_targets()),
            beacon_addr,
        })
    }

    #[cfg(test)]
    pub(crate) fn beacon_addr(&self) -> Option<SocketAddr> {
        self.beacon_addr
    }

    #[cfg(test)]
    pub(crate) fn set_targets(&self, targets: Vec<SocketAddr>) {
        if let Ok(mut current) = self.targets.lock() {
            *current = targets;
        }
    }

    fn set_mine(&self, mine: Vec<(CollectiveId, Vec<[u8; KEY_LEN]>)>) {
        if let Ok(mut current) = self.mine.lock() {
            *current = mine;
        }
    }

    async fn beacon(&self, keys: &[[u8; KEY_LEN]]) {
        if keys.is_empty() {
            return;
        }
        let beacon = encode_beacon(&beacon_nonce(), self.port, &self.node_pub, keys);
        let targets = self
            .targets
            .lock()
            .map(|targets| targets.clone())
            .unwrap_or_default();
        for target in targets {
            let _ = self.send.send_to(&beacon, target).await;
        }
    }
}

/// Маяк запрошення за кодом із дозволеної адреси — запам'ятати, хто запрошує.
fn hear_pair_beacon(bytes: &[u8], from: SocketAddr, shared: &LanShared) -> bool {
    let Some((port, slot)) = parse_pair_beacon(bytes) else {
        return false;
    };
    let addr = SocketAddr::new(from.ip(), port);
    if crate::pair_relay::lan_address_allowed(&addr, &shared.ranges()) {
        shared.note_pair_host(addr, slot, now_unix());
    }
    true
}

/// Слухати лише маяки запрошень за кодом (новий учасник ще не має колективів, тож вузла
/// обміну в нього немає): працює, поки триває пошук запрошувача.
pub(crate) async fn listen_pair_only(socket: tokio::net::UdpSocket, shared: Arc<LanShared>) {
    let mut buffer = [0u8; 64];
    loop {
        match socket.recv_from(&mut buffer).await {
            Ok((length, from)) => {
                hear_pair_beacon(&buffer[..length], from, &shared);
            }
            Err(_) => tokio::time::sleep(Duration::from_secs(1)).await,
        }
    }
}

/// Слухати маяки: розпізнані (наш колектив, не наш вузол, приватна адреса) стають сусідами.
async fn listen(
    socket: tokio::net::UdpSocket,
    mine: Mine,
    shared: Arc<LanShared>,
    own: [u8; KEY_LEN],
) {
    let mut buffer = [0u8; 2048];
    loop {
        let Ok((length, from)) = socket.recv_from(&mut buffer).await else {
            tokio::time::sleep(Duration::from_secs(1)).await;
            continue;
        };
        if hear_pair_beacon(&buffer[..length], from, &shared) {
            continue;
        }
        let known = mine.lock().map(|mine| mine.clone()).unwrap_or_default();
        let Some(heard) = match_beacon(&buffer[..length], &known) else {
            continue;
        };
        let addr = SocketAddr::new(from.ip(), heard.port);
        if heard.node == own || !crate::pair_relay::lan_address_allowed(&addr, &shared.ranges()) {
            continue;
        }
        let now = now_unix();
        for collective_id in heard.collectives {
            shared.note_peer(
                collective_id,
                LanPeer {
                    addr,
                    node_key: heard.node,
                    seen_at: now,
                },
            );
        }
    }
}

/// Фоновий обмін у локальній мережі, поки застосунок відкрито. Нічого не робить (і портів
/// не відкриває), доки в цьому сеансі входу не введено пароль профілю в «Колективах» або в
/// профілі немає колективів.
pub async fn run(app: tauri::AppHandle, data_dir: std::path::PathBuf) {
    use crate::collective_store::CollectiveStore;
    use crate::collective_sync::LanSecrets;
    use tauri::Manager;

    let mut service: Option<Service> = None;
    let mut secrets: HashMap<(String, CollectiveId), LanSecrets> = HashMap::new();
    let mut ticker = tokio::time::interval(BEACON_EVERY);
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        ticker.tick().await;
        let store = app.state::<CollectiveStore>();
        let current = app.state::<crate::ProfileSession>().current();
        let held = current
            .as_ref()
            .and_then(|(profile, number)| store.lan.held(profile, *number));
        let logged_out = current.is_none();
        let (Some((profile, _)), Some(password)) = (current, held) else {
            // Вихід із профілю: паролі й ключі з пам'яті прибираються, маяки стихають,
            // запрошення за кодом закриваються.
            if logged_out {
                if let Some(pairs) = app.try_state::<crate::collective_pair::PairSessions>() {
                    pairs.cancel_all();
                }
            }
            store.lan.forget();
            secrets.clear();
            if let Some(service) = &service {
                service.set_mine(Vec::new());
            }
            continue;
        };
        if store.lan_collectives(&profile).await.is_empty() {
            continue;
        }
        if service.is_none() {
            // Додаткові діапазони адрес — з налаштувань (далі їх оновлює збереження).
            let _ = store.lan_ranges().await;
            let listen_at = SocketAddr::from((Ipv4Addr::UNSPECIFIED, BEACON_PORT));
            service = Service::start(&data_dir, store.lan.clone(), listen_at)
                .await
                .ok();
        }
        if let Some(service) = &service {
            tick(
                &store,
                &profile,
                &password,
                service,
                &mut secrets,
                now_unix(),
            )
            .await;
        }
    }
}

/// Один крок фонового обміну для профілю з утриманим паролем: оновити ключі (раз на епоху),
/// оголосити вузол маяком і обмінятися з кожним сусідом кожного колективу.
pub(crate) async fn tick(
    store: &crate::collective_store::CollectiveStore,
    profile: &str,
    password: &Zeroizing<String>,
    service: &Service,
    secrets: &mut HashMap<(String, CollectiveId), crate::collective_sync::LanSecrets>,
    now: i64,
) {
    let ids = store.lan_collectives(profile).await;
    secrets.retain(|(owner, id), _| owner == profile && ids.contains(id));
    let (mut mine, mut tags) = (Vec::new(), Vec::new());
    for id in &ids {
        let key = (profile.to_owned(), *id);
        let epoch = store.lan_epoch(profile, id).await.ok();
        let fresh =
            matches!((secrets.get(&key), epoch), (Some(held), Some(epoch)) if held.epoch == epoch);
        if !fresh {
            match store.lan_secrets(profile, password.clone(), *id).await {
                Ok(read) => {
                    secrets.insert(key.clone(), read);
                }
                Err(_) => {
                    secrets.remove(&key);
                    continue;
                }
            }
        }
        let keys = secrets[&key].beacon_keys(id);
        if let Some(latest) = keys.last() {
            tags.push(*latest);
        }
        mine.push((*id, keys));
    }
    service.set_mine(mine);
    service.beacon(&tags).await;
    for id in &ids {
        if let Some(held) = secrets.get(&(profile.to_owned(), *id)) {
            let peers = store.lan.peers_for(id, now);
            let _ = store
                .lan_round(profile, *id, held, &service.node, &peers, now)
                .await;
        }
    }
}

/// Куди слати маяк: обмежена широкомовна адреса локальної мережі.
pub fn broadcast_targets() -> Vec<SocketAddr> {
    vec![SocketAddr::from((Ipv4Addr::BROADCAST, BEACON_PORT))]
}

/// Новий випадковий nonce маяка.
pub fn beacon_nonce() -> [u8; ID_LEN] {
    random_array()
}

#[cfg(test)]
mod tests {
    use super::*;

    const C1: CollectiveId = [1; ID_LEN];
    const C2: CollectiveId = [2; ID_LEN];

    #[test]
    fn pair_beacon_carries_the_slot_and_guests_see_only_their_inviter() {
        let beacon = encode_pair_beacon(50_123, 42);
        assert_eq!(parse_pair_beacon(&beacon), Some((50_123, 42)));
        assert_eq!(parse_pair_beacon(&encode_pair_beacon(0, 42)), None);
        assert_eq!(parse_pair_beacon(&encode_pair_beacon(50_123, 100)), None);
        assert_eq!(parse_pair_beacon(&beacon[..beacon.len() - 1]), None);
        assert_eq!(parse_pair_beacon(b"EWLAN1xyz"), None);
        // Двоє запрошують поруч: новий учасник бачить лише того, чия скринька в його коді.
        let shared = LanShared::default();
        let (a, b): (SocketAddr, SocketAddr) = (
            "192.168.1.10:5000".parse().unwrap(),
            "192.168.1.11:5000".parse().unwrap(),
        );
        shared.note_pair_host(a, 42, 1_000);
        shared.note_pair_host(b, 7, 1_000);
        assert_eq!(shared.pair_hosts(42, 1_001), vec![a]);
        assert_eq!(shared.pair_hosts(7, 1_001), vec![b]);
        assert!(shared
            .pair_hosts(42, 1_000 + PAIR_HOST_TTL_SECONDS)
            .is_empty());
    }

    #[test]
    fn beacon_is_recognised_only_with_the_collective_key() {
        let k1 = beacon_key(&[7; KEY_LEN], &C1);
        let k2 = beacon_key(&[8; KEY_LEN], &C2);
        let node = [9; KEY_LEN];
        let beacon = encode_beacon(&[3; ID_LEN], 50_000, &node, &[k1]);
        let mine = vec![(C1, vec![k1]), (C2, vec![k2])];
        assert_eq!(
            match_beacon(&beacon, &mine),
            Some(Heard {
                port: 50_000,
                node,
                collectives: vec![C1]
            })
        );
        // Без ключа колективу маяк нічого не каже.
        assert_eq!(match_beacon(&beacon, &[(C2, vec![k2])]), None);
        // Той самий ключ епохи в іншому колективі дає інший ключ міток.
        assert_ne!(beacon_key(&[7; KEY_LEN], &C2), k1);
    }

    #[test]
    fn tampered_or_damaged_beacon_is_ignored() {
        let k1 = beacon_key(&[7; KEY_LEN], &C1);
        let mine = vec![(C1, vec![k1])];
        let beacon = encode_beacon(&[3; ID_LEN], 50_000, &[9; KEY_LEN], &[k1]);
        // Підмінений порт чи ключ вузла — мітка не сходиться.
        let mut port = beacon.clone();
        port[MAGIC.len() + ID_LEN + 1] ^= 1;
        assert_eq!(match_beacon(&port, &mine), None);
        let mut node = beacon.clone();
        node[MAGIC.len() + ID_LEN + 2] ^= 1;
        assert_eq!(match_beacon(&node, &mine), None);
        assert_eq!(match_beacon(&beacon[..beacon.len() - 1], &mine), None);
        assert_eq!(match_beacon(b"EWLAN0", &mine), None);
        assert_eq!(match_beacon(&[], &mine), None);
    }

    #[test]
    fn beacon_carries_no_collective_identifiers() {
        let k1 = beacon_key(&[7; KEY_LEN], &C1);
        let beacon = encode_beacon(&[3; ID_LEN], 50_000, &[9; KEY_LEN], &[k1]);
        assert!(!beacon.windows(ID_LEN).any(|w| w == C1));
        assert!(beacon.len() <= 6 + 16 + 2 + 32 + 1 + MAX_BEACON_TAGS * 16);
    }

    #[test]
    fn hold_for_lan_only_while_members_are_nearby_and_not_too_long() {
        let lan = LanShared::default();
        let envelope = [5; ID_LEN];
        assert!(!lan.hold_for_lan(&C1, &envelope, 1_000));
        lan.note_peer(
            C1,
            LanPeer {
                addr: "192.168.1.2:4000".parse().unwrap(),
                node_key: [1; KEY_LEN],
                seen_at: 1_000,
            },
        );
        assert!(lan.hold_for_lan(&C1, &envelope, 1_000));
        lan.note_put(envelope, 1_000);
        // Сусід зник — притримувати нема для кого.
        assert!(!lan.hold_for_lan(&C1, &[6; ID_LEN], 1_000 + PEER_TTL_SECONDS + 1));
        // Сусід далі поруч, але конверт уже довго чекає — іде через сервер.
        let later = 1_000 + LAN_FIRST_SECONDS;
        lan.note_peer(
            C1,
            LanPeer {
                addr: "192.168.1.2:4000".parse().unwrap(),
                node_key: [1; KEY_LEN],
                seen_at: later,
            },
        );
        assert!(lan.hold_for_lan(&C1, &envelope, later - 1));
        assert!(!lan.hold_for_lan(&C1, &envelope, later));
    }

    /// Слухач маяків: наш колектив від чужого вузла стає сусідом; власний маяк і чужий
    /// колектив — ні.
    #[tokio::test]
    async fn listener_turns_a_recognised_beacon_into_a_peer() {
        let key = beacon_key(&[7; KEY_LEN], &C1);
        let shared = Arc::new(LanShared::default());
        let mine: Mine = Arc::new(Mutex::new(vec![(C1, vec![key])]));
        let socket = tokio::net::UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let target = socket.local_addr().unwrap();
        let own = [4; KEY_LEN];
        tokio::spawn(listen(socket, mine, shared.clone(), own));
        let sender = tokio::net::UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let other = beacon_key(&[8; KEY_LEN], &C2);
        for (node, keys) in [(own, [key]), ([5; KEY_LEN], [other]), ([6; KEY_LEN], [key])] {
            let beacon = encode_beacon(&beacon_nonce(), 40_123, &node, &keys);
            sender.send_to(&beacon, target).await.unwrap();
        }
        let mut peers = Vec::new();
        for _ in 0..50 {
            peers = shared.peers_for(&C1, now_unix());
            if !peers.is_empty() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(peers.len(), 1);
        assert_eq!(peers[0].node_key, [6; KEY_LEN]);
        assert_eq!(peers[0].addr, "127.0.0.1:40123".parse().unwrap());
        assert!(shared.peers_for(&C2, now_unix()).is_empty());
    }

    #[test]
    fn password_lives_only_for_its_session() {
        let lan = LanShared::default();
        lan.hold("p", 1, Zeroizing::new("пароль".into()));
        assert!(lan.held("p", 1).is_some());
        assert!(lan.held("p", 2).is_none());
        assert!(lan.held("p", 1).is_none());
    }
}
