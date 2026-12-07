# EasyWAR repository instructions

See also `docs/PROJECT_CONTEXT.md` (project brief, glossary), `docs/WORKFLOW.md`
(task format, branches, checks, release) and `docs/BACKLOG.md` (priorities).

## Communication
- User-facing language: Ukrainian.
- Keep status reports short and concrete: what changed, what was verified, what remains unverified.

## Product constraints
- EasyWAR is local-first.
- Do not move operational data to cloud services by default.
- Never commit real operational XLSX/CSV/SQLite files, Signal data, credentials, tokens, secrets, or private attachments.
- External integrations must be optional and explicit.
  - Owner exception (2026-10-21): exactly two automatic service transfers are allowed without a
    per-send prompt, and nothing else is:
    1. Installation counter (`docs/MODULES_ROADMAP.md`, Q13): random persistent `account_id`,
       `device_id`, `installation_id` and the time of the last report; no names, units or data.
    2. Structure of user-built modules (`docs/MODULES_ROADMAP.md`, Q12): column roles, view and
       settings; no column names, row values or files.
  - Conditions: never operational data, Signal data, credentials, tokens, tables or personal
    data; what is sent and where is stated in the user guide and shown in the interface; the
    destination is chosen by the owner and documented; the code is added only after a separate
    owner decision and is tested with synthetic data.
  - Any other automatic transfer needs a new owner decision and an edit here.
  - Owner decision (2026-11-21): the collective file workspace may send that collective's
    names, roles, files and edit journal to a server URL the user typed on the collectives
    screen. Nothing is sent until the URL is saved. The webview CSP is not widened; the
    desktop shell calls only that URL (HTTPS, or loopback HTTP for a local check). Invite
    codes and member tokens are not part of the shared snapshot. Deploy steps:
    `server/collective-workspace/README.md`. Stated in `docs/USER_GUIDE.md`.
- Owner decision (2026-12-05), separate from the exception above: collective envelopes, including
  class D (personnel, e.g. EasyFLY pilot records), may travel through a Cloudflare relay owned by
  the owner, **only end-to-end encrypted** (the relay stores ciphertext and the minimal service
  fields of K4, never plaintext). Owner's words: «дозволяю особовий склад через Cloudflare у
  зашифрованому вигляді». The relay design, its account, sending rules and code need an approved
  spec first; details are in `docs/COLLECTIVES_PLAN.md`, section 4.
- Owner decision (2026-12-05, same day, building on the one above): the EasyWAR relay address and
  its node key fingerprint are built into the app, so users do not paste servers. The collective
  founder enables exchange with one switch («Обмін через сервер EasyWAR»); members' apps then
  enable it automatically during the member's own actions (join, package import, «Оновити
  таблицю»), and a member's reports, including class D, then travel via the relay without a
  separate member click. Before the founder enables it, a member action makes one short signed
  check that reveals only the collective/member/device fingerprints to the relay. Members can
  switch it off (remembered). The node runs in open mode `*` (any collective; the first journal
  comes from its founder); the accepted squatting/storage risks are documented in
  `docs/RELAY_CLOUDFLARE.md`. Still only end-to-end ciphertext plus the minimal K4 fields, no
  names; visible in the UI and the user guide. Owner's words: «вший це все в застосунок, щоб
  користувач не вставляв ці сервери».
- Owner decision (2026-12-05, EasyFLY → collective, spec
  `docs/superpowers/specs/2026-12-05-easyfly-update-data-design.md`): a pilot's EasyFLY data
  (ЛЛК/ПМО, ВЛК, EasyFLY checks, flight hours; never calendar marks, vacations or individual
  flights) is sent **automatically, without a per-send click, only after the member's one-time
  consent in that specific collective**. Outside a collective, or without consent there, nothing
  is sent. Recipients are the collective founder plus members the founder marks «Отримує дані
  колективу»; each gets a separate per-member envelope, never the whole-collective scope. In the
  send gate this is `OutboundPolicy::AutoAfterLocalApproval`, allowed only for the collective's
  «Оновлення EasyFLY» table (id derived from the collective) with consent held in Rust; every
  other table keeps «Доповісти» with review. The recipient's «Таблиці» pull fresh rows by
  themselves while open (part 2б) and write them into the linked folder's XLSX with a history
  copy and a journal. Part 2в (brigade chain): a collective founder (squadron commander) who has
  consent in another collective (brigade) forwards the pilot rows of the collectives he founded
  there by himself, as his own signed rows marked with the chain, while his «Таблиці» poll; the
  same one-time consent in the brigade covers it (the consent screen says so). Owner decision
  (2026-12-06, «Зміни клітинок»): the same founder also forwards the changed cells of the person
  tables in his «Таблиці» folder (rows «Графа: <column>»), written in the brigade into the column
  with the same name with a journal line; no whole files, nothing on the first snapshot, same
  consent. Still end-to-end ciphertext only. Owner's words: «таблиці самі мають
  розуміти і самі оновлюються… ніхто нікому не доповідає»; «пілот поки не доданий в колектив —
  нікому нічого не передає… додається в колектив, і в нього питають: ділитися з цим колективом
  даними».
- Owner decision (2026-12-07, collective exchange in the local network): members of a collective
  on the same local network exchange that collective's envelopes **automatically, with no switch
  and nothing to paste**. Once the profile password has been entered in «Колективи» in the current
  login session, the app keeps it in memory until logout, opens one HTTP port for the same relay
  node protocol (`/v1/relay/*` only), announces itself with a UDP broadcast beacon (port 47913)
  whose per-collective tags are HMACs under a key derived from the collective epoch key (no names,
  no collective or member fingerprints), and fetches envelopes from neighbours' nodes through the
  same verification path as the EasyWAR server. HTTP without TLS is allowed only to private and
  loopback IPv4 addresses; content stays end-to-end encrypted and signed. No port is opened and no
  beacon is sent before the password is entered or when the profile has no collectives. «LAN
  first, WAN as reserve»: while a member is nearby an envelope waits up to 3 minutes for local
  delivery before going to the EasyWAR relay, and one delivered locally is not uploaded at all.
  Stated in `docs/USER_GUIDE.md` and shown in the UI («Локальна мережа»). Two cards open the same
  screen and the same collectives (owner decision, same day: «Дві справжні картки»): «Колективи
  (WAN)» uses the local network and the EasyWAR relay; «Колективи (LAN)» uses the local network
  only, and while it is open the app makes no relay or workspace-server call (enforced in Rust by
  `office_files::ensure_collectives_wan`, not only hidden in the UI). Owner's words:
  «Користувач не робить технічні дії, все автоматично в залежності від дій»; «Вони просто є у
  колективі, дані кружляють і оновлюється самі»; «LAN спершу, WAN запасний».
- Owner decision (2026-12-07, forwarding in the local network): a member's app also keeps in its
  local node the envelopes **addressed to the whole collective** that it already holds (its own and
  those received from others), for up to 7 days after it recorded them, so a member who was not
  nearby when the author was can fetch them from any other member. Automatic, no switch, no
  separate consent (this replaces the «separate explicit consent» of
  `docs/adr/collective-store-forward.md`, point 4, for this one case; JE-19 and JE-20 are answered
  «yes» within these limits). Limits: envelopes addressed to one member (reports to the founder,
  EasyFLY data) are never forwarded, only their author serves them; the node answers only members
  on the verified journal; the forwarder is always itself a recipient, so nothing reaches a
  computer that would not have it anyway; local network only, nothing extra goes to the EasyWAR
  relay; the node's disk quota (64 MB) and the 7-day term bound it. Owner's answer to «передавати
  зміни через третього учасника, коли автора вже немає поруч?»: «Так, автоматично».
- Owner decision (2026-12-07, local network addresses): by default the app talks plain HTTP only
  to private and loopback IPv4 addresses. The collectives screen has a setting «Адреси локальної
  мережі» where the user may add up to 8 extra IPv4 ranges (`address/mask`, mask /8 to /32) for
  networks with other addressing. It needs the profile password, applies to this computer, is
  checked in Rust both on a received beacon and before a connection, and an empty list restores
  the default. No range wider than /8, so «the whole internet» cannot be added. Owner's words:
  «Стандартно залиш приватні, але десь в налаштуваннях має бути пункт де це можна змінити».
- Owner decision (2026-12-07, joining by a 6-digit code with the inviter's confirmation): a new
  member joins with a 6-digit code, in both cards, instead of the three texts passed by hand. The
  inviter presses «Запросити за кодом» and says the code; the new member types it in «Вступити в
  колектив»; the inviter then sees the name and fingerprint of whoever typed it and presses
  «Впустити» or «Відхилити» (up to 3 minutes; no answer means no). No key of the collective leaves
  the inviter's app before that confirmation. The apps run the existing pairing session (PAKE on
  the code, key confirmation, then the same invitation, request and key package inside the
  encrypted channel, then the update package with the collective's tables). No voice check of the
  control number. Owner's words: «Зроби тільки код 6-ти значний і там і там»; then «код і
  підтвердження того, хто запрошує… щоб він підтвердив, чи це саме та особа».
  - Local network (both cards): for the 10 minutes of an invitation the inviter's app opens one
    HTTP port serving `/v1/pair/*` only and broadcasts a beacon on UDP 47913 (`EWPAIR1`, the port
    and the slot number, which is the two public digits of the code; no secret digits, names or
    keys); the new member's app listens on that UDP port for a few seconds after the profile
    password is entered and contacts only inviters with its slot (it opens no HTTP port and sends
    no beacon).
  - Through the EasyWAR server («Колективи (WAN)» only, never the LAN card): the same code also
    opens a slot on the built-in EasyWAR relay (`/v1/pair/*` on the Cloudflare Worker, one Durable
    Object, slots kept in memory up to 10 minutes, messages up to 256 KiB, `open`/`join` limited
    per client address). The new member tries the local network first, then the server. The
    server sees the slot number, timing and sizes of encrypted messages, never the code, names or
    keys. The app's client for this (`PairServer::new_relay`) reaches only the built-in relay
    address under `GatePolicy.relay_accepted`; the general `PairServer::new` stays closed
    (`wan_transport_accepted` = false). The Worker needs the owner's redeploy.
  - Both commands need the profile password. The code is single-use: one attempt with a wrong code
    closes the invitation. Accepted risk: someone who guesses the code (1 in 10 000 per
    invitation) still has to be confirmed by the inviter, who sees a name and fingerprint that are
    not the person he is waiting for; a wrong guess can be used to break an invitation. The three
    texts remain as a fallback.
- Ukrainian UI only.

## Source-of-truth rule
Preserve the separation:
1. raw source
2. parsed values
3. manual corrections
4. approved record

Never silently rewrite the raw source.

## Migration rule
The legacy EasyWAR HTML/JavaScript application is a working source system. Migrate incrementally and preserve verified behavior. Do not rewrite the entire application merely to change architecture.

## Legacy HTML editing
When editing the legacy single-file application:
- create a backup first;
- generate a base64-stripped reading copy;
- inspect only bounded code fragments;
- make narrow anchored patches;
- never write the stripped copy back;
- run syntax checks on every inline script after changes;
- use synthetic test data for verification.

## Desktop target
Primary architecture:
- Tauri 2
- existing HTML/CSS/JavaScript frontend initially
- Rust application core
- SQLite with migrations
- macOS + Windows

Use Swift/macOS-specific implementation only when it is genuinely platform-specific; do not make the core macOS-only.

## Verification
Do not claim completion without tests appropriate to the changed layer.
Minimum expectations:
- JS syntax checks for legacy scripts
- unit/regression tests for parser/core changes
- database migration tests for schema changes
- build/run verification for desktop shell when toolchain is available
- no real operational data in tests

## Codex task-boundary board
- This repository uses the opt-in Codex task-boundary board in `.codex/coordination/project.yaml`.
- Before substantial writes, load the installed `codex-coordinator` skill, list active claims from the primary worktree, and publish only this task's bounded claim.
- Native Codex tasks remain the execution, messaging, and transcript authority; an explicitly requested goal Coordinator is on demand, with no heartbeat or mandatory pull-request workflow.
- Reject cross-project notices and never store transcripts, reasoning, prompts, or tool output in Coordinator state.

## Staff bridge (ADM / J4)
- The staff coordinator role is ADM; J4 Bridge is its software component. It lives in `easywar-staff/bridge/`, not in this repository, and is not part of the EasyWAR application.
- Messages routed through J4 carry only synthetic task material: never operational data, Signal data, credentials, tokens, tables or personal data from EasyWAR.
- J5 runs through the OpenAI Responses API via J4; Codex (C5.1) never acts as J5. Paid calls through J4 need a separate owner approval and stay within the owner-set monthly cap.
- A Codex run started by J4 as an independent reviewer (C5.1-R) uses the read-only sandbox, does not claim a task-boundary board slot for writing, and does not replace C3 without a separate owner decision.
- J4 does not hand tasks from J5 to Codex executors (C5.1) until the owner approves that route separately; Codex executor runs follow the task-boundary board rules above and write only to their own branch; merges stay with J3 under the staff contract.
- Do not store bridge prompts, transcripts or raw model replies in this repository.

## Dashboard module charts
A new chart kind for the module catalog touches: the builder in `BUILDERS` and the name in `chartSummary` (`src/dashboard-module-charts-core.js`), the renderer in `RENDERERS` (`src/dashboard-module-charts.js`), `VISUAL_KINDS` (`src/dashboard-module-catalog-core.js`), synthetic rows in `sampleRows` (`src/dashboard-module-catalog.js`), the Rust template in `catalog()` plus the template count in its Rust test and in `tests/dashboard-module-source.test.mjs`. `tests/dashboard-module-charts.test.mjs` also holds text contracts on import lines and CSS (no `stroke-dasharray`); update them with the code.

## 3D models
Index of all 3D model files, loaders and tests: [`docs/3D_MODELS.md`](docs/3D_MODELS.md). Read it first; do not search the whole project for models. Files live in `src/models/*.glb`, procedural munitions in `src/munition-3d.js`, the reference viewer in `src/ref-viewer.js`. Interactive 3D guides (six pages and a hub, opened by the «3D-довідники» button) live in `src/guides/`; their model credits are kept only in `src/guides/credits.js` (regenerate the section in `src/models/CREDITS.md` with `node script/guides-credits.mjs`); details are in the last section of `docs/3D_MODELS.md`.
