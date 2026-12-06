//! EasyFLY → колектив, частина 2а (рішення власника 05.12.2026, AGENTS.md): згода учасника в
//! конкретному колективі, одержувачі даних і таблиця «Оновлення EasyFLY».
//!
//! - Згода — рядок `collective_share_consent` (міграція 0028). Без згоди в колективі нічого не
//!   запечатується й не йде.
//! - Після згоди Rust тримає пароль профілю в пам'яті (`ShareSessions`), прив'язаний до номера
//!   сеансу входу (`ProfileSession`): вихід, зміна профілю, перезапуск або «Відкликати згоду»
//!   робить його недійсним і стирає (zeroize). JS пароля не тримає.
//! - Одержувачі — засновник завжди плюс учасники, яких засновник позначив у службовій таблиці
//!   «Одержувачі даних» (рядки підписує засновник; рядки інших авторів не враховуються). Локальна
//!   копія — `collective_share_recipients`.
//! - Таблиця «Оновлення EasyFLY» і «Одержувачі даних» мають ідентифікатори, виведені з
//!   колективу, тож кожен застосунок знаходить їх однаково; створює їх застосунок засновника
//!   (клас D, облік після факту, писати можуть усі учасники).
//! - Кожен рядок запечатується окремо для кожного одержувача (`member_scope`); `COLLECTIVE_SCOPE`
//!   для цих даних відкидає допуск відправки (`send_gate`).
//! - Частина 2в (ланцюжок угору): засновник колективу (командир ескадрильї), що має згоду в
//!   іншому колективі (бригадному), сам пересилає туди зміни пілотів свого колективу, поки його
//!   «Таблиці» опитують сервер (`share_inbox` з `refresh`). Рядок пересилання підписує він сам:
//!   ключ `<відбиток пересилача>:<відбиток пілота>:<що>`, графа «ланцюжок» — звідки прийшло.

use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;

use super::*;
use crate::collective::send_gate::easyfly_updates_table_id;

/// Назва таблиці, куди йдуть зміни EasyFLY.
pub const EASYFLY_TABLE_TITLE: &str = "Оновлення EasyFLY";
/// Стовпці таблиці «Оновлення EasyFLY» (фіксовані).
pub const EASYFLY_COLUMNS: [&str; 7] = ["хто", "звання", "що", "було", "стало", "коли", "ланцюжок"];
/// Службова таблиця засновника з одержувачами даних.
pub const RECIPIENTS_TABLE_TITLE: &str = "Одержувачі даних";
const RECIPIENTS_COLUMNS: [&str; 2] = ["учасник", "отримує"];
const RECIPIENTS_LABEL: &[u8] = b"EasyWAR easyfly-recipients table v1";
const RECEIVES: &str = "так";

/// Ідентифікатор службової таблиці «Одержувачі даних» колективу.
pub fn recipients_table_id(collective_id: &CollectiveId) -> [u8; ID_LEN] {
    let digest = sha256(&[RECIPIENTS_LABEL, collective_id]);
    digest[..ID_LEN]
        .try_into()
        .expect("довжина ідентифікатора стала")
}

/// Паролі профілів для автоматичної відправки після згоди: лише в пам'яті й лише для того
/// сеансу входу, в якому згоду підтвердили паролем.
#[derive(Default)]
pub struct ShareSessions(
    Mutex<HashMap<String, (u64, Zeroizing<String>)>>,
    Mutex<HashMap<String, i64>>,
    Mutex<HashMap<(String, CollectiveId), i64>>,
);

impl ShareSessions {
    fn put(&self, profile_id: &str, session: u64, password: Zeroizing<String>) {
        if let Ok(mut held) = self.0.lock() {
            held.insert(profile_id.to_owned(), (session, password));
        }
    }

    /// Пароль цього сеансу; пароль іншого сеансу стирається.
    pub(crate) fn get(&self, profile_id: &str, session: u64) -> Option<Zeroizing<String>> {
        let mut held = self.0.lock().ok()?;
        match held.get(profile_id) {
            Some((at, password)) if *at == session => Some(password.clone()),
            Some(_) => {
                held.remove(profile_id);
                None
            }
            None => None,
        }
    }

    /// Дозвіл на автоматичний захід: не частіше [`PUSH_MIN_INTERVAL_SECONDS`].
    fn take_slot(&self, profile_id: &str, now_unix: i64) -> bool {
        let Ok(mut last) = self.1.lock() else {
            return false;
        };
        match last.get(profile_id) {
            Some(at) if now_unix - at < PUSH_MIN_INTERVAL_SECONDS => false,
            _ => {
                last.insert(profile_id.to_owned(), now_unix);
                true
            }
        }
    }

    /// Дозвіл на звернення «Таблиць» до сервера по колективу: не частіше
    /// [`INBOX_MIN_INTERVAL_SECONDS`].
    fn take_inbox_slot(&self, profile_id: &str, collective: &CollectiveId, now_unix: i64) -> bool {
        let Ok(mut last) = self.2.lock() else {
            return false;
        };
        let key = (profile_id.to_owned(), *collective);
        match last.get(&key) {
            Some(at) if now_unix - at < INBOX_MIN_INTERVAL_SECONDS => false,
            _ => {
                last.insert(key, now_unix);
                true
            }
        }
    }

    fn forget(&self, profile_id: &str) {
        if let Ok(mut held) = self.0.lock() {
            held.remove(profile_id);
        }
    }
}

/// Найменший проміжок між автоматичними заходами відправки одного профілю.
pub const PUSH_MIN_INTERVAL_SECONDS: i64 = 30;
/// Найменший проміжок між зверненнями «Таблиць» до сервера по одному колективу.
pub const INBOX_MIN_INTERVAL_SECONDS: i64 = 120;
/// Змін в одному заході не більше.
pub const MAX_SHARE_CHANGES: usize = 200;
const MAX_SHARE_CELL_CHARS: usize = 200;

/// Одна зміна даних «я» з EasyFLY: що змінилось, було, стало. ПІБ і звання — з налаштувань «я».
#[derive(Clone, Debug, Deserialize, Eq, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ShareChange {
    pub what: String,
    #[serde(default)]
    pub before: String,
    #[serde(default)]
    pub after: String,
}

/// Зміни одного заходу: хто (ПІБ «я»), звання і коли (дата за годинником пристрою).
#[derive(Clone, Debug, Deserialize, Eq, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct SharePush {
    pub who: String,
    #[serde(default)]
    pub rank: String,
    pub when: String,
    pub changes: Vec<ShareChange>,
}

/// Підсумок заходу для одного колективу.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharePushOutcome {
    pub collective: String,
    /// Запечатано й покладено в чергу.
    pub queued: bool,
    /// Конвертів, які сервер підтвердив у цьому заході.
    pub sent: usize,
    /// Обмін із сервером у цьому заході не вдався: запечатане чекає в черзі. Вікно EasyFLY
    /// повторить захід пізніше, і перший же обмін її відправить.
    pub waiting: bool,
    pub code: &'static str,
}

/// Підсумок заходу відправки EasyFLY.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharePushResult {
    /// `ok`, `nothing` (нема згоди чи змін), `needs-password`, `too-soon`.
    pub code: &'static str,
    pub collectives: Vec<SharePushOutcome>,
}

/// Стан згоди учасника в колективі для вікна «Колективи» й EasyFLY.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareState {
    pub collective: String,
    /// Питання вже ставили (є рішення «так» чи «ні»).
    pub asked: bool,
    pub granted: bool,
    /// Згода чинна й пароль цього сеансу в пам'яті: відправка може йти сама.
    pub unlocked: bool,
    /// Цей профіль — засновник колективу.
    pub founder: bool,
    /// Таблиця «Оновлення EasyFLY» вже є на цьому вузлі (у пілота — з пакета чи сервера).
    pub table_ready: bool,
    /// Відбитки одержувачів: засновник і позначені ним учасники.
    pub recipients: Vec<String>,
}

/// Одна зміна пілота для «Таблиць» одержувача.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareUpdate {
    /// Стійкий ідентифікатор: автор, час пакета й ключ рядка.
    pub id: String,
    pub collective: String,
    pub collective_name: String,
    /// Відбиток учасника-автора.
    pub author: String,
    pub who: String,
    pub rank: String,
    pub what: String,
    pub before: String,
    pub after: String,
    /// «Коли» з рядка пілота (ДД.ММ.РРРР).
    pub when: String,
    /// Час пакета (UNIX, годинник пілота) — для порядку «пізніше перемагає».
    pub at: i64,
    /// Відбиток пілота, чиї це дані: автор рядка або, для пересланого, пілот із ключа.
    pub origin: String,
    /// Звідки переслано, як бачить одержувач: «Ескадрилья 1 (Тестенко)»; порожньо — напряму.
    pub chain: String,
}

/// Змінена клітинка таблиці теки засновника (2в): людина, графа, було → стало. «Таблиці»
/// засновника знаходять її самі, порівнюючи теку зі знімком у профілі.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct CellChange {
    /// Ключ людини (прізвище + ініціали), як його рахують «Таблиці».
    pub person: String,
    pub who: String,
    #[serde(default)]
    pub rank: String,
    /// Назва графи.
    pub label: String,
    #[serde(default)]
    pub before: String,
    #[serde(default)]
    pub after: String,
}

/// Позначка «що» для зміни клітинки: «Графа: Посада».
pub const CELL_WHAT_PREFIX: &str = "Графа: ";

/// Відповідь «Таблицям»: `code` — `ok` | `none` (я ніде не одержувач) | `needs-password`.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareInbox {
    pub code: &'static str,
    pub updates: Vec<ShareUpdate>,
    /// Колективи, з якими обмін через сервер не вдався цього разу (дані — з того, що вже є).
    pub offline: Vec<String>,
    /// Рядків переслано вгору цим заходом (2в).
    pub forwarded: usize,
    /// Скільки змін клітинок прийнято (запечатано або нікуди слати): «Таблиці» оновлюють знімок.
    pub cells_taken: usize,
    /// Рядків змін клітинок справді запечатано вгору цим заходом (для рядка стану).
    pub cells_forwarded: usize,
    /// Пересилання вгору цього разу не вдалося (помилка сховища, черги чи таблиці); вхідні
    /// зміни все одно повертаються, спробуємо наступним заходом.
    pub forward_failed: bool,
    /// Я засновник хоча б одного колективу зі згодою: «Таблицям» є сенс знімати зміни клітинок.
    pub founder: bool,
}

impl CollectiveStore {
    /// Вхідні зміни EasyFLY для «Таблиць» одержувача: колективи, де я засновник чи позначений
    /// одержувач і згода цього сеансу чинна. З `refresh` спершу обмін через сервер (не частіше
    /// разу на 120 с по колективу). Лише рядки інших учасників; рядки, де «стало» порожнє, теж
    /// ідуть (одержувач вирішує, що з ними робити).
    pub async fn share_inbox(
        &self,
        profile_id: &str,
        session: u64,
        refresh: bool,
        now_unix: i64,
    ) -> Result<ShareInbox> {
        self.share_inbox_with_cells(profile_id, session, refresh, &[], now_unix)
            .await
    }

    /// Те саме, плюс зміни клітинок теки засновника (2в): з `refresh` вони йдуть у колективи
    /// вище (зі згодою, де я не засновник) рядками «Графа: …».
    pub async fn share_inbox_with_cells(
        &self,
        profile_id: &str,
        session: u64,
        refresh: bool,
        cells: &[CellChange],
        now_unix: i64,
    ) -> Result<ShareInbox> {
        if cells.len() > MAX_SHARE_CHANGES {
            return Err(CollectiveStoreError::Rejected("забагато змін клітинок"));
        }
        let me = self.me(profile_id).await?.member_id;
        let held = self.share_sessions.get(profile_id, session);
        let mut mine = Vec::new();
        let mut founded = Vec::new();
        // Учасники колективів, які я заснував: колектив, чий засновник серед них, — «нижче» за
        // мене, туди нічого не пересилаємо (лише вгору).
        let mut under: Vec<String> = Vec::new();
        for collective_id in self.granted_collectives(profile_id).await? {
            let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
            if founder_of(&membership) == Some(me) {
                founded.push(fingerprint(&collective_id));
                for member in active_members(&membership) {
                    let fp = fingerprint(&member);
                    if !under.contains(&fp) {
                        under.push(fp);
                    }
                }
            }
            let mut recipients = self
                .recipient_ids(profile_id, &collective_id, &membership)
                .await?;
            // Засновник міг позначити мене після останнього оновлення списку.
            if !recipients.contains(&me) {
                if let Some(password) = &held {
                    let fp = fingerprint(&collective_id);
                    let now = unix_text(now_unix);
                    if self
                        .share_recipients_refresh(profile_id, &fp, password.clone(), &now)
                        .await
                        .is_ok()
                    {
                        recipients = self
                            .recipient_ids(profile_id, &collective_id, &membership)
                            .await?;
                    }
                }
            }
            if recipients.contains(&me) {
                mine.push(collective_id);
            }
        }
        if mine.is_empty() {
            return Ok(ShareInbox {
                code: "none",
                updates: Vec::new(),
                offline: Vec::new(),
                forwarded: 0,
                cells_taken: 0,
                cells_forwarded: 0,
                forward_failed: false,
                founder: !founded.is_empty(),
            });
        }
        let Some(password) = held else {
            return Ok(ShareInbox {
                code: "needs-password",
                updates: Vec::new(),
                offline: Vec::new(),
                forwarded: 0,
                cells_taken: 0,
                cells_forwarded: 0,
                forward_failed: false,
                founder: !founded.is_empty(),
            });
        };
        let mut updates = Vec::new();
        let mut offline = Vec::new();
        for collective_id in mine {
            let fp = fingerprint(&collective_id);
            if refresh
                && self.load_relay(profile_id, &collective_id).await?.is_some()
                && self
                    .share_sessions
                    .take_inbox_slot(profile_id, &collective_id, now_unix)
            {
                let synced = self
                    .relay_sync(profile_id, password.clone(), &fp, now_unix)
                    .await;
                if !matches!(synced, Ok(ref outcome) if outcome.allowed) {
                    offline.push(fp.clone());
                }
            }
            let table = easyfly_updates_table_id(&collective_id);
            if self
                .stored_table(profile_id, &collective_id, &table)
                .await?
                .is_none()
            {
                continue;
            }
            let (_, name) = self.find_collective(profile_id, &fp).await?;
            let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
            let members: Vec<String> = active_members(&membership)
                .iter()
                .map(|member| fingerprint(member))
                .collect();
            let data = self
                .read_table(profile_id, password.clone(), &fp, &fingerprint(&table))
                .await?;
            updates.extend(inbox_updates(&data, &fp, &name, &members));
        }
        updates.sort_by(|a, b| a.at.cmp(&b.at).then_with(|| a.id.cmp(&b.id)));
        // Пересилання вгору — найкраще, що вдасться: помилка тут не забирає вхідних змін.
        let mut forward_failed = false;
        let forwarded = if refresh && !founded.is_empty() {
            let (count, failed) = self
                .share_forward(
                    profile_id,
                    password.clone(),
                    &me,
                    &updates,
                    &founded,
                    &under,
                    now_unix,
                )
                .await;
            forward_failed |= failed;
            count
        } else {
            0
        };
        let (cells_taken, cells_forwarded) = if !refresh || cells.is_empty() {
            (0, 0)
        } else if founded.is_empty() {
            // Не засновник — нікуди слати; знімок «Таблиць» просто оновлюється.
            (cells.len(), 0)
        } else {
            match self
                .share_cells(profile_id, password, &me, cells, &founded, &under, now_unix)
                .await
            {
                Ok(done) => done,
                Err(_) => {
                    forward_failed = true;
                    (0, 0)
                }
            }
        };
        Ok(ShareInbox {
            code: "ok",
            updates,
            offline,
            forwarded,
            cells_taken,
            cells_forwarded,
            forward_failed,
            founder: !founded.is_empty(),
        })
    }

    /// Колективи, куди можна пересилати вгору: зі згодою, з таблицею «Оновлення EasyFLY», і
    /// чий засновник не учасник колективу, який заснував я (інакше ціль «нижче» — туди не шлемо;
    /// сюди ж потрапляють і колективи, які заснував я сам). → (id, відбиток, назва).
    async fn upward_targets(
        &self,
        profile_id: &str,
        under: &[String],
    ) -> Result<Vec<(CollectiveId, String, String)>> {
        let mut out = Vec::new();
        for target in self.granted_collectives(profile_id).await? {
            let (membership, _) = self.load_journal(profile_id, &target).await?;
            match founder_of(&membership) {
                Some(founder) if !under.contains(&fingerprint(&founder)) => {}
                _ => continue,
            }
            let table = easyfly_updates_table_id(&target);
            if self
                .stored_table(profile_id, &target, &table)
                .await?
                .is_none()
            {
                continue;
            }
            let target_fp = fingerprint(&target);
            let (_, name) = self.find_collective(profile_id, &target_fp).await?;
            out.push((target, target_fp, name));
        }
        Ok(out)
    }

    /// Рядки (не порожньо) для однієї цілі частинами, кожна в межах `MAX_OPERATION_BYTES`.
    /// → (скільки запечатано, відповідь останньої частини: дозвіл, якщо прийнято все). Перша
    /// відмова зупиняє решту частин.
    async fn seal_rows_chunked(
        &self,
        profile_id: &str,
        target: CollectiveId,
        password: Zeroizing<String>,
        rows: Vec<RowChange>,
        now_unix: i64,
    ) -> Result<(usize, ReportOutcome)> {
        let mut sealed = 0;
        let mut last = ReportOutcome::denied("share-nothing", "Немає рядків для передачі");
        for chunk in chunk_rows(rows) {
            let count = chunk.len();
            last = self
                .share_seal_rows(profile_id, target, password.clone(), chunk, now_unix)
                .await?;
            if !last.allowed {
                break;
            }
            sealed += count;
        }
        Ok((sealed, last))
    }

    /// Зміни клітинок теки засновника (2в) — у кожен колектив вище (див. `upward_targets`).
    /// Кожна клітинка — рядок «Графа: <назва>» з ключем `<я>:<людина>:<що>`; уже надіслане не
    /// повторюється. → (скільки змін прийнято, скільки рядків справді запечатано): прийнято всі,
    /// якщо всі цілі їх запечатали чи цілей немає; 0, якщо хоч одна ціль відмовила (спробуємо
    /// наступним заходом; уже запечатане тоді не повториться).
    #[allow(clippy::too_many_arguments)]
    async fn share_cells(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        me: &MemberId,
        cells: &[CellChange],
        founded: &[String],
        under: &[String],
        now_unix: i64,
    ) -> Result<(usize, usize)> {
        let mut names = Vec::new();
        for fp in founded {
            names.push(self.find_collective(profile_id, fp).await?.1);
        }
        let source = names.join(", ");
        let me_fp = fingerprint(me);
        let candidates: Vec<ShareUpdate> = cells
            .iter()
            .filter_map(|cell| cell_update(&me_fp, &source, cell, now_unix))
            .collect();
        let refs: Vec<&ShareUpdate> = candidates.iter().collect();
        let mut forwarded = 0;
        let mut complete = true;
        for (target, target_fp, target_name) in self.upward_targets(profile_id, under).await? {
            let table = easyfly_updates_table_id(&target);
            let data = self
                .read_table(
                    profile_id,
                    password.clone(),
                    &target_fp,
                    &fingerprint(&table),
                )
                .await?;
            let rows = forward_rows(&me_fp, &refs, &target_name, &data);
            if rows.is_empty() {
                continue;
            }
            let (sealed, last) = self
                .seal_rows_chunked(profile_id, target, password.clone(), rows, now_unix)
                .await?;
            forwarded += sealed;
            complete &= last.allowed;
            if sealed > 0 && self.load_relay(profile_id, &target).await?.is_some() {
                let _ = self
                    .relay_sync(profile_id, password.clone(), &target_fp, now_unix)
                    .await;
            }
        }
        Ok((if complete { cells.len() } else { 0 }, forwarded))
    }

    /// Ланцюжок угору (2в): зміни пілотів із колективів, де я засновник, — у кожен колектив
    /// вище (див. `upward_targets`). Уже переслане (той самий рядок із тими самими значеннями
    /// серед моїх пакетів у цільовій таблиці) не повторюється; власні дані (пілот — я),
    /// колектив-джерело і колектив, що вже є в ланцюжку, пропускаються, а ланцюжок не довший за
    /// `MAX_FORWARD_HOPS`, тож пересилання по колу зупиняється. Помилка однієї цілі не зупиняє
    /// інших. → (скільки рядків переслано, чи була помилка).
    #[allow(clippy::too_many_arguments)]
    async fn share_forward(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        me: &MemberId,
        updates: &[ShareUpdate],
        founded: &[String],
        under: &[String],
        now_unix: i64,
    ) -> (usize, bool) {
        let me_fp = fingerprint(me);
        let Ok(targets) = self.upward_targets(profile_id, under).await else {
            return (0, true);
        };
        let mut forwarded = 0;
        let mut failed = false;
        for (target, target_fp, target_name) in targets {
            let table = easyfly_updates_table_id(&target);
            let Ok(data) = self
                .read_table(
                    profile_id,
                    password.clone(),
                    &target_fp,
                    &fingerprint(&table),
                )
                .await
            else {
                failed = true;
                continue;
            };
            let candidates: Vec<&ShareUpdate> = updates
                .iter()
                .filter(|u| {
                    u.collective != target_fp
                        && founded.contains(&u.collective)
                        && u.origin != me_fp
                })
                .collect();
            let rows = forward_rows(&me_fp, &candidates, &target_name, &data);
            if rows.is_empty() {
                continue;
            }
            match self
                .seal_rows_chunked(profile_id, target, password.clone(), rows, now_unix)
                .await
            {
                Ok((sealed, _)) => forwarded += sealed,
                Err(_) => {
                    failed = true;
                    continue;
                }
            }
            if matches!(self.load_relay(profile_id, &target).await, Ok(Some(_))) {
                // Без мережі переслане лишається в черзі й піде наступним заходом.
                let _ = self
                    .relay_sync(profile_id, password.clone(), &target_fp, now_unix)
                    .await;
            }
        }
        (forwarded, failed)
    }

    /// Автоматична відправка змін EasyFLY: для кожного колективу з чинною згодою — оновити
    /// одержувачів, запечатати зміни кожному й, якщо ввімкнено сервер, обмінятися. Без пароля в
    /// пам'яті цього сеансу — `needs-password`, нічого не губиться (EasyFLY тримає зміни
    /// ненадісланими). Не частіше разу на 30 с, якщо не `force` («Оновити зараз»).
    pub async fn easyfly_share_push(
        &self,
        profile_id: &str,
        session: u64,
        push: &str,
        force: bool,
        now_unix: i64,
    ) -> Result<SharePushResult> {
        let push: SharePush =
            serde_json::from_str(push).map_err(|_| CollectiveStoreError::InvalidText)?;
        let rows = share_rows(&self.me(profile_id).await?.member_id, &push)?;
        let collectives = self.granted_collectives(profile_id).await?;
        if rows.is_empty() || collectives.is_empty() {
            return Ok(SharePushResult {
                code: "nothing",
                collectives: Vec::new(),
            });
        }
        let Some(password) = self.share_sessions.get(profile_id, session) else {
            return Ok(SharePushResult {
                code: "needs-password",
                collectives: Vec::new(),
            });
        };
        if !force && !self.share_sessions.take_slot(profile_id, now_unix) {
            return Ok(SharePushResult {
                code: "too-soon",
                collectives: Vec::new(),
            });
        }
        let now = unix_text(now_unix);
        let mut out = Vec::new();
        for collective_id in collectives {
            let fp = fingerprint(&collective_id);
            let relay = self.load_relay(profile_id, &collective_id).await?.is_some();
            // Спершу забрати свіжий журнал і список одержувачів засновника: інакше після
            // зняття позначки зам отримав би ще одну передачу, запечатану за старим списком.
            // Цей обмін заразом відправляє те, що лишилось у черзі з минулого заходу.
            let mut waiting = false;
            if relay {
                waiting = !matches!(
                    self.relay_sync(profile_id, password.clone(), &fp, now_unix)
                        .await,
                    Ok(ref synced) if synced.allowed
                );
            }
            // Одержувачі могли змінитись; невдале оновлення лишає попередній список.
            let _ = self
                .share_recipients_refresh(profile_id, &fp, password.clone(), &now)
                .await;
            // Уже надіслане в цей колектив з тими самими значеннями не повторюємо: інакше
            // свіжіший час перезаписав би в таблицях командира його виправлення (буває, коли
            // минулого разу інший колектив відмовив і знімок «надіслано» не просунувся).
            let table = fingerprint(&easyfly_updates_table_id(&collective_id));
            let fresh = match self
                .read_table(profile_id, password.clone(), &fp, &table)
                .await
            {
                Ok(data) => unsent_rows(&rows, &data),
                Err(_) => rows.clone(),
            };
            if fresh.is_empty() {
                out.push(SharePushOutcome {
                    collective: fp.clone(),
                    queued: true,
                    sent: 0,
                    waiting,
                    code: "ok",
                });
                continue;
            }
            let (_, sealed) = self
                .seal_rows_chunked(profile_id, collective_id, password.clone(), fresh, now_unix)
                .await?;
            let mut outcome = SharePushOutcome {
                collective: fp.clone(),
                queued: sealed.allowed,
                sent: 0,
                waiting: false,
                code: sealed.code,
            };
            if sealed.allowed && relay {
                // Без мережі зміни лишаються в черзі й підуть наступним заходом.
                match self
                    .relay_sync(profile_id, password.clone(), &fp, now_unix)
                    .await
                {
                    Ok(synced) => {
                        outcome.sent = synced.sent;
                        outcome.waiting = !synced.allowed;
                    }
                    Err(_) => outcome.waiting = true,
                }
            }
            out.push(outcome);
        }
        Ok(SharePushResult {
            code: "ok",
            collectives: out,
        })
    }

    /// Стан згоди й одержувачів. Нічого не розшифровує.
    pub async fn share_state(
        &self,
        profile_id: &str,
        collective_fp: &str,
        session: u64,
    ) -> Result<ShareState> {
        let (collective_id, _) = self.find_collective(profile_id, collective_fp).await?;
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        let consent = self.consent_row(profile_id, &collective_id).await?;
        let granted = consent == Some(true);
        let founder = founder_of(&membership);
        let recipients = self
            .recipient_ids(profile_id, &collective_id, &membership)
            .await?;
        let table_ready = self
            .stored_table(
                profile_id,
                &collective_id,
                &easyfly_updates_table_id(&collective_id),
            )
            .await?
            .is_some();
        Ok(ShareState {
            collective: fingerprint(&collective_id),
            asked: consent.is_some(),
            granted,
            unlocked: granted && self.share_sessions.get(profile_id, session).is_some(),
            founder: founder == Some(me.member_id),
            table_ready,
            recipients: recipients.iter().map(|id| fingerprint(id)).collect(),
        })
    }

    /// Згода чи відмова ділитися даними EasyFLY з колективом. Згода вимагає пароль: він
    /// перевіряється й лишається в пам'яті цього сеансу. Засновник при згоді створює обидві
    /// таблиці колективу. Відмова стирає пароль, якщо згоди не лишилось у жодному колективі.
    pub async fn share_consent_set(
        &self,
        profile_id: &str,
        collective_fp: &str,
        granted: bool,
        password: Option<Zeroizing<String>>,
        session: u64,
        now: &str,
    ) -> Result<ShareState> {
        let (collective_id, _) = self.find_collective(profile_id, collective_fp).await?;
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        if membership.bound_member(&me.member_id).is_none() {
            return Err(CollectiveStoreError::NotAMember);
        }
        if granted {
            let password = password.ok_or(CollectiveStoreError::WrongPassword)?;
            // Перевірка пароля: та сама розблокування сховища, що й для будь-якої дії.
            self.with_secrets(profile_id, password.clone(), |_, _, _| Ok(()))
                .await?;
            if founder_of(&membership) == Some(me.member_id) {
                self.ensure_share_tables(profile_id, &collective_id, now)
                    .await?;
            }
            self.share_sessions.put(profile_id, session, password);
        }
        // Відкликання чекає, доки завершиться запечатування чи відправка, що вже йдуть, і не
        // пускає нових, доки черга не прибрана.
        let _outbox = if granted {
            None
        } else {
            Some(self.outbox_lock.lock().await)
        };
        sqlx::query(
            "INSERT INTO collective_share_consent (profile_id, collective_id, granted, at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT (profile_id, collective_id) DO UPDATE SET granted = excluded.granted,
                 at = excluded.at",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .bind(i64::from(granted))
        .bind(now)
        .execute(&self.pool)
        .await?;
        if !granted {
            self.withdraw_unsent(profile_id, &collective_id).await?;
        }
        drop(_outbox);
        if !granted && self.granted_collectives(profile_id).await?.is_empty() {
            self.share_sessions.forget(profile_id);
        }
        self.share_state(profile_id, collective_fp, session).await
    }

    /// Відкликання згоди: ще не відправлені конверти таблиці «Оновлення EasyFLY» прибираються з
    /// черги відправки цього колективу, а їхні локальні копії — з історії таблиці (інакше їх
    /// розніс би «Пакет оновлення»). Уже передане ретранслятору чи в пакеті не відкликається.
    /// Після нової згоди ці значення підуть знову: для `unsent_rows` вони ненадіслані.
    /// Лише для колективу з обміном через сервер: без нього конверти з черги не зникають ніколи
    /// (їх несе пакет оновлення), тож «у черзі» там не означає «не відправлено» — нічого не чіпаємо.
    /// Викликач тримає `outbox_lock`.
    pub(super) async fn withdraw_unsent(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
    ) -> Result<usize> {
        if self.load_relay(profile_id, collective_id).await?.is_none() {
            return Ok(0);
        }
        let table_id = easyfly_updates_table_id(collective_id);
        let ops: Vec<(Vec<u8>, Vec<u8>)> = sqlx::query_as(
            "SELECT envelope_id, envelope FROM collective_table_ops
             WHERE profile_id = ? AND collective_id = ? AND table_id = ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .bind(table_id.as_slice())
        .fetch_all(&self.pool)
        .await?;
        let path = self.outbox_path(profile_id, collective_id);
        if ops.is_empty() || !path.exists() {
            return Ok(0);
        }
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_secs() as i64);
        let removed: Vec<Vec<u8>> = tokio::task::spawn_blocking(move || {
            let io = |error: crate::collective::relay::MailboxError| {
                CollectiveStoreError::Io(error.to_string())
            };
            let mut mailbox =
                OfflineMailbox::open_unbounded(&path, OUTBOX_CAPACITY_BYTES).map_err(io)?;
            let mut removed = Vec::new();
            for (envelope_id, bytes) in ops {
                let Ok(envelope) = crate::collective::envelope::Envelope::from_bytes(&bytes) else {
                    continue;
                };
                let outcome = mailbox.remove(
                    envelope.header.recipient_scope,
                    envelope.header.envelope_id,
                    &sha256(&[&bytes]),
                    now,
                );
                if matches!(outcome, Ok(crate::collective::relay::RemoveResult::Removed)) {
                    removed.push(envelope_id);
                }
            }
            Ok::<_, CollectiveStoreError>(removed)
        })
        .await
        .map_err(|error| CollectiveStoreError::Io(error.to_string()))??;
        for envelope_id in &removed {
            sqlx::query(
                "DELETE FROM collective_table_ops
                 WHERE profile_id = ? AND collective_id = ? AND envelope_id = ?",
            )
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .bind(envelope_id.as_slice())
            .execute(&self.pool)
            .await?;
        }
        Ok(removed.len())
    }

    /// Засновник позначає, хто з учасників «Отримує дані колективу». Записується підписаним
    /// рядком службової таблиці (адресат — увесь колектив, як і інші зміни власника таблиці) і
    /// в локальну копію.
    pub async fn share_recipients_set(
        &self,
        profile_id: &str,
        collective_fp: &str,
        members: &[String],
        password: Zeroizing<String>,
        session: u64,
        now_unix: i64,
    ) -> Result<ShareState> {
        let (collective_id, _) = self.find_collective(profile_id, collective_fp).await?;
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        let founder = founder_of(&membership);
        if founder != Some(me.member_id) {
            return Err(CollectiveStoreError::NotTableOwner);
        }
        let now = unix_text(now_unix);
        let active = active_members(&membership);
        let mut chosen = Vec::new();
        for wanted in members {
            let id = active
                .iter()
                .find(|id| fingerprint(id.as_slice()) == *wanted)
                .ok_or(CollectiveStoreError::NotAMember)?;
            if *id != me.member_id && !chosen.contains(id) {
                chosen.push(*id);
            }
        }
        self.ensure_share_tables(profile_id, &collective_id, &now)
            .await?;
        let previous = self.cached_recipients(profile_id, &collective_id).await?;
        let mut rows = Vec::new();
        for id in &chosen {
            let mut values = BTreeMap::new();
            values.insert(
                RECIPIENTS_COLUMNS[0].to_owned(),
                membership
                    .member_name(id)
                    .map(str::to_owned)
                    .unwrap_or_else(|| fingerprint(id)),
            );
            values.insert(RECIPIENTS_COLUMNS[1].to_owned(), RECEIVES.to_owned());
            rows.push(RowChange {
                key: fingerprint(id),
                kind: RowKind::Upsert,
                values,
            });
        }
        for id in previous.iter().filter(|id| !chosen.contains(id)) {
            rows.push(RowChange {
                key: fingerprint(id),
                kind: RowKind::Delete,
                values: BTreeMap::new(),
            });
        }
        if !rows.is_empty() {
            let table = self
                .stored_table(
                    profile_id,
                    &collective_id,
                    &recipients_table_id(&collective_id),
                )
                .await?
                .ok_or(CollectiveStoreError::TableNotFound)?;
            let operation = serde_json::to_vec(&TableChange { v: 1, rows })
                .map_err(|_| CollectiveStoreError::Rejected("зміна одержувачів"))?;
            let transport = self.share_transport(profile_id, &collective_id).await?;
            let outcome = self
                .seal_and_queue_to(
                    profile_id,
                    password,
                    collective_id,
                    membership,
                    table,
                    transport,
                    transport == Transport::Relay,
                    operation,
                    now_unix,
                    SealPlan {
                        policy: OutboundPolicy::ReviewEachReport,
                        consent: ShareConsent::None,
                        scopes: vec![COLLECTIVE_SCOPE],
                        per_scope: None,
                    },
                )
                .await?;
            if !outcome.allowed {
                return Err(CollectiveStoreError::Rejected(outcome.code));
            }
        }
        self.replace_cached_recipients(profile_id, &collective_id, &chosen, &now)
            .await?;
        self.share_state(profile_id, collective_fp, session).await
    }

    /// Учасник оновлює локальну копію одержувачів з підписаних засновником рядків службової
    /// таблиці (потрібен пароль: рядки зашифровані ключем епохи).
    pub async fn share_recipients_refresh(
        &self,
        profile_id: &str,
        collective_fp: &str,
        password: Zeroizing<String>,
        now: &str,
    ) -> Result<Vec<String>> {
        let (collective_id, _) = self.find_collective(profile_id, collective_fp).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        let table_id = recipients_table_id(&collective_id);
        if self
            .stored_table(profile_id, &collective_id, &table_id)
            .await?
            .is_some()
        {
            let founder = founder_of(&membership).ok_or(CollectiveStoreError::StoreDamaged)?;
            let data = self
                .read_table(profile_id, password, collective_fp, &fingerprint(&table_id))
                .await?;
            let marked = marked_recipients(&data, &fingerprint(&founder));
            let active = active_members(&membership);
            let chosen: Vec<MemberId> = active
                .into_iter()
                .filter(|id| *id != founder && marked.contains(&fingerprint(id)))
                .collect();
            self.replace_cached_recipients(profile_id, &collective_id, &chosen, now)
                .await?;
        }
        Ok(self
            .recipient_ids(profile_id, &collective_id, &membership)
            .await?
            .iter()
            .map(|id| fingerprint(id))
            .collect())
    }

    /// Запечатати одну зміну EasyFLY для кожного одержувача, крім себе, в одній дії.
    /// Без чинної згоди — відмова `share-no-consent`; без таблиці — `share-no-table`.
    pub(crate) async fn share_seal_rows(
        &self,
        profile_id: &str,
        collective_id: CollectiveId,
        password: Zeroizing<String>,
        rows: Vec<RowChange>,
        now_unix: i64,
    ) -> Result<ReportOutcome> {
        // Згода перевіряється й конверти кладуться в чергу під одним замком із відкликанням.
        let _outbox = self.outbox_lock.lock().await;
        if self.consent_row(profile_id, &collective_id).await? != Some(true) {
            return Ok(ReportOutcome::denied(
                "share-no-consent",
                "Згоди ділитися даними EasyFLY з цим колективом немає",
            ));
        }
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        let Some(table) = self
            .stored_table(
                profile_id,
                &collective_id,
                &easyfly_updates_table_id(&collective_id),
            )
            .await?
        else {
            return Ok(ReportOutcome::denied(
                "share-no-table",
                "Командир ще не підключив EasyFLY у цьому колективі",
            ));
        };
        let recipients: Vec<MemberId> = self
            .recipient_ids(profile_id, &collective_id, &membership)
            .await?
            .into_iter()
            .filter(|id| *id != me.member_id)
            .collect();
        let scopes: Vec<[u8; ID_LEN]> = recipients
            .iter()
            .map(|id| member_scope(&collective_id, id))
            .collect();
        if scopes.is_empty() {
            return Ok(ReportOutcome::denied(
                "share-no-recipients",
                "Немає кому надсилати: ви єдиний одержувач даних колективу",
            ));
        }
        // Кожному одержувачу — свої значення, запечатані йому й мені (автору): ключ епохи
        // колективу відкриває конверт, але не дані (рішення власника 06.12.2026).
        let me_bound = membership
            .bound_member(&me.member_id)
            .ok_or(CollectiveStoreError::NotAMember)?;
        let mut per_scope = Vec::with_capacity(recipients.len());
        for recipient in &recipients {
            let to = membership
                .bound_member(recipient)
                .ok_or(CollectiveStoreError::Rejected(
                    "одержувач не учасник колективу",
                ))?;
            let sealed = seal_rows_for(&collective_id, &rows, &to, &me_bound)?;
            let operation = serde_json::to_vec(&TableChange { v: 1, rows: sealed })
                .map_err(|_| CollectiveStoreError::Rejected("зміна EasyFLY"))?;
            if operation.len() > MAX_OPERATION_BYTES {
                return Err(CollectiveStoreError::Rejected("зміна EasyFLY завелика"));
            }
            per_scope.push(operation);
        }
        let operation = per_scope[0].clone();
        let transport = self.share_transport(profile_id, &collective_id).await?;
        self.seal_and_queue_to(
            profile_id,
            password,
            collective_id,
            membership,
            table,
            transport,
            transport == Transport::Relay,
            operation,
            now_unix,
            SealPlan {
                policy: OutboundPolicy::AutoAfterLocalApproval,
                consent: ShareConsent::Granted,
                scopes,
                per_scope: Some(per_scope),
            },
        )
        .await
    }

    /// Колективи профілю з чинною згодою.
    pub(crate) async fn granted_collectives(&self, profile_id: &str) -> Result<Vec<CollectiveId>> {
        let rows: Vec<Vec<u8>> = sqlx::query_scalar(
            "SELECT collective_id FROM collective_share_consent
             WHERE profile_id = ? AND granted = 1 ORDER BY collective_id",
        )
        .bind(profile_id)
        .fetch_all(&self.pool)
        .await?;
        rows.into_iter()
            .map(|bytes| blob::<ID_LEN>(bytes).map_err(|_| CollectiveStoreError::StoreDamaged))
            .collect()
    }

    async fn consent_row(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
    ) -> Result<Option<bool>> {
        let granted: Option<i64> = sqlx::query_scalar(
            "SELECT granted FROM collective_share_consent
             WHERE profile_id = ? AND collective_id = ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .fetch_optional(&self.pool)
        .await?;
        Ok(granted.map(|value| value == 1))
    }

    /// Засновник і позначені ним учасники, лише чинні учасники журналу.
    async fn recipient_ids(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
        membership: &InMemoryMembership,
    ) -> Result<Vec<MemberId>> {
        let mut out = Vec::new();
        if let Some(founder) = founder_of(membership) {
            if membership.bound_member(&founder).is_some() {
                out.push(founder);
            }
        }
        for id in self.cached_recipients(profile_id, collective_id).await? {
            if membership.bound_member(&id).is_some() && !out.contains(&id) {
                out.push(id);
            }
        }
        Ok(out)
    }

    async fn cached_recipients(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
    ) -> Result<Vec<MemberId>> {
        let rows: Vec<Vec<u8>> = sqlx::query_scalar(
            "SELECT member_id FROM collective_share_recipients
             WHERE profile_id = ? AND collective_id = ? ORDER BY member_id",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .fetch_all(&self.pool)
        .await?;
        rows.into_iter()
            .map(|bytes| blob::<KEY_LEN>(bytes).map_err(|_| CollectiveStoreError::StoreDamaged))
            .collect()
    }

    async fn replace_cached_recipients(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
        members: &[MemberId],
        now: &str,
    ) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query(
            "DELETE FROM collective_share_recipients WHERE profile_id = ? AND collective_id = ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .execute(&mut *tx)
        .await?;
        for member in members {
            sqlx::query(
                "INSERT INTO collective_share_recipients (profile_id, collective_id, member_id, at)
                 VALUES (?, ?, ?, ?)",
            )
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .bind(member.as_slice())
            .bind(now)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    async fn stored_table(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
        table_id: &[u8; ID_LEN],
    ) -> Result<Option<StoredTable>> {
        Ok(self
            .tables(profile_id, collective_id)
            .await?
            .into_iter()
            .find(|table| table.attestation.table_id == *table_id))
    }

    /// Ретранслятор колективу, якщо ввімкнено; інакше локальна черга (LAN).
    async fn share_transport(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
    ) -> Result<Transport> {
        Ok(
            if self.load_relay(profile_id, collective_id).await?.is_some() {
                Transport::Relay
            } else {
                Transport::Lan
            },
        )
    }

    /// Застосунок засновника створює «Оновлення EasyFLY» і «Одержувачі даних» з виведеними
    /// ідентифікаторами: клас D, облік після факту, писати можуть усі учасники.
    async fn ensure_share_tables(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
        now: &str,
    ) -> Result<()> {
        let me = self.me(profile_id).await?;
        for (table_id, title, columns) in [
            (
                easyfly_updates_table_id(collective_id),
                EASYFLY_TABLE_TITLE,
                &EASYFLY_COLUMNS[..],
            ),
            (
                recipients_table_id(collective_id),
                RECIPIENTS_TABLE_TITLE,
                &RECIPIENTS_COLUMNS[..],
            ),
        ] {
            if self
                .stored_table(profile_id, collective_id, &table_id)
                .await?
                .is_some()
            {
                continue;
            }
            let (mut membership, _) = self.load_journal(profile_id, collective_id).await?;
            let columns: Vec<String> = columns.iter().map(|c| (*c).to_owned()).collect();
            let mut tx = self.pool.begin().await?;
            let seq = membership.grant_table(&me.member_id, table_id);
            append_records(
                &mut tx,
                profile_id,
                collective_id,
                &membership,
                seq,
                seq,
                now,
            )
            .await?;
            sqlx::query(
                "INSERT INTO collective_tables (profile_id, collective_id, table_id, title, owner,
                     class, class_confirmed_by, purpose, purpose_confirmed_by, updated_at,
                     columns)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .bind(table_id.as_slice())
            .bind(title)
            .bind(me.member_id.as_slice())
            .bind(class_text(TableClass::D))
            .bind(me.member_id.as_slice())
            .bind(purpose_text(TablePurpose::AfterFact))
            .bind(me.member_id.as_slice())
            .bind(now)
            .bind(columns_json(&columns))
            .execute(&mut *tx)
            .await?;
            tx.commit().await?;
        }
        Ok(())
    }
}

/// Рядки таблиці «Оновлення EasyFLY»: ключ — учасник і показник, тож у таблиці одержувача
/// кожен показник пілота — один рядок зі свіжим значенням.
fn share_rows(me: &MemberId, push: &SharePush) -> Result<Vec<RowChange>> {
    if push.changes.len() > MAX_SHARE_CHANGES {
        return Err(CollectiveStoreError::Rejected("забагато змін EasyFLY"));
    }
    let cell = |text: &str| -> Result<String> {
        let text = text.trim();
        if text.chars().count() > MAX_SHARE_CELL_CHARS || text.chars().any(char::is_control) {
            return Err(CollectiveStoreError::InvalidText);
        }
        Ok(text.to_owned())
    };
    let who = cell(&push.who)?;
    if who.is_empty() {
        return Err(CollectiveStoreError::InvalidText);
    }
    let rank = cell(&push.rank)?;
    let when = cell(&push.when)?;
    let me = fingerprint(me);
    let mut rows: Vec<RowChange> = Vec::new();
    for change in &push.changes {
        let what = cell(&change.what)?;
        if what.is_empty() {
            return Err(CollectiveStoreError::InvalidText);
        }
        let key: String = format!("{me}:{what}")
            .chars()
            .take(MAX_ROW_KEY_CHARS)
            .collect();
        let values: BTreeMap<String, String> = [
            ("хто", who.clone()),
            ("звання", rank.clone()),
            ("що", what),
            ("було", cell(&change.before)?),
            ("стало", cell(&change.after)?),
            ("коли", when.clone()),
            ("ланцюжок", String::new()),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_owned(), v))
        .collect();
        rows.retain(|row| row.key != key);
        rows.push(RowChange {
            key,
            kind: RowKind::Upsert,
            values,
        });
    }
    Ok(rows)
}

/// Найбільше ланок у ланцюжку пересилання (пілот → ескадрилья → бригада → …).
const MAX_FORWARD_HOPS: usize = 3;
const CHAIN_SEPARATOR: &str = " → ";

/// Відбиток учасника: `FINGERPRINT_LEN` символів base32.
fn is_member_fingerprint(text: &str) -> bool {
    text.len() == collective_core::FINGERPRINT_LEN
        && text
            .bytes()
            .all(|b| b.is_ascii_uppercase() || (b'2'..=b'7').contains(&b))
}

/// Зміни пілотів із таблиці «Оновлення EasyFLY»: лише чужі пакети, лише рядки з ключем
/// автора (`<відбиток автора>:<що>`), тож учасник не може писати від імені іншого. Переслані
/// рядки (непорожній «ланцюжок») мають ключ `<пересилач>:<пілот>:<що>`; пілота беруть із ключа.
fn inbox_updates(
    data: &TableData,
    collective: &str,
    name: &str,
    members: &[String],
) -> Vec<ShareUpdate> {
    let mut out = Vec::new();
    for change in data.changes.iter().filter(|c| !c.mine) {
        let prefix = format!("{}:", change.author);
        for row in &change.rows {
            if row.kind != RowKind::Upsert || !row.key.starts_with(&prefix) {
                continue;
            }
            let value = |key: &str| row.values.get(key).cloned().unwrap_or_default();
            let what = value("що");
            if what.is_empty() || value("хто").is_empty() {
                continue;
            }
            let stored_chain = value("ланцюжок");
            // Зміна клітинки приходить лише пересланою (з ланцюжком): прямий рядок «Графа: …»
            // від учасника писав би в довільну графу чужої таблиці.
            if stored_chain.is_empty() && what.starts_with(CELL_WHAT_PREFIX) {
                continue;
            }
            let (origin, chain) = if stored_chain.is_empty() {
                (change.author.clone(), String::new())
            } else {
                let rest = &row.key[prefix.len()..];
                match rest.split_once(':') {
                    // Учасник цього колективу говорить сам за себе: «пересланий» рядок про нього
                    // від іншого учасника — підробка, що підмінила б його справжні дані вище.
                    Some((origin, _))
                        if is_member_fingerprint(origin)
                            && !members.iter().any(|member| member == origin) =>
                    {
                        let via = change.author_name.as_deref().unwrap_or(&change.author);
                        (origin.to_owned(), format!("{stored_chain} ({via})"))
                    }
                    _ => continue,
                }
            };
            out.push(ShareUpdate {
                id: format!("{}:{}:{}", change.author, change.client_time, row.key),
                collective: collective.to_owned(),
                collective_name: name.to_owned(),
                author: change.author.clone(),
                who: value("хто"),
                rank: value("звання"),
                what,
                before: value("було"),
                after: value("стало"),
                when: value("коли"),
                at: change.client_time,
                origin,
                chain,
            });
        }
    }
    out
}

/// Зміна клітинки як рядок для `forward_rows`: людина — відбиток від її ключа, «що» — «Графа: …»,
/// джерело — назви моїх колективів. Порожня людина чи графа — пропуск; задовгі значення
/// обрізаються, керівні символи стають пробілами.
fn cell_update(me_fp: &str, source: &str, cell: &CellChange, now_unix: i64) -> Option<ShareUpdate> {
    let clean = |text: &str| -> String {
        text.chars()
            .map(|c| if c.is_control() { ' ' } else { c })
            .collect::<String>()
            .trim()
            .chars()
            .take(MAX_SHARE_CELL_CHARS)
            .collect()
    };
    let person = clean(&cell.person);
    let who = clean(&cell.who);
    let label = clean(&cell.label);
    if person.is_empty() || who.is_empty() || label.is_empty() {
        return None;
    }
    Some(ShareUpdate {
        id: String::new(),
        collective: String::new(),
        collective_name: source.to_owned(),
        author: me_fp.to_owned(),
        who,
        rank: clean(&cell.rank),
        what: clean(&format!("{CELL_WHAT_PREFIX}{label}")),
        before: clean(&cell.before),
        after: clean(&cell.after),
        when: String::new(),
        at: now_unix,
        origin: fingerprint(&sha256(&[b"EasyWAR easyfly-person v1", person.as_bytes()])),
        chain: String::new(),
    })
}

/// Рядки пересилання в цільовий колектив `target_name`: найсвіжіший рядок на пару «пілот +
/// що», без уже пересланого (моїх рядків цільової таблиці з тими самими значеннями) і без
/// рядків, у чиєму ланцюжку вже є ціль або забагато ланок. Не більше `MAX_SHARE_CHANGES`; решта
/// піде наступним заходом.
fn forward_rows(
    me_fp: &str,
    candidates: &[&ShareUpdate],
    target_name: &str,
    target: &TableData,
) -> Vec<RowChange> {
    let mut sent: HashMap<&str, &BTreeMap<String, String>> = HashMap::new();
    for change in target.changes.iter().filter(|c| c.mine) {
        for row in &change.rows {
            sent.insert(row.key.as_str(), &row.values);
        }
    }
    let clip = |text: &str| -> String { text.chars().take(MAX_SHARE_CELL_CHARS).collect() };
    let mut rows: Vec<RowChange> = Vec::new();
    for update in candidates {
        let hops = if update.chain.is_empty() {
            0
        } else {
            update.chain.matches(CHAIN_SEPARATOR).count() + 1
        };
        // Ланка може називати кілька колективів одного засновника: «Ескадрилья 1, Ескадрилья 2».
        let names_target = update.chain.split(CHAIN_SEPARATOR).any(|link| {
            link.rsplit_once(" (")
                .map_or(link, |(name, _)| name)
                .split(", ")
                .any(|name| name.trim() == target_name.trim())
        });
        if hops >= MAX_FORWARD_HOPS || (!update.chain.is_empty() && names_target) {
            continue;
        }
        let chain = if update.chain.is_empty() {
            update.collective_name.clone()
        } else {
            format!(
                "{}{CHAIN_SEPARATOR}{}",
                update.chain, update.collective_name
            )
        };
        let key = forward_key(me_fp, &update.origin, &update.what);
        let values: BTreeMap<String, String> = [
            ("хто", update.who.as_str()),
            ("звання", update.rank.as_str()),
            ("що", update.what.as_str()),
            ("було", update.before.as_str()),
            ("стало", update.after.as_str()),
            ("коли", update.when.as_str()),
            ("ланцюжок", chain.as_str()),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_owned(), clip(v)))
        .collect();
        rows.retain(|row| row.key != key);
        if sent.get(key.as_str()) == Some(&&values) {
            continue;
        }
        rows.push(RowChange {
            key,
            kind: RowKind::Upsert,
            values,
        });
    }
    if rows.len() > MAX_SHARE_CHANGES {
        rows.truncate(MAX_SHARE_CHANGES);
    }
    rows
}

/// Ключ пересланого рядка `<я>:<походження>:<що>`. Задовге «що» не обрізається наосліп (дві
/// графи зі спільним початком злилися б в один ключ): хвіст замінюється відбитком повного «що».
fn forward_key(me_fp: &str, origin: &str, what: &str) -> String {
    let full = format!("{me_fp}:{origin}:{what}");
    if full.chars().count() <= MAX_ROW_KEY_CHARS {
        return full;
    }
    let tag = fingerprint(&sha256(&[b"EasyWAR easyfly-what v1", what.as_bytes()]));
    let keep = MAX_ROW_KEY_CHARS - tag.chars().count() - 1;
    let head: String = full.chars().take(keep).collect();
    format!("{head}~{tag}")
}

/// Рядки частинами, кожна в межах `MAX_OPERATION_BYTES` як `TableChange` (з запасом).
fn chunk_rows(rows: Vec<RowChange>) -> Vec<Vec<RowChange>> {
    const ENVELOPE: usize = 64;
    let limit = MAX_OPERATION_BYTES - ENVELOPE;
    let mut out: Vec<Vec<RowChange>> = Vec::new();
    let mut current: Vec<RowChange> = Vec::new();
    let mut size = 0;
    for row in rows {
        // Розмір уже після запечатування значень (`seal_rows_for`): кожне непорожнє значення
        // стає довшим на сталу частину й base64.
        let growth: usize = row
            .values
            .values()
            .filter(|value| !value.is_empty())
            .map(|value| sealed_text_len(value).saturating_sub(value.len()))
            .sum();
        let row_size = serde_json::to_vec(&row).map_or(limit, |bytes| bytes.len()) + growth + 1;
        if !current.is_empty() && size + row_size > limit {
            out.push(std::mem::take(&mut current));
            size = 0;
        }
        size += row_size;
        current.push(row);
    }
    if !current.is_empty() {
        out.push(current);
    }
    out
}

/// Префікс значення, запечатаного окремим учасникам (`recipient_seal`, base64url без доповнення).
pub(super) const SEALED_PREFIX: &str = "ewx1:";
/// Адресатів кожного значення: одержувач і автор.
const SEAL_RECIPIENTS: usize = 2;

/// Довжина запечатаного тексту значення `value` (для меж операції й клітинки).
fn sealed_text_len(value: &str) -> usize {
    let bytes = crate::collective::recipient_seal::sealed_len(value.len(), SEAL_RECIPIENTS);
    SEALED_PREFIX.len() + (bytes * 4).div_ceil(3)
}

/// Значення, обрізане по межі символу так, щоб запечатаний текст уміщався в клітинку
/// (`MAX_CELL_CHARS`). Звичайні значення (дати, наліт, ПІБ до 200 символів кирилицею) не
/// обрізаються; без цього одне довге значення з багатобайтних символів зупинило б усю передачу.
fn fit_for_seal(value: &str) -> &str {
    if sealed_text_len(value) <= MAX_CELL_CHARS {
        return value;
    }
    let mut end = value.len();
    while end > 0
        && (!value.is_char_boundary(end) || sealed_text_len(&value[..end]) > MAX_CELL_CHARS)
    {
        end -= 1;
    }
    &value[..end]
}

/// Рядки для одного одержувача: кожне непорожнє значення запечатане йому й автору. Ключ рядка
/// й назви граф лишаються відкритими учасникам колективу (за ними таблиця зводить рядки).
fn seal_rows_for(
    collective_id: &CollectiveId,
    rows: &[RowChange],
    to: &crate::collective::identity::BoundMember,
    me: &crate::collective::identity::BoundMember,
) -> Result<Vec<RowChange>> {
    rows.iter()
        .map(|row| {
            let mut values = BTreeMap::new();
            for (column, value) in &row.values {
                if value.is_empty() {
                    values.insert(column.clone(), String::new());
                    continue;
                }
                let plain = fit_for_seal(value);
                let sealed = crate::collective::recipient_seal::seal_for(
                    collective_id,
                    &[to, me],
                    plain.as_bytes(),
                )
                .map_err(|_| CollectiveStoreError::Rejected("не вдалося запечатати значення"))?;
                let text = format!("{SEALED_PREFIX}{}", URL_SAFE_NO_PAD.encode(sealed));
                if text.chars().count() > MAX_CELL_CHARS {
                    return Err(CollectiveStoreError::Rejected("значення EasyFLY завелике"));
                }
                values.insert(column.clone(), text);
            }
            Ok(RowChange {
                key: row.key.clone(),
                kind: row.kind,
                values,
            })
        })
        .collect()
}

/// Відкриває рядки таблиці «Оновлення EasyFLY» секретом учасника. Рядок, хоч одне непорожнє
/// значення якого не запечатане або запечатане не мені, відкидається цілком: чужі дані не
/// видно, а відкритих значень у цій таблиці не буває.
pub(super) fn open_rows(
    collective_id: &CollectiveId,
    member: &MemberIdentity,
    rows: Vec<RowChange>,
) -> Vec<RowChange> {
    rows.into_iter()
        .filter_map(|mut row| {
            for value in row.values.values_mut() {
                if value.is_empty() {
                    continue;
                }
                let sealed = URL_SAFE_NO_PAD
                    .decode(value.strip_prefix(SEALED_PREFIX)?)
                    .ok()?;
                let plain =
                    crate::collective::recipient_seal::open_for(collective_id, member, &sealed)
                        .ok()?;
                *value = String::from_utf8(plain.to_vec()).ok()?;
            }
            Some(row)
        })
        .collect()
}

/// Рядки, яких ще немає серед моїх пакетів таблиці з тими самими значеннями (крім «коли»:
/// дата передачі не робить зміну новою).
fn unsent_rows(rows: &[RowChange], data: &TableData) -> Vec<RowChange> {
    let strip = |values: &BTreeMap<String, String>| -> BTreeMap<String, String> {
        values
            .iter()
            .filter(|(key, _)| key.as_str() != "коли")
            .map(|(key, value)| (key.clone(), value.clone()))
            .collect()
    };
    let mut sent: HashMap<&str, BTreeMap<String, String>> = HashMap::new();
    for change in data.changes.iter().filter(|c| c.mine) {
        for row in &change.rows {
            sent.insert(row.key.as_str(), strip(&row.values));
        }
    }
    rows.iter()
        .filter(|row| sent.get(row.key.as_str()) != Some(&strip(&row.values)))
        .cloned()
        .collect()
}

/// Чинні учасники за журналом складу.
fn active_members(membership: &InMemoryMembership) -> Vec<MemberId> {
    let mut out = Vec::new();
    for record in membership.records() {
        if let MembershipRecord::Join(binding) = record {
            if let Ok(bound) = binding.verify(membership.collective_id()) {
                let id = bound.member_id();
                if membership.bound_member(&id).is_some() && !out.contains(&id) {
                    out.push(id);
                }
            }
        }
    }
    out
}

/// Позначені одержувачі зі змін службової таблиці: лише зміни засновника, по порядку.
fn marked_recipients(data: &TableData, founder_fp: &str) -> Vec<String> {
    let mut marked: Vec<String> = Vec::new();
    for change in data.changes.iter().filter(|c| c.author == founder_fp) {
        for row in &change.rows {
            marked.retain(|key| *key != row.key);
            if row.kind == RowKind::Upsert
                && row.values.get(RECIPIENTS_COLUMNS[1]).map(String::as_str) == Some(RECEIVES)
            {
                marked.push(row.key.clone());
            }
        }
    }
    marked
}

#[cfg(test)]
mod tests;
