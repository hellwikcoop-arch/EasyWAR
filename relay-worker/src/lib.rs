//! EasyWAR Relay як Cloudflare Worker: той самий вузол [`RelayNode`], що й у
//! `easywar --relay-server`, зібраний у WebAssembly. Протокол `POST /v1/relay/<дія>` —
//! байт у байт той самий (див. `src-tauri/src/pair_relay.rs`).
//!
//! - `node` (порожнє тіло) — відкритий ключ із секрету `RELAY_NODE_KEY`, без Durable Object.
//! - `journal`, `put`, `fetch`, `ack` — перші 16 байтів тіла (колектив) →
//!   `idFromName(hex(колектив))` → Durable Object [`RelayCollective`] зі сховищем SQLite. Колектив
//!   поза змінною `RELAY_COLLECTIVES` отримує `not-hosted` ще у Worker, об'єкт не створюється
//!   (крім відкритого режиму `*`).
//! - `POST /v1/pair/<дія>` (`open`, `join`, `post`, `take`, `close`) — сервер зустрічі для
//!   вступу до колективу за 6-значним кодом із підтвердженням запрошувача (рішення власника
//!   07.12.2026). Один Durable Object [`RelayPair`]; скриньки лише в пам'яті й живуть до
//!   10 хвилин; повідомлення до 256 КіБ; `open`/`join` обмежені за адресою клієнта. Протокол —
//!   [`collective_core::rendezvous::handle_request`], той самий, що в застосунку. Вміст
//!   повідомлень (PAKE і зашифровані кадри) Worker не читає.
//! - Помилка — статус 4xx/5xx і код [`NodeDenied::code`] у тілі; інші шляхи — 404.
//!
//! Конверти зашифровані наскрізно: ключів епох у Worker немає, вміст він не читає.

use std::cell::RefCell;

use collective_core::epoch::CollectiveId;
use collective_core::identity::DeviceIdentity;
use collective_core::relay::MAX_CAPACITY_BYTES;
use collective_core::relay_node::{HostedPolicy, NodeDenied, RelayNode};
use collective_core::rendezvous::{handle_request, Rendezvous, RendezvousLimits};
use collective_core::store::{MailboxLimits, RELAY_MAX_TTL_SECONDS};
use collective_core::{fingerprint, ID_LEN};
use worker::{
    durable_object, event, Context, Date, DurableObject, Env, Method, Request, RequestInit,
    Response, Result, SqlStorage, SqlStorageValue, State,
};

pub mod config;
pub mod sql_store;

use config::{
    declared_length_fits, listed, object_name, pair_route, parse_collectives, parse_node_key,
    read_capped, route, PairLimiter, MAX_BODY_BYTES, MAX_PAIR_BODY_BYTES, PAIR_OBJECT,
};
use sql_store::{Sql, SqlNodeStore, Value};

const BINDING: &str = "RELAY";
const PAIR_BINDING: &str = "PAIR";
/// Заголовок, яким Worker передає об'єкту скриньок адресу клієнта (від Cloudflare,
/// `CF-Connecting-IP`; з запиту клієнта він не береться).
const CLIENT_HEADER: &str = "x-easywar-client";

/// [`Sql`] над `ctx.storage.sql` Durable Object (синхронний виклик).
#[derive(Clone)]
pub struct WorkerSql(SqlStorage);

impl Sql for WorkerSql {
    fn exec(&self, query: &str, params: &[Value]) -> std::result::Result<Vec<Vec<Value>>, String> {
        let bindings: Vec<SqlStorageValue> = params
            .iter()
            .map(|value| match value {
                Value::Null => SqlStorageValue::Null,
                Value::Integer(n) => SqlStorageValue::Integer(*n),
                Value::Text(text) => SqlStorageValue::String(text.clone()),
                Value::Blob(bytes) => SqlStorageValue::Blob(bytes.clone()),
            })
            .collect();
        let cursor = self
            .0
            .exec(query, bindings)
            .map_err(|error| error.to_string())?;
        cursor
            .raw()
            .map(|row| {
                row.map_err(|error| error.to_string())?
                    .into_iter()
                    .map(|value| match value {
                        SqlStorageValue::Null => Ok(Value::Null),
                        SqlStorageValue::Integer(n) => Ok(Value::Integer(n)),
                        SqlStorageValue::String(text) => Ok(Value::Text(text)),
                        SqlStorageValue::Blob(bytes) => Ok(Value::Blob(bytes)),
                        other => Err(format!("непідтримуване значення SQLite: {other:?}")),
                    })
                    .collect()
            })
            .collect()
    }
}

fn now_unix() -> i64 {
    (Date::now().as_millis() / 1000) as i64
}

fn reply(status: u16, body: Vec<u8>) -> Result<Response> {
    let mut response = Response::from_bytes(body)?.with_status(status);
    response
        .headers_mut()
        .set("content-type", "application/octet-stream")?;
    Ok(response)
}

fn denied(denied: NodeDenied) -> Result<Response> {
    reply(denied.http_status(), denied.code().as_bytes().to_vec())
}

fn node_secret(env: &Env) -> std::result::Result<[u8; 32], String> {
    let secret = env
        .secret("RELAY_NODE_KEY")
        .map_err(|_| "секрет RELAY_NODE_KEY не задано".to_owned())?;
    parse_node_key(&secret.to_string())
}

fn allowed(env: &Env) -> std::result::Result<HostedPolicy, String> {
    let text = env
        .var("RELAY_COLLECTIVES")
        .map(|var| var.to_string())
        .unwrap_or_default();
    parse_collectives(&text)
}

/// Тіло не більше [`MAX_BODY_BYTES`]; `None` — завелике (413). Заявлена довжина перевіряється
/// до читання, а потік читається з межею: увесь запит до 100 МБ у пам'ять не потрапляє.
async fn read_body(req: &mut Request) -> Result<Option<Vec<u8>>> {
    read_body_capped(req, MAX_BODY_BYTES).await
}

async fn read_body_capped(req: &mut Request, cap: usize) -> Result<Option<Vec<u8>>> {
    let declared = req.headers().get("content-length")?;
    if !declared_length_fits(declared.as_deref(), cap) {
        return Ok(None);
    }
    if req.inner().body().is_none() {
        return Ok(Some(Vec::new()));
    }
    read_capped(req.stream()?, cap).await
}

/// `POST /v1/pair/<дія>` → Durable Object скриньок з адресою клієнта.
async fn pair_fetch(mut req: Request, env: &Env, action: &str) -> Result<Response> {
    let Some(body) = read_body_capped(&mut req, MAX_PAIR_BODY_BYTES).await? else {
        return reply(413, b"too-large".to_vec());
    };
    let client = req.headers().get("cf-connecting-ip")?.unwrap_or_default();
    let stub = env
        .durable_object(PAIR_BINDING)?
        .id_from_name(PAIR_OBJECT)?
        .get_stub()?;
    let mut init = RequestInit::new();
    let headers = worker::Headers::new();
    headers.set(CLIENT_HEADER, &client)?;
    init.with_method(Method::Post)
        .with_headers(headers)
        .with_body(Some(js_sys::Uint8Array::from(body.as_slice()).into()));
    let inner = Request::new_with_init(&format!("https://pair.internal/v1/pair/{action}"), &init)?;
    stub.fetch_with_request(inner).await
}

#[event(fetch)]
pub async fn fetch(mut req: Request, env: Env, _ctx: Context) -> Result<Response> {
    let path = req.path();
    if let Some(action) = pair_route(req.method() == Method::Post, &path) {
        let action = action.to_owned();
        return pair_fetch(req, &env, &action).await;
    }
    let Some(action) = route(req.method() == Method::Post, &path) else {
        return reply(404, b"not-found".to_vec());
    };
    let action = action.to_owned();
    let Some(body) = read_body(&mut req).await? else {
        return reply(413, b"too-large".to_vec());
    };
    if action == "node" {
        if !body.is_empty() {
            return denied(NodeDenied::Malformed);
        }
        return match node_secret(&env) {
            Ok(secret) => reply(
                200,
                DeviceIdentity::from_secret(&secret).public().0.to_vec(),
            ),
            Err(error) => {
                worker::console_error!("{error}");
                denied(NodeDenied::Storage)
            }
        };
    }
    if body.len() < ID_LEN {
        return denied(NodeDenied::Malformed);
    }
    let collective: CollectiveId = body[..ID_LEN].try_into().expect("довжина перевірена");
    match allowed(&env) {
        Ok(list) if listed(&list, &collective) => {}
        Ok(_) => return denied(NodeDenied::NotHosted),
        Err(error) => {
            worker::console_error!("{error}");
            return denied(NodeDenied::Storage);
        }
    }
    let stub = env
        .durable_object(BINDING)?
        .id_from_name(&object_name(&collective))?
        .get_stub()?;
    let mut init = RequestInit::new();
    init.with_method(Method::Post)
        .with_body(Some(js_sys::Uint8Array::from(body.as_slice()).into()));
    let inner =
        Request::new_with_init(&format!("https://relay.internal/v1/relay/{action}"), &init)?;
    stub.fetch_with_request(inner).await
}

/// Durable Object одного колективу: вузол над SQLite цього об'єкта. Вузол живе в пам'яті,
/// поки об'єкт активний (кеш одноразових номерів — теж); після вивантаження відновлюється
/// зі сховища.
#[durable_object]
pub struct RelayCollective {
    state: State,
    env: Env,
    node: RefCell<Option<RelayNode<SqlNodeStore<WorkerSql>>>>,
}

impl RelayCollective {
    fn open_node(
        &self,
        collective: CollectiveId,
    ) -> std::result::Result<RelayNode<SqlNodeStore<WorkerSql>>, String> {
        let secret = node_secret(&self.env)?;
        let wanted = fingerprint(&collective);
        // Один колектив на об'єкт: зі списку лишається лише його рядок; відкритий режим — як є.
        let allowed = match allowed(&self.env)? {
            HostedPolicy::Listed(list) => HostedPolicy::Listed(
                list.into_iter()
                    .filter(|entry| entry.collective == wanted)
                    .collect(),
            ),
            open => open,
        };
        let store = SqlNodeStore::open(WorkerSql(self.state.storage().sql()), secret, collective)?;
        RelayNode::with_store(
            store,
            allowed,
            MailboxLimits {
                capacity_bytes: MAX_CAPACITY_BYTES,
                max_ttl_seconds: Some(RELAY_MAX_TTL_SECONDS),
            },
        )
    }

    /// Синхронна обробка: між читанням і записом SQLite немає `await`, тож Durable Object
    /// фіксує всі зміни запиту однією транзакцією.
    fn handle(
        &self,
        action: &str,
        body: &[u8],
        now: i64,
    ) -> std::result::Result<Vec<u8>, NodeDenied> {
        if body.len() < ID_LEN {
            return Err(NodeDenied::Malformed);
        }
        let collective: CollectiveId = body[..ID_LEN].try_into().expect("довжина перевірена");
        let mut slot = self.node.borrow_mut();
        if slot.is_none() {
            let node = self.open_node(collective).map_err(|error| {
                worker::console_error!("{error}");
                NodeDenied::Storage
            })?;
            *slot = Some(node);
        }
        let node = slot.as_mut().expect("вузол щойно створено");
        node.handle(action, body, now)
    }
}

impl DurableObject for RelayCollective {
    fn new(state: State, env: Env) -> Self {
        Self {
            state,
            env,
            node: RefCell::new(None),
        }
    }

    async fn fetch(&self, mut req: Request) -> Result<Response> {
        let path = req.path();
        let Some(action) = route(req.method() == Method::Post, &path) else {
            return reply(404, b"not-found".to_vec());
        };
        if action == "node" {
            return denied(NodeDenied::Malformed);
        }
        let action = action.to_owned();
        let Some(body) = read_body(&mut req).await? else {
            return reply(413, b"too-large".to_vec());
        };
        match self.handle(&action, &body, now_unix()) {
            Ok(body) => reply(200, body),
            Err(error) => denied(error),
        }
    }
}

/// Durable Object скриньок для вступу за кодом. Один на весь Worker: номер скриньки (дві
/// перші цифри коду) має знайти той самий стан, хоч би звідки прийшов запит. Стан лише в
/// пам'яті: після вивантаження об'єкта відкриті скриньки зникають, і сторони бачать «код не
/// знайдено» (запрошувач створює новий код). У сховище нічого не пишеться.
#[durable_object]
pub struct RelayPair {
    rendezvous: RefCell<Rendezvous>,
    limiter: RefCell<PairLimiter>,
}

impl DurableObject for RelayPair {
    fn new(_state: State, _env: Env) -> Self {
        Self {
            rendezvous: RefCell::new(Rendezvous::with_limits(RendezvousLimits::worker())),
            limiter: RefCell::new(PairLimiter::default()),
        }
    }

    async fn fetch(&self, mut req: Request) -> Result<Response> {
        let path = req.path();
        let Some(action) = pair_route(req.method() == Method::Post, &path) else {
            return reply(404, b"not-found".to_vec());
        };
        let action = action.to_owned();
        let client = req.headers().get(CLIENT_HEADER)?.unwrap_or_default();
        let Some(body) = read_body_capped(&mut req, MAX_PAIR_BODY_BYTES).await? else {
            return reply(413, b"too-large".to_vec());
        };
        let now = now_unix();
        if matches!(action.as_str(), "open" | "join")
            && !self.limiter.borrow_mut().allow(&client, now)
        {
            return reply(429, b"rate-limited".to_vec());
        }
        let (status, body) = handle_request(&mut self.rendezvous.borrow_mut(), &action, &body, now);
        reply(status, body)
    }
}
