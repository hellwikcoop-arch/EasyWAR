//! Вступ до колективу за 6-значним кодом із підтвердженням запрошувача (рішення власника
//! 07.12.2026: «Зроби тільки код 6-ти значний і там і там»; того ж дня: «код і підтвердження
//! того, хто запрошує… щоб він підтвердив, чи це саме та особа»).
//!
//! Замість трьох текстів (`EWINV1` → `EWJOIN1` → `EWKEYS1`), які люди пересилали руками,
//! запрошувач показує код, а новий учасник його вводить. Застосунки проходять наявний сеанс
//! [`pair_session`]: PAKE за кодом, підтвердження ключа, далі захищеним каналом запрошення,
//! заявка й пакет ключів, а наостанок — пакет оновлення з таблицями колективу.
//!
//! - **Підтвердження.** Коли заявка прийшла, запрошувач бачить ім'я й відбиток того, хто
//!   ввів код, і натискає «Впустити» або «Відхилити». Без його згоди ключів колективу ніхто не
//!   отримує. Контрольний номер голосом не звіряється.
//! - **Локальна мережа.** На час запрошення (до 10 хв) застосунок запрошувача піднімає в собі
//!   сервер зустрічі (`pair_relay::serve_pair_only`, лише `/v1/pair/*`) і шле маяк
//!   `EWPAIR1 ‖ порт ‖ скринька` (без коду, назв і ключів). Новий учасник слухає маяки й
//!   звертається лише до запрошувача зі своєю скринькою.
//! - **Сервер EasyWAR** (лише картка «Колективи (WAN)»). Скриньку відкриває вбудований
//!   ретранслятор EasyWAR (`/v1/pair/*`), і сервер у застосунку відкриває скриньку з тим самим
//!   номером: код один. Новий учасник спершу шукає запрошувача поруч, потім іде на сервер.
//!   Сервер бачить лише номер скриньки, час і розміри зашифрованих повідомлень.
//! - Код одноразовий: одна спроба з не тим кодом закриває запрошення.

use std::collections::HashSet;
use std::future::Future;
use std::net::{Ipv4Addr, SocketAddr};
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use zeroize::Zeroizing;

use crate::collective::identity::MemberId;
use crate::collective::pairing::{PairCode, CODE_TTL_SECONDS};
use crate::collective::rendezvous::{Rendezvous, RendezvousLimits, SlotToken};
use crate::collective::send_gate::GatePolicy;
use crate::collective_lan::{encode_pair_beacon, listen_pair_only, LanShared, BEACON_PORT};
use crate::collective_store::CollectiveStore;
use crate::collective_sync::{invitation_inviter, join_request_parties, JoinedCollective};
use crate::pair_relay::{serve_pair_only, LanRange, PairServer};
use crate::pair_session::{self, GuestSide, HostSide, Pace, PairSessionError};

/// Як часто запрошувач оголошує себе в локальній мережі.
pub const PAIR_BEACON_EVERY: Duration = Duration::from_secs(2);
/// Скільки новий учасник шукає запрошувача поруч (лише локальна мережа).
pub const PAIR_DISCOVER: Duration = Duration::from_secs(10);
/// Скільки шукати поруч, перш ніж іти на сервер EasyWAR (картка WAN).
pub const PAIR_DISCOVER_BEFORE_WAN: Duration = Duration::from_secs(4);
/// Скільки запрошувач думає, чи впускати (і скільки новий учасник на це чекає).
pub const PAIR_DECIDE: Duration = Duration::from_secs(180);
/// Скільки триває сам обмін після того, як запрошувача знайдено: з часом на рішення.
const PAIR_GUEST_SESSION: Duration = Duration::from_secs(240);
const LAN_POLL: Duration = Duration::from_millis(300);
/// На сервер EasyWAR — рідше: безкоштовний план Cloudflare рахує запити.
const WAN_POLL: Duration = Duration::from_millis(1500);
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

/// Сервер зустрічі EasyWAR: адреса (у застосунку — лише вбудований ретранслятор) і межі.
#[derive(Clone, Debug)]
pub struct PairWan {
    pub base: String,
}

impl PairWan {
    /// Вбудований ретранслятор EasyWAR (`BUILTIN_RELAY_URL`); JS адреси не передає.
    pub fn builtin() -> Self {
        Self {
            base: crate::collective_sync::BUILTIN_RELAY_URL.to_owned(),
        }
    }

    fn client(&self) -> Option<PairServer> {
        PairServer::new_relay(&self.base, &GatePolicy::CURRENT).ok()
    }
}

fn now_unix() -> i64 {
    chrono::Utc::now().timestamp()
}

fn now_text() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Nanos, true)
}

fn lan_pace(deadline: tokio::time::Instant) -> Pace {
    Pace {
        interval: LAN_POLL,
        deadline,
        max_extras: usize::MAX,
    }
}

fn wan_pace(deadline: tokio::time::Instant) -> Pace {
    Pace {
        interval: WAN_POLL,
        deadline,
        // Із запасом на шифрування й тег кадру під межу Worker.
        max_extras: RendezvousLimits::worker().max_message - 1024,
    }
}

/// Скринька запрошувача на сервері EasyWAR.
struct WanSlot {
    api: PairServer,
    token: SlotToken,
}

/// Відкрите запрошення: сервер зустрічі в цьому застосунку (і, можливо, скринька на сервері
/// EasyWAR з тим самим номером) та код.
pub struct HostOpen {
    lan: PairServer,
    lan_token: SlotToken,
    wan: Option<WanSlot>,
    slot: u8,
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

    /// Чи відкрито скриньку й на сервері EasyWAR (тоді код діє й між містами).
    pub fn via_server(&self) -> bool {
        self.wan.is_some()
    }
}

/// Відкрити запрошення за кодом. Порт сервера зустрічі відкривається лише тут і лише на час
/// запрошення. `wan` — також скринька на сервері EasyWAR (картка WAN); недосяжний сервер не
/// заважає: тоді код діє лише в локальній мережі.
pub async fn host_open(wan: Option<&PairWan>) -> Result<HostOpen, String> {
    let failed = |_| "не вдалося відкрити запрошення в локальній мережі".to_owned();
    let mut remote = None;
    if let Some(api) = wan.and_then(PairWan::client) {
        if let Ok(Ok((slot, token))) =
            tokio::time::timeout(Duration::from_secs(8), api.open()).await
        {
            remote = Some((slot, WanSlot { api, token }));
        }
    }
    let now = now_unix();
    let mut rendezvous = Rendezvous::new();
    let (slot, lan_token) = match &remote {
        Some((slot, _)) => (
            *slot,
            rendezvous.open_at(*slot, now).map_err(|d| d.message())?,
        ),
        None => rendezvous.open(now).map_err(|d| d.message())?,
    };
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0))
        .await
        .map_err(failed)?;
    let port = listener.local_addr().map_err(failed)?.port();
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    tokio::spawn(serve_pair_only(listener, rendezvous, async move {
        let _ = stopped.await;
    }));
    let lan = PairServer::new_lan(SocketAddr::from((Ipv4Addr::LOCALHOST, port)), &[])
        .map_err(|error| error.message().to_owned())?;
    let code = PairCode::generate(slot).map_err(|_| "не вдалося створити код".to_owned())?;
    let beacon = tokio::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))
        .await
        .map_err(failed)?;
    beacon.set_broadcast(true).map_err(failed)?;
    Ok(HostOpen {
        lan,
        lan_token,
        wan: remote.map(|(_, wan)| wan),
        slot,
        code,
        port,
        beacon,
        _stop: stop,
        issued_at: now,
    })
}

/// Хто ввів код: ім'я (вказав сам) і відбиток.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Admitted {
    pub name: Option<String>,
    pub fingerprint: String,
}

/// Питання до запрошувача «Впустити?»: повертає його рішення (за строк [`PAIR_DECIDE`]).
pub type Asker = Arc<dyn Fn(Admitted) -> Pin<Box<dyn Future<Output = bool> + Send>> + Send + Sync>;

struct StoreHost<'a> {
    store: &'a CollectiveStore,
    profile: &'a str,
    password: Zeroizing<String>,
    collective: &'a str,
    invitation: String,
    ask: Asker,
    pending: Mutex<Option<Admitted>>,
    admitted: Mutex<Option<Admitted>>,
    declined: Mutex<bool>,
}

impl HostSide for StoreHost<'_> {
    fn invitation(&self) -> String {
        self.invitation.clone()
    }

    async fn review(&self, request: &str) -> Result<(MemberId, MemberId), String> {
        let parties = join_request_parties(request).map_err(|error| error.to_string())?;
        if let Ok(mut pending) = self.pending.lock() {
            *pending = Some(Admitted {
                name: parties.name.clone(),
                fingerprint: parties.fingerprint.clone(),
            });
        }
        Ok((parties.inviter, parties.guest))
    }

    /// Запрошувач сам вирішує, чи це та особа (рішення власника 07.12.2026). Контрольний
    /// номер голосом не звіряється.
    async fn confirm(&self, _safety: &str) -> bool {
        let Some(pending) = self.pending.lock().ok().and_then(|pending| pending.clone()) else {
            return false;
        };
        let allowed = (self.ask)(pending).await;
        if !allowed {
            if let Ok(mut declined) = self.declined.lock() {
                *declined = true;
            }
        }
        allowed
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

/// Сеанс через сервер EasyWAR: недосяжний сервер не закриває запрошення (лишається
/// локальна мережа), тож така помилка «чекає вічно».
async fn wan_session(
    wan: &WanSlot,
    slot: u8,
    code: &PairCode,
    side: &StoreHost<'_>,
    deadline: tokio::time::Instant,
) -> Result<(), PairSessionError> {
    match pair_session::host(&wan.api, slot, wan.token, code, side, wan_pace(deadline)).await {
        Err(PairSessionError::Server(_)) => std::future::pending().await,
        other => other,
    }
}

/// Чекати нового учасника за відкритим запрошенням, спитати запрошувача й впустити.
/// Повертається, коли учасник вступив, запрошувач відхилив, код не підійшов або строк минув.
#[allow(clippy::too_many_arguments)]
pub async fn host_run(
    store: &CollectiveStore,
    profile: &str,
    password: Zeroizing<String>,
    collective: &str,
    open: HostOpen,
    targets: &[SocketAddr],
    ask: Asker,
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
        ask,
        pending: Mutex::new(None),
        admitted: Mutex::new(None),
        declined: Mutex::new(false),
    };
    let left = (open.expires_at() - now_unix()).clamp(1, CODE_TTL_SECONDS);
    let deadline = tokio::time::Instant::now() + Duration::from_secs(left as u64);
    let announce = async {
        let beacon = encode_pair_beacon(open.port, open.slot);
        loop {
            for target in targets {
                let _ = open.beacon.send_to(&beacon, target).await;
            }
            tokio::time::sleep(PAIR_BEACON_EVERY).await;
        }
    };
    let lan = pair_session::host(
        &open.lan,
        open.slot,
        open.lan_token,
        &open.code,
        &side,
        lan_pace(deadline),
    );
    let wan = async {
        match &open.wan {
            Some(wan) => wan_session(wan, open.slot, &open.code, &side, deadline).await,
            None => std::future::pending().await,
        }
    };
    // Хто з двох перший дійде до кінця (успіх чи помилка), той і вирішує; код один.
    let (outcome, won_on_lan) = tokio::select! {
        outcome = lan => (outcome, true),
        outcome = wan => (outcome, false),
        () = announce => unreachable!("маяк не завершується"),
    };
    // Скринька на сервері більше не потрібна: закрити, якщо вступили поруч або не вийшло.
    // Після вступу через сервер її закриває гість, коли забере останні кадри.
    if let Some(wan) = &open.wan {
        if won_on_lan || outcome.is_err() {
            let _ = wan.api.close(open.slot, &wan.token).await;
        }
    }
    let admitted = side
        .admitted
        .lock()
        .ok()
        .and_then(|admitted| admitted.clone());
    let declined = side
        .declined
        .lock()
        .map(|declined| *declined)
        .unwrap_or(false);
    match (outcome, admitted) {
        // Впущений лишається впущеним, навіть якщо останній кадр до нього не дійшов.
        (_, Some(admitted)) => Ok(admitted),
        (Err(PairSessionError::Rejected), None) if declined => {
            Err("Ви не впустили цю особу. Запрошення закрито.".to_owned())
        }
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
    extras: Mutex<bool>,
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

    /// Новий учасник погоджується вже тим, що ввів код; вирішує запрошувач.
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
        let imported = self
            .store
            .sync_import(self.profile, self.password.clone(), text, now_unix())
            .await
            .is_ok();
        if let Ok(mut extras) = self.extras.lock() {
            *extras = imported;
        }
    }
}

const NOT_FOUND_LAN: &str = "Поруч не знайдено того, хто запрошує за цим кодом. Перевірте, що ви в одній локальній мережі, а код ще чинний (10 хвилин).";
const NOT_FOUND_WAN: &str = "Того, хто запрошує за цим кодом, не знайдено ні поруч, ні через сервер EasyWAR. Перевірте код: він діє 10 хвилин.";
const WRONG_CODE: &str = "Код не підійшов. Попросіть у запрошувача новий код.";
const DECLINED: &str =
    "Запрошувач не підтвердив вас або не відповів. Попросіть його створити новий код.";

/// Підсумок вступу за кодом.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairJoined {
    #[serde(flatten)]
    pub joined: JoinedCollective,
    /// Чи прийшли таблиці колективу разом із вступом.
    pub tables_received: bool,
    /// `lan` — поруч, `server` — через сервер EasyWAR.
    pub via: &'static str,
}

enum Attempt {
    Done,
    Next,
    Fail(String),
}

/// Вступити за кодом: спершу шукати запрошувача в локальній мережі, потім (якщо `wan`) — на
/// сервері EasyWAR.
#[allow(clippy::too_many_arguments)]
pub async fn guest_join(
    store: &CollectiveStore,
    profile: &str,
    password: Zeroizing<String>,
    code: &str,
    name: &str,
    lan: &PairLan,
    wan: Option<&PairWan>,
    discover: Duration,
) -> Result<PairJoined, String> {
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
        extras: Mutex::new(false),
    };
    let attempt = |result: Result<(), PairSessionError>, wrong: &mut bool| match result {
        Ok(()) => Attempt::Done,
        // У цього запрошувача такої скриньки немає або він не відповів: шукаємо далі.
        Err(PairSessionError::Timeout | PairSessionError::Server(_)) => Attempt::Next,
        Err(PairSessionError::Crypto) => {
            *wrong = true;
            Attempt::Next
        }
        Err(PairSessionError::Rejected) => Attempt::Fail(DECLINED.to_owned()),
        Err(other) => Attempt::Fail(other.message()),
    };
    let until = tokio::time::Instant::now() + discover;
    let mut tried: HashSet<SocketAddr> = HashSet::new();
    let mut wrong_code = false;
    let mut via = "lan";
    let mut outcome: Option<Result<(), String>> = None;
    while outcome.is_none() {
        let ranges: Vec<LanRange> = shared.ranges();
        let fresh: Vec<SocketAddr> = shared
            .pair_hosts(code.slot(), now_unix())
            .into_iter()
            .filter(|addr| tried.insert(*addr))
            .collect();
        for addr in fresh {
            let Ok(api) = PairServer::new_lan(addr, &ranges) else {
                continue;
            };
            let deadline = tokio::time::Instant::now() + PAIR_GUEST_SESSION;
            let result = pair_session::guest(&api, &code, &side, lan_pace(deadline)).await;
            match attempt(result, &mut wrong_code) {
                Attempt::Done => outcome = Some(Ok(())),
                Attempt::Fail(error) => outcome = Some(Err(error)),
                Attempt::Next => continue,
            }
            break;
        }
        if outcome.is_none() && tokio::time::Instant::now() >= until {
            break;
        }
        if outcome.is_none() {
            tokio::time::sleep(LAN_POLL).await;
        }
    }
    if let Some(listener) = listener {
        listener.abort();
    }
    // Поруч не знайшли (і не той код поруч не вводили) — на сервер EasyWAR.
    if outcome.is_none() && !wrong_code {
        if let Some(api) = wan.and_then(PairWan::client) {
            via = "server";
            let deadline = tokio::time::Instant::now() + PAIR_GUEST_SESSION;
            let result = pair_session::guest(&api, &code, &side, wan_pace(deadline)).await;
            outcome = match attempt(result, &mut wrong_code) {
                Attempt::Done => Some(Ok(())),
                Attempt::Fail(error) => Some(Err(error)),
                Attempt::Next => None,
            };
        }
    }
    let outcome = outcome.unwrap_or_else(|| {
        Err(if wrong_code {
            WRONG_CODE
        } else if wan.is_some() {
            NOT_FOUND_WAN
        } else {
            NOT_FOUND_LAN
        }
        .to_owned())
    });
    let joined = side.joined.lock().ok().and_then(|mut joined| joined.take());
    let tables_received = side.extras.lock().map(|extras| *extras).unwrap_or(false);
    match (outcome, joined) {
        (_, Some(joined)) => Ok(PairJoined {
            joined,
            tables_received,
            via,
        }),
        (Err(error), None) => Err(error),
        (Ok(()), None) => Err("вступ не завершено".to_owned()),
    }
}

/// Стан запрошення за кодом для інтерфейсу.
#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairStatus {
    /// `none` | `waiting` | `confirm` | `admitting` | `joined` | `failed`.
    pub state: &'static str,
    pub collective: String,
    pub code: Option<String>,
    pub expires_at: Option<i64>,
    /// Чи діє код і через сервер EasyWAR (між містами), а не лише поруч.
    pub via_server: bool,
    pub member_name: Option<String>,
    pub member_fingerprint: Option<String>,
    pub message: Option<String>,
}

struct Hosted {
    id: u64,
    status: PairStatus,
    task: Option<tokio::task::AbortHandle>,
    decision: Option<tokio::sync::oneshot::Sender<bool>>,
}

/// Запрошення за кодом, що тривають у цьому застосунку: не більше одного на профіль.
#[derive(Clone, Default)]
pub struct PairSessions {
    inner: Arc<Mutex<std::collections::HashMap<String, Hosted>>>,
    next: Arc<std::sync::atomic::AtomicU64>,
}

impl PairSessions {
    /// Нове запрошення профілю; попереднє скасовується.
    pub fn begin(&self, profile: &str, collective: &str, open: &HostOpen) -> u64 {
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
                        code: Some(open.code()),
                        expires_at: Some(open.expires_at()),
                        via_server: open.via_server(),
                        ..PairStatus::default()
                    },
                    task: None,
                    decision: None,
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

    /// Питання «Впустити?» для запрошення `id`: показати ім'я й відбиток і чекати рішення
    /// (або строку [`PAIR_DECIDE`], тоді — ні).
    pub fn asker(&self, profile: &str, id: u64) -> Asker {
        let sessions = self.clone();
        let profile = profile.to_owned();
        Arc::new(move |pending: Admitted| {
            let (send, receive) = tokio::sync::oneshot::channel();
            if let Ok(mut inner) = sessions.inner.lock() {
                if let Some(hosted) = inner.get_mut(&profile).filter(|hosted| hosted.id == id) {
                    hosted.status.state = "confirm";
                    hosted.status.member_name = pending.name;
                    hosted.status.member_fingerprint = Some(pending.fingerprint);
                    hosted.decision = Some(send);
                }
            }
            Box::pin(async move {
                matches!(
                    tokio::time::timeout(PAIR_DECIDE, receive).await,
                    Ok(Ok(true))
                )
            })
        })
    }

    /// Рішення запрошувача; `false` — питання вже немає.
    pub fn decide(&self, profile: &str, allow: bool) -> bool {
        let Ok(mut inner) = self.inner.lock() else {
            return false;
        };
        let Some(hosted) = inner.get_mut(profile) else {
            return false;
        };
        let Some(decision) = hosted.decision.take() else {
            return false;
        };
        if allow {
            hosted.status.state = "admitting";
        }
        decision.send(allow).is_ok()
    }

    /// Записати підсумок запрошення `id` (якщо його тим часом не замінили чи не скасували).
    pub fn finish(&self, profile: &str, id: u64, outcome: Result<Admitted, String>) {
        if let Ok(mut inner) = self.inner.lock() {
            if let Some(hosted) = inner.get_mut(profile).filter(|hosted| hosted.id == id) {
                hosted.task = None;
                hosted.decision = None;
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

/// Запитувач, що одразу відповідає `answer` (перевірки).
#[cfg(test)]
pub fn answer(answer: bool) -> Asker {
    Arc::new(move |_| Box::pin(async move { answer }))
}
