//! Сервер зустрічі для вступу за кодом (E8, обмін між містами; рішення JE від 30.10.2026
//! 09:30Z). Зводить дві копії EasyWAR за номером скриньки — двома першими цифрами коду
//! ([`PairCode::slot`](super::pairing::PairCode::slot)) — і пересилає між ними непрозорі
//! повідомлення: PAKE, теги підтвердження і кадри [`PairChannel`](super::pairing::PairChannel).
//!
//! Що сервер знає: номер скриньки, час, розміри повідомлень. Чого не знає: чотирьох секретних
//! цифр, ключів, членства, вмісту. Членства він не дає: вступ завершує лише підписаний запис
//! у журналі складу після підтвердження обох сторін.
//!
//! Обмеження (план власника, 4.2):
//! - скринька живе [`CODE_TTL_SECONDS`]; одна скринька — один новий учасник: друга спроба
//!   приєднатися до вже зайнятої скриньки відхиляється й рахується як підозріла;
//! - глобальні ліміти відкриття скриньок і спроб приєднання за хвилину ([`RATE_WINDOW_SECONDS`]);
//! - черга на кожну сторону обмежена кількістю й розміром повідомлень.
//!
//! Модуль — чиста логіка без мережі: HTTP-обгортка й окремий процес сервера — наступний
//! зріз. Стан тримається лише в пам'яті й зникає з перезапуском.

use std::collections::{HashMap, VecDeque};

use super::pairing::{CODE_TTL_SECONDS, MAX_FRAME_PLAINTEXT};
use super::{random_array, ID_LEN};

/// Скільки скриньок (дві цифри коду).
pub const SLOTS: u8 = 100;
/// Вікно глобальних лімітів.
pub const RATE_WINDOW_SECONDS: i64 = 60;
/// Скільки нових скриньок за вікно.
pub const MAX_OPENS_PER_WINDOW: usize = 30;
/// Скільки спроб приєднання за вікно (зокрема невдалих).
pub const MAX_JOINS_PER_WINDOW: usize = 30;
/// Найбільше повідомлення: кадр каналу з запасом на заголовок і тег.
pub const MAX_MESSAGE: usize = MAX_FRAME_PLAINTEXT + 256;
/// Скільки повідомлень чекає на одну сторону.
pub const MAX_QUEUED: usize = 16;

/// Межі сервера зустрічі. Стандартні — для сервера в застосунку чи на своєму комп'ютері;
/// Worker на Cloudflare має обмежену пам'ять і задає менші ([`RendezvousLimits::worker`]).
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct RendezvousLimits {
    pub max_message: usize,
    /// Скільки байтів повідомлень разом чекає в усіх скриньках.
    pub max_queued_bytes: usize,
    pub max_opens_per_window: usize,
    pub max_joins_per_window: usize,
}

impl Default for RendezvousLimits {
    fn default() -> Self {
        Self {
            max_message: MAX_MESSAGE,
            max_queued_bytes: usize::MAX,
            max_opens_per_window: MAX_OPENS_PER_WINDOW,
            max_joins_per_window: MAX_JOINS_PER_WINDOW,
        }
    }
}

impl RendezvousLimits {
    /// Спільний сервер EasyWAR на Cloudflare: повідомлення до 256 КіБ, разом у черзі до
    /// 24 МіБ, більше відкриттів і спроб за хвилину (сервер один на всіх).
    pub const fn worker() -> Self {
        Self {
            max_message: 256 * 1024,
            max_queued_bytes: 24 * 1024 * 1024,
            max_opens_per_window: 120,
            max_joins_per_window: 120,
        }
    }
}

/// Ключ доступу сторони до скриньки: випадкові 16 байтів, видаються при відкритті чи
/// приєднанні й ходять лише в захищеному транспорті (TLS).
pub type SlotToken = [u8; ID_LEN];

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RendezvousDenied {
    /// Усі 100 скриньок зайняті.
    Full,
    /// Перевищено глобальний ліміт за хвилину.
    RateLimited,
    /// Скриньки немає або строк минув.
    NoSuchSlot,
    /// До скриньки вже приєднався новий учасник.
    AlreadyJoined,
    /// Невідомий ключ доступу.
    BadToken,
    /// Повідомлення завелике.
    TooLarge,
    /// Інша сторона не забирає повідомлення.
    QueueFull,
}

impl RendezvousDenied {
    pub fn message(self) -> &'static str {
        match self {
            RendezvousDenied::Full => "усі скриньки зайняті, спробуйте за кілька хвилин",
            RendezvousDenied::RateLimited => "забагато спроб, спробуйте за хвилину",
            RendezvousDenied::NoSuchSlot => "код не знайдено або строк минув",
            RendezvousDenied::AlreadyJoined => "за цим кодом уже приєднуються",
            RendezvousDenied::BadToken => "доступ до скриньки не підтверджено",
            RendezvousDenied::TooLarge => "повідомлення завелике",
            RendezvousDenied::QueueFull => "інша сторона не відповідає",
        }
    }
}

impl RendezvousDenied {
    /// Короткий код у тілі відповіді HTTP.
    pub fn code(self) -> &'static str {
        match self {
            RendezvousDenied::Full => "full",
            RendezvousDenied::RateLimited => "rate-limited",
            RendezvousDenied::NoSuchSlot => "no-such-slot",
            RendezvousDenied::AlreadyJoined => "already-joined",
            RendezvousDenied::BadToken => "bad-token",
            RendezvousDenied::TooLarge => "too-large",
            RendezvousDenied::QueueFull => "queue-full",
        }
    }

    pub fn from_code(code: &str) -> Option<Self> {
        [
            RendezvousDenied::Full,
            RendezvousDenied::RateLimited,
            RendezvousDenied::NoSuchSlot,
            RendezvousDenied::AlreadyJoined,
            RendezvousDenied::BadToken,
            RendezvousDenied::TooLarge,
            RendezvousDenied::QueueFull,
        ]
        .into_iter()
        .find(|denied| denied.code() == code)
    }

    pub fn http_status(self) -> u16 {
        match self {
            RendezvousDenied::Full | RendezvousDenied::QueueFull => 503,
            RendezvousDenied::RateLimited => 429,
            RendezvousDenied::NoSuchSlot => 404,
            RendezvousDenied::AlreadyJoined => 409,
            RendezvousDenied::BadToken => 403,
            RendezvousDenied::TooLarge => 413,
        }
    }
}

/// Відповідь на запит `POST /v1/pair/<дія>`: `(статус HTTP, тіло)`. Спільна для сервера в
/// застосунку (`pair_relay.rs`) і Worker на Cloudflare, щоб протокол був один.
pub fn handle_request(
    server: &mut Rendezvous,
    action: &str,
    body: &[u8],
    now: i64,
) -> (u16, Vec<u8>) {
    use super::codec::{Reader, Writer};
    let outcome = (|| -> Option<Result<Vec<u8>, RendezvousDenied>> {
        let mut r = Reader::new(body);
        Some(match action {
            "open" => {
                r.finish().ok()?;
                server.open(now).map(|(slot, token)| {
                    let mut w = Writer::with_capacity(1 + ID_LEN);
                    w.u8(slot).fixed(&token);
                    w.finish()
                })
            }
            "join" => {
                let slot = r.u8().ok()?;
                r.finish().ok()?;
                server.join(slot, now).map(|token| token.to_vec())
            }
            "post" | "take" | "close" => {
                let slot = r.u8().ok()?;
                let token: SlotToken = r.fixed().ok()?;
                match action {
                    "post" => server
                        .post(slot, &token, r.rest(), now)
                        .map(|()| Vec::new()),
                    "take" => {
                        r.finish().ok()?;
                        server.take(slot, &token, now).map(|messages| {
                            let mut w = Writer::with_capacity(
                                messages.iter().map(|m| m.len() + 4).sum::<usize>() + 4,
                            );
                            w.u32(messages.len() as u32);
                            for message in &messages {
                                w.var(message);
                            }
                            w.finish()
                        })
                    }
                    _ => {
                        r.finish().ok()?;
                        server.close(slot, &token, now).map(|()| Vec::new())
                    }
                }
            }
            _ => return None,
        })
    })();
    match outcome {
        Some(Ok(body)) => (200, body),
        Some(Err(denied)) => (denied.http_status(), denied.code().as_bytes().to_vec()),
        None => (400, b"bad-request".to_vec()),
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Side {
    Host,
    Guest,
}

struct Slot {
    opened_at: i64,
    host: SlotToken,
    guest: Option<SlotToken>,
    to_host: VecDeque<Vec<u8>>,
    to_guest: VecDeque<Vec<u8>>,
}

impl Slot {
    fn side(&self, token: &SlotToken) -> Option<Side> {
        if constant_eq(&self.host, token) {
            Some(Side::Host)
        } else if self.guest.is_some_and(|guest| constant_eq(&guest, token)) {
            Some(Side::Guest)
        } else {
            None
        }
    }
}

fn constant_eq(a: &SlotToken, b: &SlotToken) -> bool {
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Стан сервера зустрічі в пам'яті.
#[derive(Default)]
pub struct Rendezvous {
    slots: HashMap<u8, Slot>,
    opens: VecDeque<i64>,
    joins: VecDeque<i64>,
    suspicious: u64,
    limits: RendezvousLimits,
}

impl Rendezvous {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_limits(limits: RendezvousLimits) -> Self {
        Self {
            limits,
            ..Self::default()
        }
    }

    pub fn limits(&self) -> RendezvousLimits {
        self.limits
    }

    fn queued_bytes(&self) -> usize {
        self.slots
            .values()
            .flat_map(|slot| slot.to_host.iter().chain(slot.to_guest.iter()))
            .map(Vec::len)
            .sum()
    }

    fn sweep(&mut self, now: i64) {
        self.slots
            .retain(|_, slot| now >= slot.opened_at && now - slot.opened_at < CODE_TTL_SECONDS);
        for window in [&mut self.opens, &mut self.joins] {
            while window
                .front()
                .is_some_and(|at| now - at >= RATE_WINDOW_SECONDS || *at > now)
            {
                window.pop_front();
            }
        }
    }

    fn admit(window: &mut VecDeque<i64>, limit: usize, now: i64) -> Result<(), RendezvousDenied> {
        if window.len() >= limit {
            return Err(RendezvousDenied::RateLimited);
        }
        window.push_back(now);
        Ok(())
    }

    /// Власник коду відкриває скриньку: сервер вибирає вільний номер навмання.
    pub fn open(&mut self, now: i64) -> Result<(u8, SlotToken), RendezvousDenied> {
        self.sweep(now);
        let free: Vec<u8> = (0..SLOTS)
            .filter(|slot| !self.slots.contains_key(slot))
            .collect();
        if free.is_empty() {
            return Err(RendezvousDenied::Full);
        }
        let pick = u16::from_le_bytes(random_array::<2>()) as usize % free.len();
        let slot = free[pick];
        self.open_at(slot, now).map(|token| (slot, token))
    }

    /// Відкрити скриньку з наперед відомим номером. Так запрошувач тримає один код для
    /// двох серверів: номер дає сервер EasyWAR, а сервер у застосунку (локальна мережа)
    /// відкриває скриньку з тим самим номером.
    pub fn open_at(&mut self, slot: u8, now: i64) -> Result<SlotToken, RendezvousDenied> {
        self.sweep(now);
        if slot >= SLOTS {
            return Err(RendezvousDenied::NoSuchSlot);
        }
        if self.slots.contains_key(&slot) {
            return Err(RendezvousDenied::Full);
        }
        Self::admit(&mut self.opens, self.limits.max_opens_per_window, now)?;
        let host = random_array::<ID_LEN>();
        self.slots.insert(
            slot,
            Slot {
                opened_at: now,
                host,
                guest: None,
                to_host: VecDeque::new(),
                to_guest: VecDeque::new(),
            },
        );
        Ok(host)
    }

    /// Новий учасник приєднується за номером скриньки. Лише один раз на скриньку.
    pub fn join(&mut self, slot: u8, now: i64) -> Result<SlotToken, RendezvousDenied> {
        self.sweep(now);
        Self::admit(&mut self.joins, self.limits.max_joins_per_window, now)?;
        let Some(entry) = self.slots.get_mut(&slot) else {
            self.suspicious += 1;
            return Err(RendezvousDenied::NoSuchSlot);
        };
        if entry.guest.is_some() {
            self.suspicious += 1;
            return Err(RendezvousDenied::AlreadyJoined);
        }
        let guest = random_array::<ID_LEN>();
        entry.guest = Some(guest);
        Ok(guest)
    }

    fn slot_for(
        &mut self,
        slot: u8,
        token: &SlotToken,
        now: i64,
    ) -> Result<(&mut Slot, Side), RendezvousDenied> {
        self.sweep(now);
        let entry = self
            .slots
            .get_mut(&slot)
            .ok_or(RendezvousDenied::NoSuchSlot)?;
        let side = entry.side(token).ok_or(RendezvousDenied::BadToken)?;
        Ok((entry, side))
    }

    /// Покласти повідомлення для іншої сторони.
    pub fn post(
        &mut self,
        slot: u8,
        token: &SlotToken,
        message: &[u8],
        now: i64,
    ) -> Result<(), RendezvousDenied> {
        if message.len() > self.limits.max_message {
            return Err(RendezvousDenied::TooLarge);
        }
        self.slot_for(slot, token, now)?;
        if message.len()
            > self
                .limits
                .max_queued_bytes
                .saturating_sub(self.queued_bytes())
        {
            return Err(RendezvousDenied::QueueFull);
        }
        let (entry, side) = self.slot_for(slot, token, now)?;
        let queue = match side {
            Side::Host => &mut entry.to_guest,
            Side::Guest => &mut entry.to_host,
        };
        if queue.len() >= MAX_QUEUED {
            return Err(RendezvousDenied::QueueFull);
        }
        queue.push_back(message.to_vec());
        Ok(())
    }

    /// Забрати всі повідомлення для себе (по порядку).
    pub fn take(
        &mut self,
        slot: u8,
        token: &SlotToken,
        now: i64,
    ) -> Result<Vec<Vec<u8>>, RendezvousDenied> {
        let (entry, side) = self.slot_for(slot, token, now)?;
        let queue = match side {
            Side::Host => &mut entry.to_host,
            Side::Guest => &mut entry.to_guest,
        };
        Ok(queue.drain(..).collect())
    }

    /// Закрити скриньку (будь-яка сторона): вступ завершено або скасовано.
    pub fn close(&mut self, slot: u8, token: &SlotToken, now: i64) -> Result<(), RendezvousDenied> {
        self.slot_for(slot, token, now)?;
        self.slots.remove(&slot);
        Ok(())
    }

    /// Скільки спроб приєднання було до неіснуючої чи вже зайнятої скриньки.
    pub fn suspicious_attempts(&self) -> u64 {
        self.suspicious
    }

    /// Відкритих скриньок зараз.
    pub fn open_slots(&self) -> usize {
        self.slots.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pairing::{PairCode, PairStart, Role};

    const T0: i64 = 1_761_800_000;

    #[test]
    fn open_at_keeps_one_number_for_two_servers_and_limits_bind() {
        let mut server = Rendezvous::new();
        let token = server.open_at(42, T0).unwrap();
        assert_eq!(server.open_at(42, T0), Err(RendezvousDenied::Full));
        assert_eq!(server.open_at(SLOTS, T0), Err(RendezvousDenied::NoSuchSlot));
        server.post(42, &token, b"x", T0).unwrap();

        let mut small = Rendezvous::with_limits(RendezvousLimits {
            max_message: 8,
            max_queued_bytes: 12,
            ..RendezvousLimits::default()
        });
        let (slot, host) = small.open(T0).unwrap();
        assert_eq!(
            small.post(slot, &host, &[0; 9], T0),
            Err(RendezvousDenied::TooLarge)
        );
        small.post(slot, &host, &[0; 8], T0).unwrap();
        assert_eq!(
            small.post(slot, &host, &[0; 5], T0),
            Err(RendezvousDenied::QueueFull)
        );
        small.post(slot, &host, &[0; 4], T0).unwrap();
        assert!(RendezvousLimits::worker().max_message < MAX_MESSAGE);
    }

    #[test]
    fn handle_request_speaks_the_same_protocol_and_codes() {
        let mut server = Rendezvous::new();
        let (status, opened) = handle_request(&mut server, "open", &[], T0);
        assert_eq!((status, opened.len()), (200, 1 + ID_LEN));
        let (status, body) = handle_request(&mut server, "join", &[opened[0]], T0);
        assert_eq!((status, body.len()), (200, ID_LEN));
        let (status, body) = handle_request(&mut server, "join", &[opened[0]], T0);
        assert_eq!(
            (status, body.as_slice()),
            (409, b"already-joined".as_slice())
        );
        let mut post = opened.clone();
        post.extend_from_slice(b"hello");
        assert_eq!(handle_request(&mut server, "post", &post, T0).0, 200);
        let (status, _) = handle_request(&mut server, "nope", &[], T0);
        assert_eq!(status, 400);
        for denied in [
            RendezvousDenied::Full,
            RendezvousDenied::RateLimited,
            RendezvousDenied::NoSuchSlot,
            RendezvousDenied::AlreadyJoined,
            RendezvousDenied::BadToken,
            RendezvousDenied::TooLarge,
            RendezvousDenied::QueueFull,
        ] {
            assert_eq!(RendezvousDenied::from_code(denied.code()), Some(denied));
        }
    }

    #[test]
    fn two_sides_meet_and_finish_pake_through_the_server() {
        let mut server = Rendezvous::new();
        let (slot, host_token) = server.open(T0).unwrap();
        let code = PairCode::generate(slot).unwrap();
        // Код продиктовано; новий учасник набирає його й приєднується за номером скриньки.
        let dictated = PairCode::parse(&code.display()).unwrap();
        let guest_token = server.join(dictated.slot(), T0 + 5).unwrap();

        let (host, to_guest) = PairStart::begin(Role::Host, &code);
        let (guest, to_host) = PairStart::begin(Role::Guest, &dictated);
        server.post(slot, &host_token, &to_guest, T0 + 6).unwrap();
        server.post(slot, &guest_token, &to_host, T0 + 6).unwrap();
        let host = host
            .finish(&server.take(slot, &host_token, T0 + 7).unwrap()[0])
            .unwrap();
        let guest = guest
            .finish(&server.take(slot, &guest_token, T0 + 7).unwrap()[0])
            .unwrap();
        server
            .post(slot, &host_token, &host.confirmation(), T0 + 8)
            .unwrap();
        server
            .post(slot, &guest_token, &guest.confirmation(), T0 + 8)
            .unwrap();
        let mut host = host
            .verify(&server.take(slot, &host_token, T0 + 9).unwrap()[0])
            .unwrap();
        let mut guest = guest
            .verify(&server.take(slot, &guest_token, T0 + 9).unwrap()[0])
            .unwrap();
        let frame = host.seal(b"invitation").unwrap();
        server.post(slot, &host_token, &frame, T0 + 10).unwrap();
        let frames = server.take(slot, &guest_token, T0 + 11).unwrap();
        assert_eq!(guest.open(&frames[0]).unwrap(), b"invitation");
        server.close(slot, &guest_token, T0 + 12).unwrap();
        assert_eq!(server.open_slots(), 0);
        assert_eq!(server.suspicious_attempts(), 0);
    }

    #[test]
    fn one_guest_per_slot_and_strangers_are_counted() {
        let mut server = Rendezvous::new();
        let (slot, _) = server.open(T0).unwrap();
        server.join(slot, T0 + 1).unwrap();
        assert_eq!(
            server.join(slot, T0 + 2).err(),
            Some(RendezvousDenied::AlreadyJoined)
        );
        let other = (slot + 1) % SLOTS;
        assert_eq!(
            server.join(other, T0 + 3).err(),
            Some(RendezvousDenied::NoSuchSlot)
        );
        assert_eq!(server.suspicious_attempts(), 2);
    }

    #[test]
    fn slot_expires_with_the_code() {
        let mut server = Rendezvous::new();
        let (slot, host) = server.open(T0).unwrap();
        assert_eq!(
            server.join(slot, T0 + CODE_TTL_SECONDS).err(),
            Some(RendezvousDenied::NoSuchSlot)
        );
        assert_eq!(
            server.take(slot, &host, T0 + CODE_TTL_SECONDS).err(),
            Some(RendezvousDenied::NoSuchSlot)
        );
        assert_eq!(server.open_slots(), 0);
    }

    #[test]
    fn foreign_token_cannot_read_or_write() {
        let mut server = Rendezvous::new();
        let (slot, host) = server.open(T0).unwrap();
        let guest = server.join(slot, T0).unwrap();
        server.post(slot, &host, b"secret frame", T0).unwrap();
        let stranger = [9u8; ID_LEN];
        assert_eq!(
            server.take(slot, &stranger, T0).err(),
            Some(RendezvousDenied::BadToken)
        );
        assert_eq!(
            server.post(slot, &stranger, b"x", T0).err(),
            Some(RendezvousDenied::BadToken)
        );
        assert_eq!(
            server.close(slot, &stranger, T0).err(),
            Some(RendezvousDenied::BadToken)
        );
        // Свої повідомлення сторона не отримує назад.
        assert!(server.take(slot, &host, T0).unwrap().is_empty());
        assert_eq!(
            server.take(slot, &guest, T0).unwrap(),
            vec![b"secret frame".to_vec()]
        );
    }

    #[test]
    fn global_rate_limits_hold_for_a_minute() {
        let mut server = Rendezvous::new();
        for i in 0..MAX_OPENS_PER_WINDOW {
            server.open(T0 + i as i64 % 10).unwrap();
        }
        assert_eq!(
            server.open(T0 + 10).err(),
            Some(RendezvousDenied::RateLimited)
        );
        assert!(server.open(T0 + RATE_WINDOW_SECONDS + 10).is_ok());

        let mut server = Rendezvous::new();
        for _ in 0..MAX_JOINS_PER_WINDOW {
            let _ = server.join(42, T0);
        }
        assert_eq!(
            server.join(42, T0 + 1).err(),
            Some(RendezvousDenied::RateLimited)
        );
        assert_eq!(
            server.join(42, T0 + RATE_WINDOW_SECONDS).err(),
            Some(RendezvousDenied::NoSuchSlot)
        );
    }

    #[test]
    fn all_slots_busy_and_slots_are_distinct() {
        let mut server = Rendezvous::new();
        let mut seen = std::collections::HashSet::new();
        // Обходимо ліміт за хвилину, відкриваючи скриньки в різні хвилини одного строку коду.
        for i in 0..SLOTS as i64 {
            let now = T0 + (i / MAX_OPENS_PER_WINDOW as i64) * RATE_WINDOW_SECONDS;
            let (slot, _) = server.open(now).unwrap();
            assert!(seen.insert(slot), "скринька видана двічі");
        }
        assert_eq!(
            server.open(T0 + 4 * RATE_WINDOW_SECONDS).err(),
            Some(RendezvousDenied::Full)
        );
    }

    #[test]
    fn message_size_and_queue_are_capped() {
        let mut server = Rendezvous::new();
        let (slot, host) = server.open(T0).unwrap();
        server.join(slot, T0).unwrap();
        assert_eq!(
            server
                .post(slot, &host, &vec![0; MAX_MESSAGE + 1], T0)
                .err(),
            Some(RendezvousDenied::TooLarge)
        );
        for _ in 0..MAX_QUEUED {
            server.post(slot, &host, b"m", T0).unwrap();
        }
        assert_eq!(
            server.post(slot, &host, b"m", T0).err(),
            Some(RendezvousDenied::QueueFull)
        );
    }
}
