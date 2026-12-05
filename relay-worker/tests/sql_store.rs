//! Сховище Durable Object на хості: той самий SQLite через `rusqlite` замість
//! `ctx.storage.sql`. Перевіряє контракт черги й увесь шлях вузла `journal → put → fetch →
//! ack` з «вивантаженням» об'єкта (новий вузол над тією самою базою). Дані синтетичні.

use std::cell::Cell;
use std::rc::Rc;

use collective_core::envelope::{sample_payload, seal, EnvelopeHeader};
use collective_core::epoch::{CollectiveId, EpochKey};
use collective_core::identity::{DeviceIdentity, MemberIdentity};
use collective_core::relay::Page;
use collective_core::relay::MAX_CAPACITY_BYTES;
use collective_core::relay_auth::{
    member_scope, AckRequest, AckStatus, FetchRequest, JournalRequest, PutRequest, RelayDenied,
    StoredReceipt,
};
use collective_core::relay_node::{HostedCollective, NodeDenied, RelayNode};
use collective_core::replay::{InMemoryMembership, MembershipRecord, MembershipView};
use collective_core::store::{contract, MailboxLimits, NodeStore, RELAY_MAX_TTL_SECONDS};
use collective_core::{fingerprint, random_array, KEY_LEN};
use easywar_relay_worker::sql_store::{migrate, Sql, SqlMailboxStore, SqlNodeStore, Value};
use rusqlite::types::Value as LiteValue;

const NOW: i64 = 1_765_000_000;

#[derive(Clone)]
struct Lite(Rc<rusqlite::Connection>);

impl Lite {
    fn new() -> Self {
        Self(Rc::new(rusqlite::Connection::open_in_memory().unwrap()))
    }
}

impl Sql for Lite {
    fn exec(&self, query: &str, params: &[Value]) -> Result<Vec<Vec<Value>>, String> {
        let mut statement = self.0.prepare(query).map_err(|e| e.to_string())?;
        let columns = statement.column_count();
        let params = rusqlite::params_from_iter(params.iter().map(|value| match value {
            Value::Null => LiteValue::Null,
            Value::Integer(n) => LiteValue::Integer(*n),
            Value::Text(text) => LiteValue::Text(text.clone()),
            Value::Blob(bytes) => LiteValue::Blob(bytes.clone()),
        }));
        let rows = statement
            .query_map(params, |row| {
                (0..columns)
                    .map(|i| {
                        row.get::<_, LiteValue>(i).map(|value| match value {
                            LiteValue::Null => Value::Null,
                            LiteValue::Integer(n) => Value::Integer(n),
                            LiteValue::Text(text) => Value::Text(text),
                            LiteValue::Blob(bytes) => Value::Blob(bytes),
                            // Durable Object віддає дійсні числа як Float; сховище їх не пише.
                            LiteValue::Real(_) => Value::Null,
                        })
                    })
                    .collect::<Result<Vec<_>, _>>()
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())
    }
}

#[test]
fn sql_mailbox_store_keeps_the_contract() {
    let sql = Lite::new();
    migrate(&sql).unwrap();
    contract::mailbox_store(SqlMailboxStore::new(sql));
}

#[test]
fn sql_mailbox_store_caps_page_bytes() {
    let sql = Lite::new();
    migrate(&sql).unwrap();
    contract::page_byte_budget(SqlMailboxStore::new(sql));
}

struct Member {
    identity: MemberIdentity,
    device: DeviceIdentity,
}

impl Member {
    fn new() -> Self {
        Self {
            identity: MemberIdentity::generate(),
            device: DeviceIdentity::generate(),
        }
    }
}

struct World {
    collective: CollectiveId,
    founder: Member,
    colleague: Member,
    membership: InMemoryMembership,
    secret: [u8; KEY_LEN],
}

impl World {
    fn new() -> Self {
        let collective: CollectiveId = random_array();
        let (founder, colleague) = (Member::new(), Member::new());
        let mut membership = InMemoryMembership::new(collective);
        for (member, at) in [(&founder, NOW - 20), (&colleague, NOW - 10)] {
            membership
                .join(&member.identity.bind_exchange(collective, at))
                .unwrap();
            membership
                .add_device(&member.identity.issue_device(&member.device.public(), at))
                .unwrap();
        }
        Self {
            collective,
            founder,
            colleague,
            membership,
            secret: random_array(),
        }
    }

    fn node(&self, sql: &Lite) -> RelayNode<SqlNodeStore<Lite>> {
        let hosted = HostedCollective::parse(&format!(
            "{}/{}",
            fingerprint(&self.collective),
            fingerprint(&self.founder.identity.member_id())
        ))
        .unwrap();
        RelayNode::with_store(
            SqlNodeStore::open(sql.clone(), self.secret, self.collective).unwrap(),
            vec![hosted],
            MailboxLimits {
                capacity_bytes: MAX_CAPACITY_BYTES,
                max_ttl_seconds: Some(RELAY_MAX_TTL_SECONDS),
            },
        )
        .unwrap()
    }

    fn body(&self, request: Vec<u8>) -> Vec<u8> {
        [self.collective.as_slice(), &request].concat()
    }

    fn records(&self) -> Vec<Vec<u8>> {
        self.membership
            .records()
            .iter()
            .map(MembershipRecord::to_bytes)
            .collect()
    }

    fn envelope(&self) -> Vec<u8> {
        let scope = member_scope(&self.collective, &self.colleague.identity.member_id());
        let mut payload = sample_payload(
            &self.founder.device,
            self.founder.identity.member_id(),
            self.membership.latest_seq(),
        );
        payload.op_id = random_array();
        seal(
            &EpochKey::generate(),
            EnvelopeHeader::new(self.collective, 0, scope),
            &payload.sign(&self.founder.device),
        )
        .to_bytes()
    }

    fn fetch(&self, now: i64) -> Vec<u8> {
        let scope = member_scope(&self.collective, &self.colleague.identity.member_id());
        self.body(
            FetchRequest::sign(
                &self.collective,
                self.colleague.identity.member_id(),
                &self.colleague.device,
                scope,
                0,
                10,
                now,
            )
            .to_bytes(),
        )
    }
}

#[test]
fn node_over_sql_store_survives_unloading_like_the_file_node() {
    let world = World::new();
    let sql = Lite::new();
    let mut node = world.node(&sql);
    let node_public = node.node_public();
    assert_eq!(
        node_public,
        DeviceIdentity::from_secret(&world.secret).public().0,
        "ключ вузла — із секрету Worker"
    );

    // Засновник приносить журнал.
    let journal = JournalRequest::sign(
        &world.collective,
        world.founder.identity.member_id(),
        &world.founder.device,
        world.records(),
        NOW,
    );
    let latest = node
        .handle("journal", &world.body(journal.to_bytes()), NOW)
        .unwrap();
    assert_eq!(latest, world.membership.latest_seq().to_be_bytes());

    // Пакет для учасника; квитанція підписана ключем вузла.
    let envelope = world.envelope();
    let put = PutRequest::sign(
        &world.collective,
        world.founder.identity.member_id(),
        &world.founder.device,
        envelope.clone(),
        NOW + 3600,
        NOW,
    );
    let receipt = node
        .handle("put", &world.body(put.to_bytes()), NOW)
        .unwrap();
    StoredReceipt::from_bytes(&receipt)
        .unwrap()
        .verify(&node_public, &envelope)
        .unwrap();
    assert_eq!(
        node.handle("put", &world.body(put.to_bytes()), NOW),
        Err(NodeDenied::Relay(RelayDenied::Replay))
    );

    // «Вивантаження» об'єкта: новий вузол над тією самою базою бачить журнал і пакет.
    drop(node);
    let mut node = world.node(&sql);
    assert_eq!(node.hosted_len(), 1);
    let page = Page::from_bytes(
        &node
            .handle("fetch", &world.fetch(NOW + 1), NOW + 1)
            .unwrap(),
    )
    .unwrap();
    assert_eq!(page.envelopes, vec![envelope.clone()]);

    let ack = AckRequest::sign(
        &world.collective,
        world.colleague.identity.member_id(),
        &world.colleague.device,
        &envelope,
        NOW + 2,
    )
    .unwrap();
    let status = node
        .handle("ack", &world.body(ack.to_bytes()), NOW + 2)
        .unwrap();
    assert_eq!(status, vec![AckStatus::Removed.code()]);

    drop(node);
    let mut node = world.node(&sql);
    let page = Page::from_bytes(
        &node
            .handle("fetch", &world.fetch(NOW + 3), NOW + 3)
            .unwrap(),
    )
    .unwrap();
    assert!(page.envelopes.is_empty());
}

#[test]
fn durable_object_serves_only_its_own_collective() {
    let world = World::new();
    let sql = Lite::new();
    let mut store = SqlNodeStore::open(sql.clone(), world.secret, world.collective).unwrap();
    let limits = MailboxLimits {
        capacity_bytes: MAX_CAPACITY_BYTES,
        max_ttl_seconds: Some(RELAY_MAX_TTL_SECONDS),
    };
    let other: CollectiveId = random_array();
    assert!(matches!(
        store.mailbox(&other, limits),
        Err(NodeDenied::NotHosted)
    ));
    assert_eq!(
        store.write_journal(&other, &[vec![1]]),
        Err(NodeDenied::NotHosted)
    );
    assert!(store.journals().unwrap().is_empty());
    store
        .write_journal(&world.collective, &[vec![1], vec![2]])
        .unwrap();
    assert_eq!(
        store.journals().unwrap(),
        vec![(world.collective, vec![vec![1], vec![2]])]
    );
    // Журнал замінюється цілком.
    store.write_journal(&world.collective, &[vec![3]]).unwrap();
    assert_eq!(
        store.journals().unwrap(),
        vec![(world.collective, vec![vec![3]])]
    );
    // Об'єкт уже належить колективу: інший ідентифікатор на ту саму базу не відкривається.
    assert!(SqlNodeStore::open(sql, world.secret, other).is_err());
}

/// `Lite`, що відмовляє на оператор із заданим початком: `(початок, скільки пропустити)`.
/// Так відтворюється відмова SQL між двома операторами одного запиту, яку код ловить і
/// перетворює на відповідь (запис до помилки при цьому фіксується).
#[derive(Clone)]
struct Flaky {
    inner: Lite,
    fail: Rc<Cell<Option<(&'static str, usize)>>>,
}

impl Flaky {
    fn new() -> Self {
        Self {
            inner: Lite::new(),
            fail: Rc::new(Cell::new(None)),
        }
    }
}

impl Sql for Flaky {
    fn exec(&self, query: &str, params: &[Value]) -> Result<Vec<Vec<Value>>, String> {
        if let Some((prefix, skip)) = self.fail.get() {
            if query.starts_with(prefix) {
                if skip == 0 {
                    self.fail.set(None);
                    return Err("SQL: збій (тест)".to_owned());
                }
                self.fail.set(Some((prefix, skip - 1)));
            }
        }
        self.inner.exec(query, params)
    }
}

fn entry(seq: u64) -> collective_core::store::StoredEntry {
    collective_core::store::StoredEntry {
        seq,
        expires_at: NOW + 100,
        scope: [1; collective_core::ID_LEN],
        id: [seq as u8; collective_core::ID_LEN],
        digest: [seq as u8; KEY_LEN],
        bytes: vec![seq as u8; 4],
    }
}

#[test]
fn failed_insert_statement_never_desyncs_next_seq() {
    for failing in ["INSERT INTO meta", "INSERT INTO mailbox"] {
        let sql = Flaky::new();
        migrate(&sql).unwrap();
        let mut store = SqlMailboxStore::new(sql.clone());
        use collective_core::store::MailboxStore;
        sql.fail.set(Some((failing, 0)));
        assert!(store.insert(entry(1)).is_err(), "{failing}");
        // Після відмови черга не «мертва»: наступний запис приймається під номером,
        // який видало сховище (пропущений номер — не проблема).
        let next = store.next_seq().unwrap();
        store
            .insert(entry(next))
            .unwrap_or_else(|e| panic!("{failing}: наступний insert({next}): {e:?}"));
        assert_eq!(store.live_usage(NOW).unwrap().0, 1, "{failing}");
    }
}

#[test]
fn failed_journal_write_keeps_the_existing_prefix() {
    let world = World::new();
    let sql = Flaky::new();
    let mut store = SqlNodeStore::open(sql.clone(), world.secret, world.collective).unwrap();
    let old = vec![vec![1], vec![2], vec![3]];
    store.write_journal(&world.collective, &old).unwrap();
    let longer = vec![vec![1], vec![2], vec![3], vec![4], vec![5], vec![6]];
    sql.fail.set(Some(("INSERT INTO journal", 1)));
    assert!(store.write_journal(&world.collective, &longer).is_err());
    let kept = store.journals().unwrap();
    let records = &kept[0].1;
    assert!(
        records.len() >= old.len() && records[..old.len()] == old[..],
        "журнал не має скорочуватися: {records:?}"
    );
    // Повторна спроба добудовує журнал.
    store.write_journal(&world.collective, &longer).unwrap();
    assert_eq!(store.journals().unwrap()[0].1, longer);
    // Журнал, що не є продовженням наявного, замінюється цілком.
    store.write_journal(&world.collective, &[vec![9]]).unwrap();
    assert_eq!(store.journals().unwrap()[0].1, vec![vec![9]]);
}
