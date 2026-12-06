use super::*;
use crate::collective_sync::tests::{
    node, owner_with_collective, password, GUEST, OWNER, T1, UNIX,
};

const ZAM: &str = "profile-cccccccccccccccccccccccc";
const SESSION: u64 = 7;

/// Учасник вступає в колектив власника за запрошенням (без мережі).
async fn join(owner: &CollectiveStore, collective: &str, guest: &CollectiveStore, profile: &str) {
    let invitation = owner
        .create_invitation(OWNER, password(), collective, 24, UNIX)
        .await
        .unwrap();
    let request = guest
        .join_request(
            profile,
            password(),
            &invitation.text,
            "Синтетик Учасник",
            UNIX + 10,
        )
        .await
        .unwrap();
    let admission = owner
        .admit(OWNER, password(), collective, &request.text, T1, UNIX + 20)
        .await
        .unwrap();
    guest
        .join_accept(profile, password(), &admission.text, T1)
        .await
        .unwrap();
}

/// Пакет оновлення від власника до учасника (журнал, таблиці, конверти).
async fn deliver(
    owner: &CollectiveStore,
    collective: &str,
    guest: &CollectiveStore,
    profile: &str,
) {
    let package = owner
        .sync_export(OWNER, password(), collective, UNIX + 30)
        .await
        .unwrap();
    guest
        .sync_import(profile, password(), &package.text, UNIX + 31)
        .await
        .unwrap();
}

async fn member_fp(store: &CollectiveStore, profile: &str) -> String {
    store
        .status(profile)
        .await
        .unwrap()
        .identity
        .unwrap()
        .fingerprint
}

fn row(what: &str) -> Vec<RowChange> {
    let mut values = BTreeMap::new();
    values.insert("хто".to_owned(), "Синтетик Пілот".to_owned());
    values.insert("що".to_owned(), what.to_owned());
    values.insert("стало".to_owned(), "01.02.2027".to_owned());
    vec![RowChange {
        key: format!("pilot:{what}"),
        kind: RowKind::Upsert,
        values,
    }]
}

async fn collective_id(store: &CollectiveStore, profile: &str, fp: &str) -> CollectiveId {
    store.find_collective(profile, fp).await.unwrap().0
}

/// Засновник, пілот і зам у одному колективі; засновник погодився, таблиці дійшли до всіх.
async fn unit() -> (
    (CollectiveStore, tempfile::TempDir),
    (CollectiveStore, tempfile::TempDir),
    (CollectiveStore, tempfile::TempDir),
    String,
) {
    let (owner, owner_dir, collective) = owner_with_collective().await;
    let (pilot, pilot_dir) = node(GUEST).await;
    let (zam, zam_dir) = node(ZAM).await;
    join(&owner, &collective, &pilot, GUEST).await;
    join(&owner, &collective, &zam, ZAM).await;
    owner
        .share_consent_set(OWNER, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    deliver(&owner, &collective, &pilot, GUEST).await;
    deliver(&owner, &collective, &zam, ZAM).await;
    (
        (owner, owner_dir),
        (pilot, pilot_dir),
        (zam, zam_dir),
        collective,
    )
}

#[tokio::test]
async fn nothing_is_sealed_without_consent_and_consent_needs_the_password() {
    let ((_owner, _a), (pilot, _b), (_zam, _c), collective) = unit().await;
    let id = collective_id(&pilot, GUEST, &collective).await;
    let state = pilot
        .share_state(GUEST, &collective, SESSION)
        .await
        .unwrap();
    assert!(!state.asked && !state.granted && !state.unlocked && !state.founder);
    assert!(state.table_ready, "таблиця засновника дійшла пакетом");
    let outcome = pilot
        .share_seal_rows(GUEST, id, password(), row("ВЛК"), UNIX + 40)
        .await
        .unwrap();
    assert_eq!(outcome.code, "share-no-consent");
    assert!(matches!(
        pilot
            .share_consent_set(
                GUEST,
                &collective,
                true,
                Some(Zeroizing::new("не-той-пароль".into())),
                SESSION,
                T1
            )
            .await,
        Err(CollectiveStoreError::WrongPassword)
    ));
    assert!(
        !pilot
            .share_state(GUEST, &collective, SESSION)
            .await
            .unwrap()
            .asked
    );
    // Відмова запам'ятовується, але нічого не дозволяє.
    let declined = pilot
        .share_consent_set(GUEST, &collective, false, None, SESSION, T1)
        .await
        .unwrap();
    assert!(declined.asked && !declined.granted);
    let granted = pilot
        .share_consent_set(GUEST, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    assert!(granted.granted && granted.unlocked);
    // Інший сеанс входу (вихід, зміна профілю, перезапуск) — пароля в пам'яті вже немає.
    assert!(
        !pilot
            .share_state(GUEST, &collective, SESSION + 1)
            .await
            .unwrap()
            .unlocked
    );
    assert!(
        !pilot
            .share_state(GUEST, &collective, SESSION)
            .await
            .unwrap()
            .unlocked
    );
    // Відкликання згоди.
    pilot
        .share_consent_set(GUEST, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    let revoked = pilot
        .share_consent_set(GUEST, &collective, false, None, SESSION, T1)
        .await
        .unwrap();
    assert!(!revoked.granted && !revoked.unlocked);
    assert!(pilot.share_sessions.get(GUEST, SESSION).is_none());
}

#[tokio::test]
async fn founder_consent_creates_both_tables_and_pilot_waits_for_them() {
    let (owner, _a, collective) = owner_with_collective().await;
    let (pilot, _b) = node(GUEST).await;
    join(&owner, &collective, &pilot, GUEST).await;
    let id = collective_id(&pilot, GUEST, &collective).await;
    pilot
        .share_consent_set(GUEST, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    assert!(
        !pilot
            .share_state(GUEST, &collective, SESSION)
            .await
            .unwrap()
            .table_ready
    );
    let outcome = pilot
        .share_seal_rows(GUEST, id, password(), row("ВЛК"), UNIX + 40)
        .await
        .unwrap();
    assert_eq!(outcome.code, "share-no-table");
    let state = owner
        .share_consent_set(OWNER, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    assert!(state.founder && state.table_ready);
    let detail = owner.detail(OWNER, &collective, UNIX).await.unwrap();
    let titles: Vec<&str> = detail.tables.iter().map(|t| t.title.as_str()).collect();
    assert!(titles.contains(&EASYFLY_TABLE_TITLE) && titles.contains(&RECIPIENTS_TABLE_TITLE));
    let easyfly = detail
        .tables
        .iter()
        .find(|t| t.title == EASYFLY_TABLE_TITLE)
        .unwrap();
    assert_eq!(easyfly.class, 'D');
    assert_eq!(easyfly.columns, EASYFLY_COLUMNS.map(str::to_owned));
    // Повторна згода не створює таблиць удруге.
    owner
        .share_consent_set(OWNER, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    assert_eq!(
        owner
            .detail(OWNER, &collective, UNIX)
            .await
            .unwrap()
            .tables
            .len(),
        2
    );
    deliver(&owner, &collective, &pilot, GUEST).await;
    let outcome = pilot
        .share_seal_rows(GUEST, id, password(), row("ВЛК"), UNIX + 40)
        .await
        .unwrap();
    assert!(outcome.allowed, "{}", outcome.message);
    assert_eq!(outcome.outbox, 1, "лише засновнику");
}

#[tokio::test]
async fn withdrawn_consent_takes_unsent_rows_out_of_the_queue() {
    let (owner, _a, collective) = owner_with_collective().await;
    let (pilot, _b) = node(GUEST).await;
    join(&owner, &collective, &pilot, GUEST).await;
    let id = collective_id(&pilot, GUEST, &collective).await;
    owner
        .share_consent_set(OWNER, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    deliver(&owner, &collective, &pilot, GUEST).await;
    pilot
        .share_consent_set(GUEST, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    // Обмін через сервер: черга справді означає «ще не відправлено».
    relay_row(&pilot, GUEST, &id).await;
    let outcome = pilot
        .share_seal_rows(GUEST, id, password(), row("ВЛК"), UNIX + 40)
        .await
        .unwrap();
    assert_eq!(outcome.outbox, 1);
    let ops = |store: &CollectiveStore| {
        let pool = store.pool.clone();
        let table = easyfly_updates_table_id(&id);
        async move {
            sqlx::query_scalar::<_, i64>(
                "SELECT COUNT(*) FROM collective_table_ops WHERE profile_id = ? AND table_id = ?",
            )
            .bind(GUEST)
            .bind(table.as_slice())
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let held = ops(&pilot).await;
    assert!(held >= 1);
    pilot
        .share_consent_set(GUEST, &collective, false, None, SESSION, T1)
        .await
        .unwrap();
    assert_eq!(
        pilot.detail(GUEST, &collective, UNIX).await.unwrap().outbox,
        0,
        "ненадіслане прибрано з черги"
    );
    assert_eq!(
        ops(&pilot).await,
        held - 1,
        "і з історії таблиці, щоб не пішло пакетом"
    );
    // Повторне відкликання нічого не ламає.
    assert_eq!(pilot.withdraw_unsent(GUEST, &id).await.unwrap(), 0);
}

#[tokio::test]
async fn rows_go_to_the_founder_and_marked_members_only() {
    let ((owner, _a), (pilot, _b), (zam, _c), collective) = unit().await;
    let zam_fp = member_fp(&zam, ZAM).await;
    let pilot_fp = member_fp(&pilot, GUEST).await;
    let owner_fp = member_fp(&owner, OWNER).await;
    // Чужий відбиток — не учасник.
    assert!(matches!(
        owner
            .share_recipients_set(
                OWNER,
                &collective,
                &["NOPE".into()],
                password(),
                SESSION,
                UNIX
            )
            .await,
        Err(CollectiveStoreError::NotAMember)
    ));
    // Лише засновник позначає одержувачів.
    assert!(matches!(
        pilot
            .share_recipients_set(
                GUEST,
                &collective,
                std::slice::from_ref(&zam_fp),
                password(),
                SESSION,
                UNIX
            )
            .await,
        Err(CollectiveStoreError::NotTableOwner)
    ));
    let state = owner
        .share_recipients_set(
            OWNER,
            &collective,
            std::slice::from_ref(&zam_fp),
            password(),
            SESSION,
            UNIX + 35,
        )
        .await
        .unwrap();
    assert_eq!(state.recipients, vec![owner_fp.clone(), zam_fp.clone()]);

    deliver(&owner, &collective, &pilot, GUEST).await;
    let id = collective_id(&pilot, GUEST, &collective).await;
    let seen = pilot
        .share_recipients_refresh(GUEST, &collective, password(), T1)
        .await
        .unwrap();
    assert_eq!(seen, vec![owner_fp.clone(), zam_fp.clone()]);
    assert!(
        !seen.contains(&pilot_fp),
        "пілоти не бачать даних одне одного"
    );
    pilot
        .share_consent_set(GUEST, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    let outcome = pilot
        .share_seal_rows(GUEST, id, password(), row("ВЛК"), UNIX + 40)
        .await
        .unwrap();
    assert!(outcome.allowed, "{}", outcome.message);
    assert_eq!(outcome.outbox, 2, "засновнику й заму — окремі конверти");

    // Засновник зняв позначку: наступна зміна йде лише йому.
    owner
        .share_recipients_set(OWNER, &collective, &[], password(), SESSION, UNIX + 50)
        .await
        .unwrap();
    deliver(&owner, &collective, &pilot, GUEST).await;
    let seen = pilot
        .share_recipients_refresh(GUEST, &collective, password(), T1)
        .await
        .unwrap();
    assert_eq!(seen, vec![owner_fp.clone()]);
    let outcome = pilot
        .share_seal_rows(GUEST, id, password(), row("ПМО"), UNIX + 60)
        .await
        .unwrap();
    assert!(outcome.allowed);
    assert_eq!(
        outcome.outbox, 3,
        "вже надіслане лишається, нова зміна — один конверт"
    );
}

#[tokio::test]
async fn rows_of_another_author_in_the_recipients_table_are_ignored() {
    let ((owner, _a), (pilot, _b), (zam, _c), collective) = unit().await;
    let zam_fp = member_fp(&zam, ZAM).await;
    let owner_fp = member_fp(&owner, OWNER).await;
    // Пілот сам дописує себе й зама в службову таблицю (писати можуть усі учасники).
    let id = collective_id(&pilot, GUEST, &collective).await;
    let table = pilot
        .stored_table(GUEST, &id, &recipients_table_id(&id))
        .await
        .unwrap()
        .unwrap();
    let mut values = BTreeMap::new();
    values.insert("отримує".to_owned(), "так".to_owned());
    let op = serde_json::to_string(&TableChange {
        v: 1,
        rows: vec![RowChange {
            key: zam_fp.clone(),
            kind: RowKind::Upsert,
            values,
        }],
    })
    .unwrap();
    let outcome = crate::collective_sync::tests::report(
        &pilot,
        GUEST,
        password(),
        &collective,
        &fingerprint(&table.attestation.table_id),
        "lan",
        false,
        &op,
        UNIX + 40,
    )
    .await
    .unwrap();
    assert!(outcome.allowed, "{}", outcome.message);
    let seen = pilot
        .share_recipients_refresh(GUEST, &collective, password(), T1)
        .await
        .unwrap();
    assert_eq!(seen, vec![owner_fp], "рядок не від засновника не рахується");
}

#[tokio::test]
async fn consent_in_one_collective_says_nothing_about_another() {
    let ((owner, _a), (pilot, _b), (_zam, _c), first) = unit().await;
    // Другий колектив того самого засновника.
    let second = owner
        .create_collective(
            OWNER,
            password(),
            "Друга група",
            "Синтетик Власник",
            T1,
            UNIX,
        )
        .await
        .unwrap()
        .fingerprint;
    join(&owner, &second, &pilot, GUEST).await;
    owner
        .share_consent_set(OWNER, &second, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    deliver(&owner, &second, &pilot, GUEST).await;
    pilot
        .share_consent_set(GUEST, &first, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    let second_id = collective_id(&pilot, GUEST, &second).await;
    let first_id = collective_id(&pilot, GUEST, &first).await;
    assert_eq!(
        pilot.granted_collectives(GUEST).await.unwrap(),
        vec![first_id]
    );
    let outcome = pilot
        .share_seal_rows(GUEST, second_id, password(), row("ВЛК"), UNIX + 40)
        .await
        .unwrap();
    assert_eq!(outcome.code, "share-no-consent");
}

#[tokio::test]
async fn founder_as_pilot_sends_to_marked_members_not_to_everyone() {
    let ((owner, _a), (_pilot, _b), (zam, _c), collective) = unit().await;
    let id = collective_id(&owner, OWNER, &collective).await;
    let outcome = owner
        .share_seal_rows(OWNER, id, password(), row("ВЛК"), UNIX + 40)
        .await
        .unwrap();
    assert_eq!(outcome.code, "share-no-recipients");
    let zam_fp = member_fp(&zam, ZAM).await;
    owner
        .share_recipients_set(
            OWNER,
            &collective,
            &[zam_fp],
            password(),
            SESSION,
            UNIX + 41,
        )
        .await
        .unwrap();
    let before = owner.detail(OWNER, &collective, UNIX).await.unwrap().outbox;
    let outcome = owner
        .share_seal_rows(OWNER, id, password(), row("ВЛК"), UNIX + 42)
        .await
        .unwrap();
    assert!(outcome.allowed, "{}", outcome.message);
    assert_eq!(outcome.outbox, before + 1, "лише заму, не всьому колективу");
}

#[test]
fn derived_table_ids_differ_per_collective_and_purpose() {
    let a = [1_u8; ID_LEN];
    let b = [2_u8; ID_LEN];
    assert_ne!(recipients_table_id(&a), recipients_table_id(&b));
    assert_ne!(recipients_table_id(&a), easyfly_updates_table_id(&a));
}

fn push_json(what: &str, after: &str) -> String {
    serde_json::json!({
        "who": "Синтетик Пілот",
        "rank": "капітан",
        "when": "05.12.2026",
        "changes": [{ "what": what, "before": "", "after": after }],
    })
    .to_string()
}

#[tokio::test]
async fn push_goes_only_with_consent_and_this_session_password() {
    let ((owner, _a), (pilot, _b), (_zam, _c), collective) = unit().await;
    let push = push_json("ВЛК", "01.02.2027");
    // Без згоди — нічого.
    let result = pilot
        .easyfly_share_push(GUEST, SESSION, &push, false, UNIX + 100)
        .await
        .unwrap();
    assert_eq!(result.code, "nothing");
    pilot
        .share_consent_set(GUEST, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    // Інший сеанс (вихід / перезапуск) — потрібен пароль, черга не змінюється.
    let result = pilot
        .easyfly_share_push(GUEST, SESSION + 1, &push, false, UNIX + 100)
        .await
        .unwrap();
    assert_eq!(result.code, "needs-password");
    let id = collective_id(&pilot, GUEST, &collective).await;
    assert_eq!(
        pilot.detail(GUEST, &collective, UNIX).await.unwrap().outbox,
        0
    );
    // Згода знову цим сеансом — іде засновнику.
    pilot
        .share_consent_set(GUEST, &collective, true, Some(password()), SESSION + 1, T1)
        .await
        .unwrap();
    let result = pilot
        .easyfly_share_push(GUEST, SESSION + 1, &push, false, UNIX + 100)
        .await
        .unwrap();
    assert_eq!(result.code, "ok");
    assert_eq!(result.collectives.len(), 1);
    assert!(result.collectives[0].queued, "{:?}", result.collectives[0]);
    assert_eq!(result.collectives[0].collective, collective);
    // Частіше ніж раз на 30 с — ні, «Оновити зараз» — так.
    let again = pilot
        .easyfly_share_push(GUEST, SESSION + 1, &push, false, UNIX + 110)
        .await
        .unwrap();
    assert_eq!(again.code, "too-soon");
    let forced = pilot
        .easyfly_share_push(GUEST, SESSION + 1, &push, true, UNIX + 111)
        .await
        .unwrap();
    assert_eq!(forced.code, "ok");
    assert!(forced.collectives[0].queued);
    // Без сервера все лежить у черзі й піде наступним обміном: нічого не губиться. Те саме
    // значення вдруге не запечатується (свіжіший час перезаписав би виправлення командира).
    assert_eq!(
        pilot.detail(GUEST, &collective, UNIX).await.unwrap().outbox,
        1
    );
    // Засновник отримує рядки й бачить свіже значення.
    let package = pilot
        .sync_export(GUEST, password(), &collective, UNIX + 120)
        .await
        .unwrap();
    owner
        .sync_import(OWNER, password(), &package.text, UNIX + 121)
        .await
        .unwrap();
    let table = easyfly_updates_table_id(&id);
    let data = owner
        .read_table(OWNER, password(), &collective, &fingerprint(&table))
        .await
        .unwrap();
    let rows: Vec<&RowChange> = data.changes.iter().flat_map(|c| c.rows.iter()).collect();
    assert!(!rows.is_empty());
    assert!(rows
        .iter()
        .all(|r| r.values.get("стало").map(String::as_str) == Some("01.02.2027")));
    assert!(rows
        .iter()
        .all(|r| r.values.get("звання").map(String::as_str) == Some("капітан")));
}

#[test]
fn share_rows_are_keyed_by_member_and_metric_and_validated() {
    let me = [5_u8; KEY_LEN];
    let push: SharePush = serde_json::from_str(&push_json("ВЛК", "01.02.2027")).unwrap();
    let rows = share_rows(&me, &push).unwrap();
    assert_eq!(rows.len(), 1);
    assert!(rows[0].key.ends_with(":ВЛК"));
    assert_eq!(rows[0].values.len(), EASYFLY_COLUMNS.len());
    let mut twice = push.clone();
    twice.changes.push(ShareChange {
        what: "ВЛК".into(),
        before: "01.02.2027".into(),
        after: "01.03.2027".into(),
    });
    let rows = share_rows(&me, &twice).unwrap();
    assert_eq!(rows.len(), 1, "останнє значення показника");
    assert_eq!(rows[0].values["стало"], "01.03.2027");
    let mut bad = push.clone();
    bad.who = "  ".into();
    assert!(share_rows(&me, &bad).is_err());
    let mut bad = push;
    bad.changes[0].after = "a\u{0}b".into();
    assert!(share_rows(&me, &bad).is_err());
    assert!(
        serde_json::from_str::<SharePush>(r#"{"who":"x","when":"y","changes":[],"marks":[]}"#)
            .is_err()
    );
}

#[tokio::test]
async fn inbox_gives_recipients_the_rows_of_other_members_only() {
    let ((owner, _a), (pilot, _b), (zam, _c), collective) = unit().await;
    let zam_fp = member_fp(&zam, ZAM).await;
    let pilot_fp = member_fp(&pilot, GUEST).await;
    // Зам ще не позначений одержувачем — нічого.
    zam.share_consent_set(ZAM, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    assert_eq!(
        zam.share_inbox(ZAM, SESSION, false, UNIX)
            .await
            .unwrap()
            .code,
        "none"
    );
    owner
        .share_recipients_set(
            OWNER,
            &collective,
            std::slice::from_ref(&zam_fp),
            password(),
            SESSION,
            UNIX + 35,
        )
        .await
        .unwrap();
    deliver(&owner, &collective, &pilot, GUEST).await;
    deliver(&owner, &collective, &zam, ZAM).await;
    pilot
        .share_consent_set(GUEST, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    let result = pilot
        .easyfly_share_push(
            GUEST,
            SESSION,
            &push_json("ВЛК: пройдено", "01.02.2027"),
            true,
            UNIX + 100,
        )
        .await
        .unwrap();
    assert_eq!(result.code, "ok");
    // Пілот сам не одержувач: його «Таблиці» нічого не тягнуть.
    assert_eq!(
        pilot
            .share_inbox(GUEST, SESSION, false, UNIX)
            .await
            .unwrap()
            .code,
        "none"
    );
    let package = pilot
        .sync_export(GUEST, password(), &collective, UNIX + 120)
        .await
        .unwrap();
    for (store, profile) in [(&owner, OWNER), (&zam, ZAM)] {
        store
            .sync_import(profile, password(), &package.text, UNIX + 121)
            .await
            .unwrap();
        let inbox = store
            .share_inbox(profile, SESSION, false, UNIX + 130)
            .await
            .unwrap();
        assert_eq!(inbox.code, "ok", "{profile}");
        assert_eq!(inbox.updates.len(), 1, "{profile}: {:?}", inbox.updates);
        let update = &inbox.updates[0];
        assert_eq!(update.author, pilot_fp);
        assert_eq!(update.what, "ВЛК: пройдено");
        assert_eq!(update.after, "01.02.2027");
        assert_eq!(update.rank, "капітан");
        assert_eq!(update.collective, collective);
        assert!(update.id.starts_with(&pilot_fp));
    }
    // Інший сеанс входу — пароль треба підтвердити знову.
    assert_eq!(
        zam.share_inbox(ZAM, SESSION + 1, false, UNIX)
            .await
            .unwrap()
            .code,
        "needs-password"
    );
}

#[test]
fn inbox_skips_own_rows_and_rows_keyed_to_someone_else() {
    let mut values = BTreeMap::new();
    values.insert("хто".to_owned(), "Синтетик Пілот".to_owned());
    values.insert("що".to_owned(), "ВЛК: пройдено".to_owned());
    values.insert("стало".to_owned(), "01.02.2027".to_owned());
    let row = |key: &str| RowChange {
        key: key.to_owned(),
        kind: RowKind::Upsert,
        values: values.clone(),
    };
    let data = TableData {
        fingerprint: "T".into(),
        title: "Оновлення EasyFLY".into(),
        columns: Vec::new(),
        changes: vec![
            TableChangeEntry {
                author: "A".into(),
                author_name: None,
                mine: false,
                client_time: 5,
                rows: vec![row("A:ВЛК: пройдено"), row("B:ВЛК: пройдено")],
            },
            TableChangeEntry {
                author: "ME".into(),
                author_name: None,
                mine: true,
                client_time: 6,
                rows: vec![row("ME:ВЛК: пройдено")],
            },
        ],
        rejected: 0,
    };
    let out = inbox_updates(&data, "C", "Колектив", &[]);
    assert_eq!(out.len(), 1, "лише свій ключ автора і не мої пакети");
    assert_eq!(out[0].id, "A:5:A:ВЛК: пройдено");
    assert_eq!(out[0].collective_name, "Колектив");
}

const BRIGADE: &str = "profile-dddddddddddddddddddddddd";

/// Вступ `guest` у колектив, який веде `founder` (будь-який профіль засновника).
async fn join_as(
    founder: &CollectiveStore,
    founder_profile: &str,
    collective: &str,
    guest: &CollectiveStore,
    profile: &str,
    name: &str,
) {
    let invitation = founder
        .create_invitation(founder_profile, password(), collective, 24, UNIX)
        .await
        .unwrap();
    let request = guest
        .join_request(profile, password(), &invitation.text, name, UNIX + 10)
        .await
        .unwrap();
    let admission = founder
        .admit(
            founder_profile,
            password(),
            collective,
            &request.text,
            T1,
            UNIX + 20,
        )
        .await
        .unwrap();
    guest
        .join_accept(profile, password(), &admission.text, T1)
        .await
        .unwrap();
}

/// Пакет оновлення від будь-якого вузла до іншого.
async fn carry(
    from: &CollectiveStore,
    from_profile: &str,
    collective: &str,
    to: &CollectiveStore,
    to_profile: &str,
    at: i64,
) {
    let package = from
        .sync_export(from_profile, password(), collective, at)
        .await
        .unwrap();
    to.sync_import(to_profile, password(), &package.text, at + 1)
        .await
        .unwrap();
}

#[tokio::test]
async fn squadron_founder_forwards_pilot_rows_to_the_brigade_only_with_consent() {
    let ((owner, _a), (pilot, _b), (_zam, _c), squadron) = unit().await;
    let pilot_fp = member_fp(&pilot, GUEST).await;
    // Бригадний колектив: засновник — інший вузол, командир ескадрильї (OWNER) — учасник.
    let (brigade, _d) = node(BRIGADE).await;
    let created = brigade
        .create_collective(
            BRIGADE,
            password(),
            "Синтетична бригада",
            "Синтетик Комбриг",
            T1,
            UNIX,
        )
        .await
        .unwrap();
    let brig = created.fingerprint;
    join_as(&brigade, BRIGADE, &brig, &owner, OWNER, "Синтетик Комеск").await;
    brigade
        .share_consent_set(BRIGADE, &brig, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    carry(&brigade, BRIGADE, &brig, &owner, OWNER, UNIX + 40).await;

    // Пілот ескадрильї ділиться — командир ескадрильї отримує.
    pilot
        .share_consent_set(GUEST, &squadron, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    pilot
        .easyfly_share_push(
            GUEST,
            SESSION,
            &push_json("ВЛК: пройдено", "01.02.2027"),
            true,
            UNIX + 100,
        )
        .await
        .unwrap();
    carry(&pilot, GUEST, &squadron, &owner, OWNER, UNIX + 120).await;

    // Без згоди командира в бригаді нічого не пересилається.
    let inbox = owner
        .share_inbox(OWNER, SESSION, true, UNIX + 130)
        .await
        .unwrap();
    assert_eq!(inbox.updates.len(), 1);
    assert_eq!(inbox.updates[0].origin, pilot_fp);
    assert_eq!(inbox.updates[0].chain, "");
    assert_eq!(inbox.forwarded, 0);

    // Згода в бригаді — пересилання йде само, повтор не пересилається вдруге.
    owner
        .share_consent_set(OWNER, &brig, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    assert_eq!(
        owner
            .share_inbox(OWNER, SESSION, false, UNIX + 140)
            .await
            .unwrap()
            .forwarded,
        0,
        "без опитування сервера нічого не пересилається"
    );
    let first = owner
        .share_inbox(OWNER, SESSION, true, UNIX + 150)
        .await
        .unwrap();
    assert_eq!(first.forwarded, 1);
    let again = owner
        .share_inbox(OWNER, SESSION, true, UNIX + 160)
        .await
        .unwrap();
    assert_eq!(again.forwarded, 0, "уже переслане не повторюється");

    // Комбриг бачить дані пілота з ланцюжком «ескадрилья (командир)».
    carry(&owner, OWNER, &brig, &brigade, BRIGADE, UNIX + 170).await;
    let top = brigade
        .share_inbox(BRIGADE, SESSION, false, UNIX + 180)
        .await
        .unwrap();
    assert_eq!(top.code, "ok");
    assert_eq!(top.updates.len(), 1, "{:?}", top.updates);
    let update = &top.updates[0];
    assert_eq!(update.who, "Синтетик Пілот");
    assert_eq!(update.what, "ВЛК: пройдено");
    assert_eq!(update.after, "01.02.2027");
    assert_eq!(update.origin, pilot_fp);
    assert_eq!(update.chain, "Навчальна група (Синтетик Комеск)");
    assert_eq!(update.collective, brig);

    // Зміна клітинки в теці комеска йде в бригаду рядком «Графа: …», повтор — ні.
    let cell = CellChange {
        person: "тестенко і п".into(),
        who: "Тестенко Іван Петрович".into(),
        rank: "капітан".into(),
        label: "Посада".into(),
        before: "льотчик".into(),
        after: "командир екіпажу".into(),
    };
    let taken = owner
        .share_inbox_with_cells(
            OWNER,
            SESSION,
            true,
            std::slice::from_ref(&cell),
            UNIX + 175,
        )
        .await
        .unwrap();
    assert_eq!(taken.cells_taken, 1);
    assert_eq!(taken.cells_forwarded, 1);
    assert!(!taken.forward_failed);
    assert!(taken.founder, "комеск — засновник групи");
    let repeat = owner
        .share_inbox_with_cells(
            OWNER,
            SESSION,
            true,
            std::slice::from_ref(&cell),
            UNIX + 176,
        )
        .await
        .unwrap();
    assert_eq!(
        repeat.cells_taken, 1,
        "уже надіслане приймається без повтору"
    );
    assert_eq!(
        repeat.cells_forwarded, 0,
        "у рядку стану — лише справді переслане"
    );

    // Вгору — лише бригада: не власні колективи комеска й не ті, чий засновник «нижче».
    let other = owner
        .create_collective(
            OWNER,
            password(),
            "Друга група",
            "Синтетик Комеск",
            T1,
            UNIX,
        )
        .await
        .unwrap()
        .fingerprint;
    owner
        .share_consent_set(OWNER, &other, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    let owner_fp = member_fp(&owner, OWNER).await;
    let up = owner
        .upward_targets(OWNER, std::slice::from_ref(&owner_fp))
        .await
        .unwrap();
    assert_eq!(
        up.iter().map(|(_, fp, _)| fp.clone()).collect::<Vec<_>>(),
        vec![brig.clone()]
    );
    let brigade_fp = member_fp(&brigade, BRIGADE).await;
    assert!(owner
        .upward_targets(OWNER, &[owner_fp, brigade_fp])
        .await
        .unwrap()
        .is_empty());
    carry(&owner, OWNER, &brig, &brigade, BRIGADE, UNIX + 177).await;
    let cells = brigade
        .share_inbox(BRIGADE, SESSION, false, UNIX + 178)
        .await
        .unwrap();
    let posted: Vec<_> = cells
        .updates
        .iter()
        .filter(|u| u.what == "Графа: Посада")
        .collect();
    assert_eq!(posted.len(), 1, "{:?}", cells.updates);
    assert_eq!(posted[0].who, "Тестенко Іван Петрович");
    assert_eq!(posted[0].before, "льотчик");
    assert_eq!(posted[0].after, "командир екіпажу");
    assert_eq!(posted[0].chain, "Навчальна група (Синтетик Комеск)");
    assert_ne!(posted[0].origin, pilot_fp);
    // Не засновник: слати нікуди, клітинки просто приймаються.
    assert_eq!(
        _zam.share_inbox_with_cells(ZAM, SESSION, true, std::slice::from_ref(&cell), UNIX + 179)
            .await
            .unwrap()
            .cells_taken,
        0,
        "без згоди зам взагалі не одержувач — відповідь none"
    );

    // Нове значення пілота пересилається знову.
    pilot
        .easyfly_share_push(
            GUEST,
            SESSION,
            &push_json("ВЛК: пройдено", "02.03.2027"),
            true,
            UNIX + 200,
        )
        .await
        .unwrap();
    carry(&pilot, GUEST, &squadron, &owner, OWNER, UNIX + 220).await;
    let next = owner
        .share_inbox(OWNER, SESSION, true, UNIX + 230)
        .await
        .unwrap();
    assert_eq!(next.forwarded, 1);
}

fn forwarded_update(origin: &str, chain: &str, collective: &str, name: &str) -> ShareUpdate {
    ShareUpdate {
        id: "x".into(),
        collective: collective.into(),
        collective_name: name.into(),
        author: origin.into(),
        who: "Синтетик Пілот".into(),
        rank: "капітан".into(),
        what: "ВЛК: пройдено".into(),
        before: String::new(),
        after: "01.02.2027".into(),
        when: "06.12.2026".into(),
        at: 10,
        origin: origin.into(),
        chain: chain.into(),
    }
}

#[test]
fn forward_rows_stop_on_loops_and_long_chains_and_skip_what_was_sent() {
    let empty = TableData {
        fingerprint: "T".into(),
        title: "Оновлення EasyFLY".into(),
        columns: Vec::new(),
        changes: Vec::new(),
        rejected: 0,
    };
    let direct = forwarded_update("PILOTAAAAA", "", "SQ", "Ескадрилья");
    let rows = forward_rows("MEMEMEMEME", &[&direct], "Бригада", &empty);
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].key, "MEMEMEMEME:PILOTAAAAA:ВЛК: пройдено");
    assert_eq!(rows[0].values["ланцюжок"], "Ескадрилья");
    // Ціль уже в ланцюжку — по колу не йде.
    let looped = forwarded_update("PILOTAAAAA", "Бригада (Комбриг)", "SQ", "Ескадрилья");
    assert!(forward_rows("MEMEMEMEME", &[&looped], "Бригада", &empty).is_empty());
    // Ланцюжок задовгий.
    let long = forwarded_update("PILOTAAAAA", "А (1) → Б (2) → В (3)", "SQ", "Ескадрилья");
    assert!(forward_rows("MEMEMEMEME", &[&long], "Дивізія", &empty).is_empty());
    // Наступна ланка дописується в ланцюжок.
    let one = forwarded_update("PILOTAAAAA", "Ескадрилья (Комеск)", "BR", "Бригада");
    let rows = forward_rows("MEMEMEMEME", &[&one], "Дивізія", &empty);
    assert_eq!(rows[0].values["ланцюжок"], "Ескадрилья (Комеск) → Бригада");
    // Те саме вже переслано — не повторюється.
    let sent = TableData {
        changes: vec![TableChangeEntry {
            author: "MEMEMEMEME".into(),
            author_name: None,
            mine: true,
            client_time: 5,
            rows: rows.clone(),
        }],
        ..empty.clone()
    };
    assert!(forward_rows("MEMEMEMEME", &[&one], "Дивізія", &sent).is_empty());
}

#[test]
fn inbox_takes_the_pilot_of_a_forwarded_row_from_its_key() {
    let mut values = BTreeMap::new();
    values.insert("хто".to_owned(), "Синтетик Пілот".to_owned());
    values.insert("що".to_owned(), "ВЛК: пройдено".to_owned());
    values.insert("ланцюжок".to_owned(), "Ескадрилья".to_owned());
    let row = |key: &str| RowChange {
        key: key.to_owned(),
        kind: RowKind::Upsert,
        values: values.clone(),
    };
    let data = TableData {
        fingerprint: "T".into(),
        title: "Оновлення EasyFLY".into(),
        columns: Vec::new(),
        changes: vec![TableChangeEntry {
            author: "KOMESKAAAA".into(),
            author_name: Some("Синтетик Комеск".into()),
            mine: false,
            client_time: 7,
            rows: vec![
                row("KOMESKAAAA:PILOTAAAAA:ВЛК: пройдено"),
                // Без відбитка пілота в ключі — відкидається.
                row("KOMESKAAAA:ВЛК: пройдено"),
            ],
        }],
        rejected: 0,
    };
    let out = inbox_updates(&data, "BR", "Бригада", &[]);
    assert_eq!(out.len(), 1);
    assert_eq!(out[0].origin, "PILOTAAAAA");
    assert_eq!(out[0].chain, "Ескадрилья (Синтетик Комеск)");
    // Пілот сам учасник цього колективу: «переслане» про нього від іншого — підробка.
    let members = vec!["PILOTAAAAA".to_owned()];
    assert!(inbox_updates(&data, "BR", "Бригада", &members).is_empty());
}

#[test]
fn inbox_drops_direct_cell_rows_of_members() {
    let mut values = BTreeMap::new();
    values.insert("хто".to_owned(), "Синтетик Пілот".to_owned());
    values.insert("що".to_owned(), "Графа: Посада".to_owned());
    values.insert("стало".to_owned(), "будь-що".to_owned());
    let data = TableData {
        fingerprint: "T".into(),
        title: "Оновлення EasyFLY".into(),
        columns: Vec::new(),
        changes: vec![TableChangeEntry {
            author: "MALLORYAAA".into(),
            author_name: None,
            mine: false,
            client_time: 7,
            rows: vec![RowChange {
                key: "MALLORYAAA:Графа: Посада".into(),
                kind: RowKind::Upsert,
                values,
            }],
        }],
        rejected: 0,
    };
    assert!(inbox_updates(&data, "SQ", "Ескадрилья", &[]).is_empty());
}

#[test]
fn forward_keys_of_long_labels_do_not_collide() {
    let what = |tail: &str| {
        format!(
            "Графа: {} {tail}",
            "Дуже довга назва графи таблиці".repeat(2)
        )
    };
    let a = forward_key("MEMEMEMEME", "PILOTAAAAA", &what("перша"));
    let b = forward_key("MEMEMEMEME", "PILOTAAAAA", &what("друга"));
    assert_ne!(a, b);
    assert!(a.chars().count() <= MAX_ROW_KEY_CHARS);
    assert!(a.starts_with("MEMEMEMEME:PILOTAAAAA:"));
    assert_eq!(
        forward_key("MEMEMEMEME", "PILOTAAAAA", "ВЛК: пройдено"),
        "MEMEMEMEME:PILOTAAAAA:ВЛК: пройдено"
    );
}

#[test]
fn large_forwards_are_split_under_the_operation_limit() {
    let row = |i: usize| RowChange {
        key: format!("MEMEMEMEME:PILOTAAAAA:Графа: {i}"),
        kind: RowKind::Upsert,
        values: ["хто", "звання", "що", "було", "стало", "коли", "ланцюжок"]
            .into_iter()
            .map(|k| (k.to_owned(), "ж".repeat(MAX_SHARE_CELL_CHARS)))
            .collect(),
    };
    let rows: Vec<RowChange> = (0..MAX_SHARE_CHANGES).map(row).collect();
    let chunks = chunk_rows(rows);
    assert!(chunks.len() > 1);
    assert_eq!(
        chunks.iter().map(Vec::len).sum::<usize>(),
        MAX_SHARE_CHANGES
    );
    for chunk in &chunks {
        let bytes = serde_json::to_vec(&TableChange {
            v: 1,
            rows: chunk.clone(),
        })
        .unwrap();
        assert!(bytes.len() <= MAX_OPERATION_BYTES, "{}", bytes.len());
    }
}

#[test]
fn already_sent_rows_are_not_sealed_again() {
    let row = |after: &str, when: &str| RowChange {
        key: "MEMEMEMEME:ВЛК: пройдено".into(),
        kind: RowKind::Upsert,
        values: [("стало", after), ("коли", when)]
            .into_iter()
            .map(|(k, v)| (k.to_owned(), v.to_owned()))
            .collect(),
    };
    let data = TableData {
        fingerprint: "T".into(),
        title: "Оновлення EasyFLY".into(),
        columns: Vec::new(),
        changes: vec![TableChangeEntry {
            author: "MEMEMEMEME".into(),
            author_name: None,
            mine: true,
            client_time: 5,
            rows: vec![row("01.02.2027", "05.12.2026")],
        }],
        rejected: 0,
    };
    assert!(unsent_rows(&[row("01.02.2027", "06.12.2026")], &data).is_empty());
    assert_eq!(
        unsent_rows(&[row("02.02.2027", "06.12.2026")], &data).len(),
        1
    );
}

#[test]
fn chain_link_naming_several_collectives_stops_the_loop() {
    let empty = TableData {
        fingerprint: "T".into(),
        title: "Оновлення EasyFLY".into(),
        columns: Vec::new(),
        changes: Vec::new(),
        rejected: 0,
    };
    let cell = forwarded_update("PERSONAAAA", "Група 1, Група 2 (Комеск)", "BR", "Бригада");
    assert!(forward_rows("MEMEMEMEME", &[&cell], "Група 1", &empty).is_empty());
}

#[tokio::test]
async fn values_open_only_for_the_recipient_and_the_author() {
    let ((owner, _a), (pilot, _b), (zam, _c), collective) = unit().await;
    let id = collective_id(&pilot, GUEST, &collective).await;
    pilot
        .share_consent_set(GUEST, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    let outcome = pilot
        .share_seal_rows(GUEST, id, password(), row("ВЛК"), UNIX + 40)
        .await
        .unwrap();
    assert!(outcome.allowed, "{}", outcome.message);
    let table = easyfly_updates_table_id(&id);
    let table_fp = fingerprint(&table);
    let envelopes: Vec<(Vec<u8>, Vec<u8>)> = sqlx::query_as(
        "SELECT envelope_id, envelope FROM collective_table_ops WHERE profile_id = ? AND table_id = ?",
    )
    .bind(GUEST)
    .bind(table.as_slice())
    .fetch_all(&pilot.pool)
    .await
    .unwrap();
    assert_eq!(envelopes.len(), 1, "лише засновнику");
    let values = |data: &TableData| -> Vec<String> {
        data.changes
            .iter()
            .flat_map(|change| change.rows.iter())
            .filter_map(|row| row.values.get("хто").cloned())
            .collect()
    };
    // Автор бачить свої значення відкритими.
    let mine = pilot
        .read_table(GUEST, password(), &collective, &table_fp)
        .await
        .unwrap();
    assert_eq!(values(&mine), vec!["Синтетик Пілот".to_owned()]);
    // Зам має ключ епохи, але конверт адресовано не йому: навіть підкладений у його історію,
    // він не відкриває значень (рядок відкинуто цілком).
    for (envelope_id, bytes) in &envelopes {
        sqlx::query(
            "INSERT INTO collective_table_ops
                 (profile_id, collective_id, table_id, envelope_id, envelope, recorded_at)
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(ZAM)
        .bind(id.as_slice())
        .bind(table.as_slice())
        .bind(envelope_id.as_slice())
        .bind(bytes.as_slice())
        .bind(T1)
        .execute(&zam.pool)
        .await
        .unwrap();
    }
    let foreign = zam
        .read_table(ZAM, password(), &collective, &table_fp)
        .await
        .unwrap();
    assert!(values(&foreign).is_empty(), "{:?}", values(&foreign));
    // Засновник — одержувач: значення відкриті.
    for (envelope_id, bytes) in &envelopes {
        sqlx::query(
            "INSERT INTO collective_table_ops
                 (profile_id, collective_id, table_id, envelope_id, envelope, recorded_at)
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(OWNER)
        .bind(id.as_slice())
        .bind(table.as_slice())
        .bind(envelope_id.as_slice())
        .bind(bytes.as_slice())
        .bind(T1)
        .execute(&owner.pool)
        .await
        .unwrap();
    }
    let founder = owner
        .read_table(OWNER, password(), &collective, &table_fp)
        .await
        .unwrap();
    assert_eq!(values(&founder), vec!["Синтетик Пілот".to_owned()]);
}

#[test]
fn rows_without_a_sealed_value_for_me_are_dropped() {
    let member = MemberIdentity::generate();
    let collective: CollectiveId = [3; 16];
    let mut values = BTreeMap::new();
    values.insert("хто".to_owned(), "Синтетик Пілот".to_owned());
    values.insert("коли".to_owned(), String::new());
    let plain = RowChange {
        key: "a:ВЛК".into(),
        kind: RowKind::Upsert,
        values,
    };
    assert!(
        open_rows(&collective, &member, vec![plain.clone()]).is_empty(),
        "відкрите значення"
    );
    let me = member
        .bind_exchange(collective, 1)
        .verify(&collective)
        .unwrap();
    let sealed = seal_rows_for(&collective, std::slice::from_ref(&plain), &me, &me);
    // Той самий учасник двічі — відмова запечатування.
    assert!(sealed.is_err());
    let other = MemberIdentity::generate();
    let to = other
        .bind_exchange(collective, 1)
        .verify(&collective)
        .unwrap();
    let sealed = seal_rows_for(&collective, std::slice::from_ref(&plain), &to, &me).unwrap();
    assert!(sealed[0].values["хто"].starts_with(SEALED_PREFIX));
    assert_eq!(sealed[0].values["коли"], "");
    assert!(sealed[0].values["хто"].len() <= sealed_text_len("Синтетик Пілот"));
    assert_eq!(
        open_rows(&collective, &member, sealed.clone()),
        vec![plain.clone()]
    );
    assert_eq!(open_rows(&collective, &other, sealed.clone()), vec![plain]);
    assert!(open_rows(&collective, &MemberIdentity::generate(), sealed).is_empty());
}

async fn relay_row(store: &CollectiveStore, profile: &str, id: &CollectiveId) {
    sqlx::query(
        "INSERT INTO collective_relays (profile_id, collective_id, url, node_key)
         VALUES (?, ?, 'https://relay.invalid/', ?)",
    )
    .bind(profile)
    .bind(id.as_slice())
    .bind([7u8; 32].as_slice())
    .execute(&store.pool)
    .await
    .unwrap();
}

#[tokio::test]
async fn without_a_relay_withdrawal_keeps_the_history() {
    // Без сервера конверти з черги не зникають ніколи (їх несе пакет оновлення): відкликання
    // не може знати, що вже пішло, тож історію не чіпає.
    let (owner, _a, collective) = owner_with_collective().await;
    let (pilot, _b) = node(GUEST).await;
    join(&owner, &collective, &pilot, GUEST).await;
    let id = collective_id(&pilot, GUEST, &collective).await;
    owner
        .share_consent_set(OWNER, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    deliver(&owner, &collective, &pilot, GUEST).await;
    pilot
        .share_consent_set(GUEST, &collective, true, Some(password()), SESSION, T1)
        .await
        .unwrap();
    let outcome = pilot
        .share_seal_rows(GUEST, id, password(), row("ВЛК"), UNIX + 40)
        .await
        .unwrap();
    assert!(outcome.allowed, "{}", outcome.message);
    pilot
        .share_consent_set(GUEST, &collective, false, None, SESSION, T1)
        .await
        .unwrap();
    assert_eq!(pilot.withdraw_unsent(GUEST, &id).await.unwrap(), 0);
    let kept: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM collective_table_ops WHERE profile_id = ? AND table_id = ?",
    )
    .bind(GUEST)
    .bind(easyfly_updates_table_id(&id).as_slice())
    .fetch_one(&pilot.pool)
    .await
    .unwrap();
    assert!(kept >= 1);
}

#[test]
fn long_multibyte_values_are_cut_to_fit_a_sealed_cell() {
    let short = "01.03.2027";
    assert_eq!(fit_for_seal(short), short);
    let long = "€".repeat(200); // 600 байт: запечатане не вмістилося б у клітинку
    let cut = fit_for_seal(&long);
    assert!(cut.len() < long.len() && long.starts_with(cut));
    assert!(sealed_text_len(cut) <= MAX_CELL_CHARS);
    assert!(sealed_text_len(&long) > MAX_CELL_CHARS);
}
