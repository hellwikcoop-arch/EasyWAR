//! Вступ до колективу за 6-значним кодом у локальній мережі (рішення власника 07.12.2026:
//! «Зроби тільки код 6-ти значний і там і там»).
//!
//! Замість трьох текстів (`EWINV1` → `EWJOIN1` → `EWKEYS1`), які люди пересилали руками,
//! запрошувач показує код, а новий учасник його вводить. Усе інше застосунки роблять самі:
//!
//! - Запрошувач на час запрошення (до 10 хв, [`CODE_TTL_SECONDS`]) піднімає в себе сервер
//!   зустрічі (`pair_relay::serve_pair_only`, лише `/v1/pair/*`, випадковий порт), відкриває в
//!   ньому скриньку й раз на [`PAIR_BEACON_EVERY`] шле в локальну мережу маяк запрошення
//!   (`EWPAIR1 ‖ порт`; коду, назв і ключів у маяку немає).
//! - Новий учасник слухає маяки, знаходить запрошувача й проходить із ним той самий сеанс, що
//!   задумано для сервера ([`pair_session`]): PAKE за кодом, підтвердження ключа, далі
//!   захищеним каналом ті самі запрошення, заявка й пакет ключів, а наостанок — пакет
//!   оновлення з таблицями колективу.
//! - Контрольний номер голосом не звіряється: така воля власника («тільки код»). Натомість
//!   код одноразовий: одна невдала спроба — і запрошення закривається. Вгадати код можна з
//!   імовірністю 1 до 10 000 на спробу (номер скриньки видно в мережі, секретні чотири
//!   цифри), і лише перебуваючи в тій самій локальній мережі в ці 10 хвилин. Запрошувач
//!   одразу бачить ім'я й відбиток того, хто вступив.
//!
//! Через сервер EasyWAR (між містами) цей шлях ще не ходить: серверу потрібні `/v1/pair/*`.

use std::collections::{HashMap, HashSet};
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use zeroize::Zeroizing;

use crate::collective::identity::MemberId;
use crate::collective::pairing::{PairCode, CODE_TTL_SECONDS};
use crate::collective::rendezvous::SlotToken;
use crate::collective_lan::{encode_pair_beacon, listen_pair_only, LanShared, BEACON_PORT};
use crate::collective_store::CollectiveStore;
use crate::collective_sync::{invitation_inviter, join_request_parties, JoinedCollective};
use crate::pair_relay::{serve_pair_only, LanRange, PairServer};
use crate::pair_session::{self, GuestSide, HostSide, Pace, PairSessionError};

/// Як часто запрошувач оголошує себе в локальній мережі.
pub const PAIR_BEACON_EVERY: Duration = Duration::from_secs(2);
/// Скільки новий учасник шукає запрошувача поруч.
pub const PAIR_DISCOVER: Duration = Duration::from_secs(10);
/// Скільки триває сам обмін після того, як запрошувача знайдено.
const PAIR_GUEST_SESSION: Duration = Duration::from_secs(45);
const PAIR_POLL: Duration = Duration::from_millis(300);
/// Запрошення всередині сеансу чинне годину: код живе 10 хвилин, запас — на годинники.
const PAIR_INVITATION_HOURS: i64 = 1;

/// Де слухати маяки запрошень і куди їх слати (у застосунку — порт маяків локальної мережі;
/// у перевірках — loopback).
#[derive(Clone, Debug)]
pub struct PairLan {
    pub listen_at: SocketAddr,
    pub targets: Vec<SocketAddr>,
}

impl Default for PairLan {
    fn default() -> Self {
        Self {
            listen_at: SocketAddr::from((Ipv4Addr::UNSPECIFIED, BEACON_PORT)),
            targets: crate::collective_lan::broadcast_targets(),
        }
    }
}

fn now_unix() -> i64 {
    chrono::Utc::now().timestamp()
}

fn now_text() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Nanos, true)
}

/// Відкрите запрошення: сервер зустрічі в цьому застосунку, скринька й код.
pub struct HostOpen {
    api: PairServer,
    slot: u8,
    token: SlotToken,
    code: PairCode,
    port: u16,
    beacon: tokio::net::UdpSocket,
    /// Зупиняє сервер зустрічі, щойно запрошення завершено (і коли `HostOpen` зникає).
    _stop: tokio::sync::oneshot::Sender<()>,
    pub issued_at: i64,
}

impl HostOpen {
    /// Код для показу: «482 731».
    pub fn code(&self) -> String {
        self.code.display()
    }

    pub fn expires_at(&self) -> i64 {
        self.issued_at + CODE_TTL_SECONDS
    }
}

/// Відкрити запрошення за кодом: порт сервера зустрічі відкривається лише тут і лише на час
/// запрошення.
pub async fn host_open() -> Result<HostOpen, String> {
    let failed = |_| "не вдалося відкрити запрошення в локальній мережі".to_owned();
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0))
        .await
        .map_err(failed)?;
    let port = listener.local_addr().map_err(failed)?.port();
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    tokio::spawn(serve_pair_only(listener, async move {
        let _ = stopped.await;
    }));
    let api = PairServer::new_lan(SocketAddr::from((Ipv4Addr::LOCALHOST, port)), &[])
        .map_err(|error| error.message().to_owned())?;
    let (slot, token) = api
        .open()
        .await
        .map_err(|error| error.message().to_owned())?;
    let code = PairCode::generate(slot).map_err(|_| "не вдалося створити код".to_owned())?;
    let beacon = tokio::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))
        .await
        .map_err(failed)?;
    beacon.set_broadcast(true).map_err(failed)?;
    Ok(HostOpen {
        api,
        slot,
        token,
        code,
        port,
        beacon,
        _stop: stop,
        issued_at: now_unix(),
    })
}

/// Хто вступив за кодом.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Admitted {
    pub name: Option<String>,
    pub fingerprint: String,
}

struct StoreHost<'a> {
    store: &'a CollectiveStore,
    profile: &'a str,
    password: Zeroizing<String>,
    collective: &'a str,
    invitation: String,
    admitted: Mutex<Option<Admitted>>,
}

impl HostSide for StoreHost<'_> {
    fn invitation(&self) -> String {
        self.invitation.clone()
    }

    async fn review(&self, request: &str) -> Result<(MemberId, MemberId), String> {
        join_request_parties(request).map_err(|error| error.to_string())
    }

    /// «Тільки код» (рішення власника 07.12.2026): контрольний номер не звіряється.
    async fn confirm(&self, _safety: &str) -> bool {
        true
    }

    async fn admit(&self, request: &str) -> Result<String, String> {
        let admission = self
            .store
            .admit(
                self.profile,
                self.password.clone(),
                self.collective,
                request,
                &now_text(),
                now_unix(),
            )
            .await
            .map_err(|error| error.to_string())?;
        if let Ok(mut admitted) = self.admitted.lock() {
            *admitted = Some(Admitted {
                name: admission.member_name,
                fingerprint: admission.member_fingerprint,
            });
        }
        Ok(admission.text)
    }

    /// Пакет оновлення: новий учасник одразу бачить таблиці колективу.
    async fn extras(&self) -> Option<String> {
        self.store
            .sync_export(
                self.profile,
                self.password.clone(),
                self.collective,
                now_unix(),
            )
            .await
            .ok()
            .map(|package| package.text)
    }
}

fn host_error(error: PairSessionError) -> String {
    match error {
        PairSessionError::Timeout => {
            "Кодом ніхто не скористався: його строк (10 хвилин) минув.".to_owned()
        }
        PairSessionError::Crypto => {
            "Хтось увів не той код. Запрошення закрито: створіть новий код.".to_owned()
        }
        other => other.message(),
    }
}

/// Чекати нового учасника за відкритим запрошенням і впустити його. Повертається, коли він
/// вступив, код не підійшов або строк коду минув.
pub async fn host_run(
    store: &CollectiveStore,
    profile: &str,
    password: Zeroizing<String>,
    collective: &str,
    open: HostOpen,
    targets: &[SocketAddr],
) -> Result<Admitted, String> {
    let invitation = store
        .create_invitation(
            profile,
            password.clone(),
            collective,
            PAIR_INVITATION_HOURS,
            now_unix(),
        )
        .await
        .map_err(|error| error.to_string())?;
    let side = StoreHost {
        store,
        profile,
        password,
        collective,
        invitation: invitation.text,
        admitted: Mutex::new(None),
    };
    let left = (open.expires_at() - now_unix()).clamp(1, CODE_TTL_SECONDS);
    let pace = Pace {
        interval: PAIR_POLL,
        deadline: tokio::time::Instant::now() + Duration::from_secs(left as u64),
    };
    let announce = async {
        let beacon = encode_pair_beacon(open.port);
        loop {
            for target in targets {
                let _ = open.beacon.send_to(&beacon, target).await;
            }
            tokio::time::sleep(PAIR_BEACON_EVERY).await;
        }
    };
    let session = pair_session::host(&open.api, open.slot, open.token, &open.code, &side, pace);
    let outcome = tokio::select! {
        outcome = session => outcome,
        () = announce => unreachable!("маяк не завершується"),
    };
    let admitted = side
        .admitted
        .lock()
        .ok()
        .and_then(|admitted| admitted.clone());
    match (outcome, admitted) {
        // Впущений лишається впущеним, навіть якщо останній кадр до нього не дійшов.
        (_, Some(admitted)) => Ok(admitted),
        (Err(error), None) => Err(host_error(error)),
        (Ok(()), None) => Err("вступ не завершено".to_owned()),
    }
}

struct StoreGuest<'a> {
    store: &'a CollectiveStore,
    profile: &'a str,
    password: Zeroizing<String>,
    name: &'a str,
    joined: Mutex<Option<JoinedCollective>>,
}

impl GuestSide for StoreGuest<'_> {
    async fn request(&self, invitation: &str) -> Result<(String, MemberId, MemberId), String> {
        let inviter = invitation_inviter(invitation).map_err(|error| error.to_string())?;
        let own = self
            .store
            .member_id(self.profile)
            .await
            .map_err(|error| error.to_string())?;
        let request = self
            .store
            .join_request(
                self.profile,
                self.password.clone(),
                invitation,
                self.name,
                now_unix(),
            )
            .await
            .map_err(|error| error.to_string())?;
        Ok((request.text, inviter, own))
    }

    async fn confirm(&self, _safety: &str) -> bool {
        true
    }

    async fn accept(&self, keys: &str) -> Result<(), String> {
        let joined = self
            .store
            .join_accept(self.profile, self.password.clone(), keys, &now_text())
            .await
            .map_err(|error| error.to_string())?;
        if let Ok(mut slot) = self.joined.lock() {
            *slot = Some(joined);
        }
        Ok(())
    }

    async fn extras(&self, text: &str) {
        let _ = self
            .store
            .sync_import(self.profile, self.password.clone(), text, now_unix())
            .await;
    }
}

const NOT_FOUND: &str = "Поруч не знайдено того, хто запрошує за цим кодом. Перевірте, що ви в одній локальній мережі, а код ще чинний (10 хвилин).";
const WRONG_CODE: &str = "Код не підійшов. Попросіть у запрошувача новий код.";

/// Вступити за кодом: знайти запрошувача в локальній мережі й пройти з ним сеанс.
pub async fn guest_join(
    store: &CollectiveStore,
    profile: &str,
    password: Zeroizing<String>,
    code: &str,
    name: &str,
    lan: &PairLan,
    discover: Duration,
) -> Result<JoinedCollective, String> {
    let code = PairCode::parse(code)
        .map_err(|_| "Код запрошення — це 6 цифр, наприклад 482 731.".to_owned())?;
    // Ключ учасника має вже бути: його створення показує ключ відновлення, який треба зберегти.
    store
        .member_id(profile)
        .await
        .map_err(|error| error.to_string())?;
    let shared: Arc<LanShared> = store.lan.clone();
    // Порт маяків може вже слухати вузол обміну цього застосунку — тоді він і запам'ятовує
    // запрошувачів; інакше слухаємо самі, лише на час пошуку.
    let listener = match tokio::net::UdpSocket::bind(lan.listen_at).await {
        Ok(socket) => Some(tokio::spawn(listen_pair_only(socket, shared.clone()))),
        Err(_) => None,
    };
    let side = StoreGuest {
        store,
        profile,
        password,
        name,
        joined: Mutex::new(None),
    };
    let until = tokio::time::Instant::now() + discover;
    let mut tried: HashSet<SocketAddr> = HashSet::new();
    let mut wrong_code = false;
    let outcome = loop {
        let ranges: Vec<LanRange> = shared.ranges();
        let fresh: Vec<SocketAddr> = shared
            .pair_hosts(now_unix())
            .into_iter()
            .filter(|addr| tried.insert(*addr))
            .collect();
        let mut done = None;
        for addr in fresh {
            let Ok(api) = PairServer::new_lan(addr, &ranges) else {
                continue;
            };
            let pace = Pace {
                interval: PAIR_POLL,
                deadline: tokio::time::Instant::now() + PAIR_GUEST_SESSION,
            };
            match pair_session::guest(&api, &code, &side, pace).await {
                Ok(()) => {
                    done = Some(Ok(()));
                    break;
                }
                // У цього запрошувача іншої скриньки немає або він не відповів: шукаємо далі.
                Err(PairSessionError::Timeout | PairSessionError::Server(_)) => {}
                Err(PairSessionError::Crypto) => wrong_code = true,
                Err(other) => {
                    done = Some(Err(other.message()));
                    break;
                }
            }
        }
        if let Some(done) = done {
            break done;
        }
        if tokio::time::Instant::now() >= until {
            break Err(if wrong_code { WRONG_CODE } else { NOT_FOUND }.to_owned());
        }
        tokio::time::sleep(PAIR_POLL).await;
    };
    if let Some(listener) = listener {
        listener.abort();
    }
    let joined = side.joined.lock().ok().and_then(|mut joined| joined.take());
    match (outcome, joined) {
        (_, Some(joined)) => Ok(joined),
        (Err(error), None) => Err(error),
        (Ok(()), None) => Err("вступ не завершено".to_owned()),
    }
}

/// Стан запрошення за кодом для інтерфейсу.
#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairStatus {
    /// `none` | `waiting` | `joined` | `failed`.
    pub state: &'static str,
    pub collective: String,
    pub code: Option<String>,
    pub expires_at: Option<i64>,
    pub member_name: Option<String>,
    pub member_fingerprint: Option<String>,
    pub message: Option<String>,
}

struct Hosted {
    id: u64,
    status: PairStatus,
    task: Option<tokio::task::AbortHandle>,
}

/// Запрошення за кодом, що тривають у цьому застосунку: не більше одного на профіль.
#[derive(Clone, Default)]
pub struct PairSessions {
    inner: Arc<Mutex<HashMap<String, Hosted>>>,
    next: Arc<std::sync::atomic::AtomicU64>,
}

impl PairSessions {
    /// Нове запрошення профілю; попереднє скасовується.
    pub fn begin(&self, profile: &str, collective: &str, code: String, expires_at: i64) -> u64 {
        let id = self.next.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
        if let Ok(mut inner) = self.inner.lock() {
            if let Some(task) = inner.remove(profile).and_then(|old| old.task) {
                task.abort();
            }
            inner.insert(
                profile.to_owned(),
                Hosted {
                    id,
                    status: PairStatus {
                        state: "waiting",
                        collective: collective.to_owned(),
                        code: Some(code),
                        expires_at: Some(expires_at),
                        ..PairStatus::default()
                    },
                    task: None,
                },
            );
        }
        id
    }

    pub fn attach(&self, profile: &str, id: u64, task: tokio::task::AbortHandle) {
        if let Ok(mut inner) = self.inner.lock() {
            match inner.get_mut(profile) {
                Some(hosted) if hosted.id == id => hosted.task = Some(task),
                _ => task.abort(),
            }
        }
    }

    /// Записати підсумок запрошення `id` (якщо його тим часом не замінили чи не скасували).
    pub fn finish(&self, profile: &str, id: u64, outcome: Result<Admitted, String>) {
        if let Ok(mut inner) = self.inner.lock() {
            if let Some(hosted) = inner.get_mut(profile).filter(|hosted| hosted.id == id) {
                hosted.task = None;
                hosted.status.code = None;
                hosted.status.expires_at = None;
                match outcome {
                    Ok(admitted) => {
                        hosted.status.state = "joined";
                        hosted.status.member_name = admitted.name;
                        hosted.status.member_fingerprint = Some(admitted.fingerprint);
                    }
                    Err(message) => {
                        hosted.status.state = "failed";
                        hosted.status.message = Some(message);
                    }
                }
            }
        }
    }

    pub fn status(&self, profile: &str) -> PairStatus {
        self.inner
            .lock()
            .ok()
            .and_then(|inner| inner.get(profile).map(|hosted| hosted.status.clone()))
            .unwrap_or(PairStatus {
                state: "none",
                ..PairStatus::default()
            })
    }

    /// Скасувати запрошення профілю (кнопка «Скасувати» або новий код).
    pub fn cancel(&self, profile: &str) {
        if let Ok(mut inner) = self.inner.lock() {
            if let Some(task) = inner.remove(profile).and_then(|old| old.task) {
                task.abort();
            }
        }
    }

    /// Вихід із профілю: усі запрошення закриваються.
    pub fn cancel_all(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            for (_, hosted) in inner.drain() {
                if let Some(task) = hosted.task {
                    task.abort();
                }
            }
        }
    }
}
