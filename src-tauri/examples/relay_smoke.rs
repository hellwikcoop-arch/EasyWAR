//! Димовий тест вузла EasyWAR Relay (локальний `--relay-server` або Cloudflare Worker) на
//! синтетичних даних: засновник приносить журнал складу й кладе пакет для учасника, учасник
//! забирає його й підтверджує.
//!
//! - `cargo run --example relay_smoke -- --print-hosted` — рядок колективу для списку вузла
//!   (`--collective …` у `--relay-server` або змінна `RELAY_COLLECTIVES` Worker).
//! - `cargo run --example relay_smoke -- <адреса>` — `node → journal → put → fetch → ack`;
//!   друкує `OK` або код відмови вузла й завершується з кодом 1.
//!
//! Ідентичності детерміновані від фіксованого зерна, а записи журналу — від фіксованого часу,
//! тож повторний запуск проти того самого вузла дає той самий журнал. Ключі синтетичні й
//! нічого не відкривають: справжніх даних тут немає.

use std::process::ExitCode;
use std::time::{SystemTime, UNIX_EPOCH};

use collective_core::envelope::{sample_payload, seal, EnvelopeHeader};
use collective_core::epoch::{CollectiveId, EpochKey};
use collective_core::identity::{DeviceIdentity, MemberIdentity};
use collective_core::relay_auth::{
    member_scope, AckRequest, AckStatus, FetchRequest, JournalRequest, PutRequest,
};
use collective_core::replay::{InMemoryMembership, MembershipRecord, MembershipView};
use collective_core::send_gate::GatePolicy;
use collective_core::{fingerprint, random_array, ID_LEN, KEY_LEN};
use easywar_lib::pair_relay::{RelayClient, RelayClientError};
use sha2::{Digest, Sha256};

/// Час записів журналу (листопад 2025): незмінний, щоб журнал був той самий щоразу.
const JOURNAL_AT: i64 = 1_764_000_000;

fn seed(label: &str) -> [u8; KEY_LEN] {
    Sha256::digest(format!("easywar/relay-smoke/v1/{label}").as_bytes()).into()
}

struct Member {
    identity: MemberIdentity,
    device: DeviceIdentity,
}

impl Member {
    fn new(name: &str) -> Self {
        Self {
            identity: MemberIdentity::from_secrets(
                &seed(&format!("{name}/sign")),
                &seed(&format!("{name}/exchange")),
            ),
            device: DeviceIdentity::from_secret(&seed(&format!("{name}/device"))),
        }
    }
}

struct World {
    collective: CollectiveId,
    founder: Member,
    colleague: Member,
    membership: InMemoryMembership,
}

impl World {
    fn new() -> Self {
        let mut collective: CollectiveId = [0; ID_LEN];
        collective.copy_from_slice(&seed("collective")[..ID_LEN]);
        let (founder, colleague) = (Member::new("founder"), Member::new("colleague"));
        let mut membership = InMemoryMembership::new(collective);
        for member in [&founder, &colleague] {
            membership
                .join(&member.identity.bind_exchange(collective, JOURNAL_AT))
                .expect("синтетичний вступ");
            membership
                .add_device(
                    &member
                        .identity
                        .issue_device(&member.device.public(), JOURNAL_AT),
                )
                .expect("синтетичний пристрій");
        }
        Self {
            collective,
            founder,
            colleague,
            membership,
        }
    }

    /// `XXXXX-XXXXX/YYYYY-YYYYY` — як у списку вузла.
    fn hosted(&self) -> String {
        let dashed = |text: String| format!("{}-{}", &text[..5], &text[5..]);
        format!(
            "{}/{}",
            dashed(fingerprint(&self.collective)),
            dashed(fingerprint(&self.founder.identity.member_id()))
        )
    }
}

fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or_default()
}

fn code(error: &RelayClientError) -> String {
    match error {
        RelayClientError::Denied(denied) => denied.code().to_owned(),
        RelayClientError::Connection(error) => format!("connection: {}", error.message()),
        RelayClientError::Refused(status) => format!("refused: HTTP {status}"),
    }
}

async fn run(world: &World, base: &str) -> Result<(), String> {
    // Приклад сам будує політику з усіма дозволами.
    let policy = GatePolicy {
        wan_transport_accepted: true,
        base44_accepted: true,
        relay_accepted: true,
    };
    let api = RelayClient::new(base, &policy, world.collective).map_err(|e| code(&e))?;
    let node = api.node_key().await.map_err(|e| code(&e))?;
    eprintln!("відбиток ключа вузла: {}", fingerprint(&node));

    let now = now_unix();
    let (founder, colleague) = (&world.founder, &world.colleague);
    let records: Vec<Vec<u8>> = world
        .membership
        .records()
        .iter()
        .map(MembershipRecord::to_bytes)
        .collect();
    let journal = JournalRequest::sign(
        &world.collective,
        founder.identity.member_id(),
        &founder.device,
        records,
        now,
    );
    let latest = api.journal(&journal).await.map_err(|e| code(&e))?;
    if latest != world.membership.latest_seq() {
        return Err(format!("journal: вузол знає запис {latest}"));
    }

    let scope = member_scope(&world.collective, &colleague.identity.member_id());
    let mut payload = sample_payload(
        &founder.device,
        founder.identity.member_id(),
        world.membership.latest_seq(),
    );
    payload.op_id = random_array();
    let envelope = seal(
        &EpochKey::generate(),
        EnvelopeHeader::new(world.collective, 0, scope),
        &payload.sign(&founder.device),
    )
    .to_bytes();
    let put = PutRequest::sign(
        &world.collective,
        founder.identity.member_id(),
        &founder.device,
        envelope.clone(),
        now + 3600,
        now,
    );
    let receipt = api.put(&put).await.map_err(|e| code(&e))?;
    receipt
        .verify(&node, &envelope)
        .map_err(|_| "receipt-mismatch".to_owned())?;

    // Пакети попередніх перерваних запусків можуть лежати раніше — гортаємо до свого.
    let mut after = 0;
    loop {
        let fetch = FetchRequest::sign(
            &world.collective,
            colleague.identity.member_id(),
            &colleague.device,
            scope,
            after,
            100,
            now,
        );
        let page = api.fetch(&fetch).await.map_err(|e| code(&e))?;
        if page.envelopes.contains(&envelope) {
            break;
        }
        if !page.has_more {
            return Err("fetch: пакета немає на вузлі".to_owned());
        }
        after = page.next_cursor;
    }
    let ack = AckRequest::sign(
        &world.collective,
        colleague.identity.member_id(),
        &colleague.device,
        &envelope,
        now,
    )
    .map_err(|_| "invalid-envelope".to_owned())?;
    match api.ack(&ack).await.map_err(|e| code(&e))? {
        AckStatus::Removed => Ok(()),
        other => Err(format!("ack: {other:?}")),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let world = World::new();
    let base = match args.as_slice() {
        [flag] if flag == "--print-hosted" => {
            println!("{}", world.hosted());
            return ExitCode::SUCCESS;
        }
        [base] if !base.starts_with("--") => base.clone(),
        _ => {
            eprintln!("використання: relay_smoke --print-hosted | relay_smoke <адреса вузла>");
            return ExitCode::FAILURE;
        }
    };
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("tokio");
    match runtime.block_on(run(&world, &base)) {
        Ok(()) => {
            println!("OK");
            ExitCode::SUCCESS
        }
        Err(code) => {
            println!("{code}");
            ExitCode::FAILURE
        }
    }
}
