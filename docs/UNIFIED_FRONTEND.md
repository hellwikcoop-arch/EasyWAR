# Unified frontend (EasyWAR v3.1)

The single-file `EasyWAR_UNIFIED` HTML is a launcher that embeds two complete
branch modules as base64 `srcdoc` payloads. The desktop build ships the same
application as three same-origin pages:

| File | Source | Notes |
| --- | --- | --- |
| `src/index.html` | launcher from the unified HTML | payloads removed; iframes load `./air.html` / `./rocket.html`; Air controls aligned with the desktop toolbar |
| `src/rocket.html` | «Ракетні Війська» module | v3.1 plus the module-editor hook and scripts; tab and side-menu entry «База даних» (`#view-base`, `renderBase`, table of the «Зведена» columns as imported, hidden in `data-command="dshv"`, where the УДШВ dashboard has its own «База даних» menu item: `basePage` in `src/udshv-dashboard.js` over `workbook.raw` / `rawSheetGrid`) |
| `src/air.html` | previous desktop frontend + v3.1 Air changes | storage namespace `easywar.air::`, branch brand styles/mark, updated F-16 image; keeps «База даних» (in `data-command="pvk"` the PVK dashboard menu item «База даних» calls `openBase` → `showView('base')`), Signal, SQLite, XLSX, backup and profiles |
| `src/aircraft-viewer.html` | interactive aircraft viewer for the Air «Довідник» tab | classic (non-module) page opened in an `iframe` by `ref-wiki.js` as `aircraft-viewer.html?embed=1&a=<key>`; three r128, GLTFLoader and the meshopt decoder plus the model data live in `src/public/aircraft-3d/` (no CDN, no network); `embed` hides the aircraft row and hotkeys so the article chooses the aircraft; kept out of the phone offline cache |

Each module isolates its `localStorage` keys and IndexedDB names by prefix
(`easywar.air::`, `easywar.rocket::`), so both work side by side in one origin.

## Локальний помічник — етап 1

Панель «КОМБАТ» підключена через наявний `src/local-profiles.js` у
лаунчері; legacy HTML і iframe-модулі не потребують нових вбудованих
скриптів. Налаштування **Увімкнути локального помічника** в діалозі профілів
за замовчуванням увімкнене після входу в профіль; вимкнення діє лише протягом поточного входу. Кнопка панелі
стоїть у правому нижньому куті поверх відкритого модуля.

| Файл | Роль |
|---|---|
| `src/assistant/assistant-session-core.js` | Стан явного увімкнення для поточного входу в профіль і відхилення застарілих асинхронних результатів; без сховищ |
| `src/assistant/assistant-state-core.js` | Відповіді про фактичну версію, прив'язані модулі й уже відомий стан оновлення лише з типізованого локального стану, без шляхів |
| `src/app-update-state-core.js` | Тимчасовий знімок стану штатного оновлювача без запуску перевірки; `backup.js` публікує результати вже наявних дій |
| `src/assistant/assistant-knowledge-core.js` | Чисті компіляція й пошук уривків фіксованої локальної довідки з джерелом «файл → розділ» |
| `src/assistant/assistant-explain-core.js` | Чисте ядро режиму пояснень для ПС/РВ: дескриптор елемента → що це й на чому засновано (лише з `DATA_REFERENCE.md`) |
| `src/assistant/assistant-explain-refs-core.js` | Статичні ідентифікатори й назви елементів, на яких заснована відповідь режиму пояснень: з них (без тексту з таблиць) будується пакет пропозиції розробнику |
| `src/assistant/assistant-explain-udshv-core.js` | Те саме для УДШВ і вкладки «Наші втрати» (гілка `dshv`) |
| `src/assistant/assistant-explain.js` | DOM-контролер режиму пояснень: перехоплення кліків у capture, підсвітка, Esc, зняття при закритті; без змін файлів модулів |
| `src/assistant/assistant-rules-core.js` | Каталог постійних ID, пояснень і пропозицій; адаптер наявного `reviewData` без застосування виправлень |
| `src/assistant/assistant-context-core.js` | Вибір підтримуваного вже відкритого контексту УДШВ, ПС/РВ або «Наші втрати» |
| `src/assistant/assistant-context.js` | Читання активного розблокованого iframe лише після явної кнопки перевірки; знімок видимих власних втрат або вже відкриті байти в пам'яті |
| `src/assistant/assistant-retrieval-core.js` | Чистий толерантний пошук (BM25 з основами слів і синонімами) поверх строгого `searchKnowledge`; пакети фактів ≤3 уривків; слабкий збіг дає лише назви розділів |
| `src/assistant/assistant-dialogue-core.js` | Чистий контролер розмови: маршрутизація, контекст з останніх реплік, продовження й уточнення, типізовані кнопки дій, бюджет запиту, перевірка відповіді моделі, точна відповідь-запасний варіант |
| `src/assistant/assistant-song.js` | Контролер звуку пасхалки КОМБАТА: одна локальна пісня (`assets/favorite-song.mp3`) без відео, стани «грає / зупинено / автозапуск заблоковано / недоступна», зупинка при згортанні, очищенні й виході; мережі та сховищ немає |
| `src/assistant/assistant-draft-core.js` | Чиста логіка чернетки доповіді: дозволені модулі (ПС, РВ), очищення тексту, перевірка стану поля, рядки підтвердження; без DOM і сховищ |
| `src/assistant/assistant-draft.js` | DOM-обв'язка чернетки: читання стану `#paste`/`#autoToggle` і підстановка тексту у вкладці «Внесення доповідей» лише після підтвердження; кнопок модуля не натискає |
| `src/assistant/assistant-llm.js` | Клієнт семи Tauri-команд локальної моделі (`Channel`, скасування); без DOM і сховищ, `invoke` підміняється в тестах |
| `src/assistant/assistant-ui.js`, `assistant-ui.css` | Панель, вкладки довідки, «Онлайн», навігації й перевірки (кнопки модулів, блок «Чернетка доповіді»), тимчасова розмова на `runDialogueTurn` (кнопки дій, підказки, «КОМБАТ думає…» із зупинкою), блок «Локальна мовна модель» у налаштуванні помічника, очищення при вимкненні та завершенні сесії профілю |
| `src/assistant/kombat-persona.json`, `assistant-persona-prompt-core.js` | Характер Комбата (конфігурація без коду), системні інструкції для локальної моделі й онлайн-проксі, детермінована відповідь «хто ти / яка технологія» |
| `src/assistant/assistant-cloud.js` | Клієнт вкладки «Онлайн»: перевірка адреси (HTTPS або точний локальний `127.0.0.1:8765` у Tauri на macOS), SSE, коди помилок; токен тримає `assistant-ui.js` лише в пам'яті входу. Серверна частина — `server/kombat/` |
| `src/assistant/knowledge/index.json` | Детермінований індекс, вбудований у збірку |
| `script/assistant_index.mjs` | Генерація індексу з дозволених документів; `--check` перевіряє відповідність джерелам |

Немає нових Rust-команд, міграцій, сховища розмов чи мережевої взаємодії.
Зміна модуля скидає результат перевірки; вихід, блокування або зміна профілю
вимикають помічника й очищують розмову. Дані й уривки відображаються як
текст. Основна таблиця ПВК та Артилерія ще не мають підтримки перевірок
помічника. Поведінка, каталог правил і джерела індексу —
[ASSISTANT.md](ASSISTANT.md).

Результат відповідає знімку на момент явної перевірки. SQLite-джерело
дашборда не підтримується й не замінюється старими байтами XLSX.

## Dashboard motion (PVK, UDSHV, «Наші втрати»)

`src/dashboard-motion.css` and `src/dashboard-motion.js` are shared by the PVK and
UDSHV dashboards (and the «Наші втрати» tab inside them). The dashboards rebuild the
whole page on every filter change, so entrance animations are not attached to node
creation: `playMotion(root, viewKey)` is called at the end of `render()` and sets
`data-dash-motion="first|enter"` on the dashboard root only when the section changed
(or on first open); otherwise it removes the attribute and the page appears instantly.
All animation rules are gated by that attribute and by
`prefers-reduced-motion: no-preference`. The application toggle «Анімації»
(`html[data-motion="off"]`, defined in `air.html` / `rocket.html`) stays the global
switch: it neutralises these animations through the existing `animation-duration`
override, and `playMotion` also skips the number count-up. Do not reuse the
`data-motion` name on a dashboard root: it would match the `<html>` toggle.

Time budget: every entrance animation plus its stagger delay (`--dm-d`, capped per group
in `STAGGER_GROUPS`) must finish within 1200 ms (design system v1.1, motion rule 1).
`tests/dashboard-motion.test.mjs` computes the worst-case delay of each group and fails
when a new rule or a longer duration breaks the budget; a new rule that uses `--dm-d`
needs an entry in the test's `FAMILIES` table.

## Dashboard theme (PVK, UDSHV, «Наші втрати»)

`src/dashboard-theme.css` — шар кольорів і поверхонь поверх `pvk-dashboard.css`, `udshv-dashboard.css` і `own-losses-dashboard.css`, підключений у `air.html` і `rocket.html` після `dashboard-motion.css`. Усі правила стоять під `html:not([data-theme="light"])`, анімацій у файлі немає, а зображення — лише локальні `webp`/`svg` з папок `udshv-art` і `pvk-art` (перевіряє `tests/dashboard-theme.test.mjs`). Картки показників ПВК: `kpi(label, value, detail, tone, { icon, series, ring })` у `pvk-dashboard.js` будує `article.pvk-kpi` з плиткою `i.pvk-kpi-ic[data-ic]`, текстом `.pvk-kpi-text` і міні-графіком `svg.pvk-kpi-spark` (ряд по днях із `summary.dynamics`; числа карток рахує спільне ядро модулів `module-adapters/pvk-summary-core.js`, а ряди — `module-adapters/pvk-dynamics-core.js`, етап E2) або кільцем `.pvk-kpi-ring` (`--p` — відсоток). Структура й адаптація (container query `pvk-kpi`: графік зникає від 219px, іконка від 169px вмісту) — у `pvk-dashboard.css`, маски іконок за `data-ic` — у `dashboard-layout.css` (той самий набір `--ic-*`, що й меню; новий ключ потребує `--ic-<key>` і правила `.pvk-kpi-ic[data-ic]`), світіння — у темі. Ряди не вигадуються на фронтенді: нова картка з графіком потребує ряду в `summary.dynamics` (тест `tests/dashboard-layout.test.mjs` це перевіряє). Із лівим меню `dashboard-layout.css` тримає 6 плиток по 3, а 7–8 по 4 в ряд (7–8 в ряд лише від 2200px). Картки УДШВ (`kpiCard` в `udshv-dashboard.js`; числа й ряди карток рахує спільне ядро модулів `module-adapters/udshv-kpi-core.js`, етап E2): плитка `i.ud-kpi-ic` з наявним SVG-значком, графік `svg.ud-spark` із заливкою `.ud-spark-area`; розкладка — `grid-template-areas` у `udshv-dashboard.css` (ic / label / value / delta / spark / hint) з тими самими container query-порогами, що й ПВК. Число лишається прямим нащадком `.ud-kpi` (його шукає лічильник у `dashboard-motion.js`). Із меню 9 карток стоять по 3 в ряд, 9 в ряд — від 2400px. Палітри задано змінними `--ud-*` / `--pvk-*` та спільними `--th-*` на коренях `#udshv-dashboard-root` і `#pvk-dashboard-root`; `.ol-root` успадковує їх.

## Dashboard layout (PVK, UDSHV)

Фони сторінок: плакат роду військ лежить на `<html>` (`background-attachment: fixed`, затемнення градієнтом, `body` прозорий) лише в темній темі. ПС і ПВК — `air-background.css` (`brand-art/ps-background.webp`), РВ і УДШВ — `rocket-background.css` (`rv-` і `udshv-background.webp`; `!important` і подвійний `[data-command]` потрібні проти фонів `rocket.html`), артилерія — `artillery.css`, армійська авіація — рядок у `easywar-army-aviation-css` в `air.html` (у файл командування він не потрапляє), «Власний модуль» — `custom.css` (`neutral-background.webp`, фон «для всього іншого»; той самий малюнок у більшій роздільності — `src/guides/neutral-bg.webp` для довідника бригад), стартовий екран — `#view-start` в `index.html` (`start-background.webp`, кільце фону узгоджує `alignBackground`). Плакати — `webp` 800×450 (старт 1280×720), їх перевіряє `tests/dashboard-background.test.mjs`; новому плакату потрібен файл у `brand-art` і рядок у цьому тесті.

`src/dashboard-layout.css` (підключений у `air.html` і `rocket.html` перед `dashboard-theme.css`) від 1200px робить із `<nav>` дашборда ліву колонку сітки кореня: `grid-column: 1; grid-row: 1 / span 12`, решта блоків — у колонці 2. Проміжки між блоками задано полями, а не `gap`, щоб порожні неявні рядки сітки не додавали висоти. Іконки меню — CSS-маски за атрибутом `data-nav` кнопки (його ставлять `udshv-dashboard.js` і `pvk-dashboard.js`; ключ — ключ розділу). Новому розділу потрібен рядок `--nav-icon` у цьому файлі, інакше буде іконка за замовчуванням. Фото шапок — `udshv-art/hero-photo.webp` (десантник під куполом: права частина банера УДШВ від власника, пропорції 760:142 під висоту шапки, згасання зліва вшите в альфа-канал) і `pvk-art/hero-photo.webp`, підключені в `dashboard-theme.css` лише для темної теми. Шапка УДШВ використовує `background-size: auto 100%`, тому фото не розтягується при зміні ширини вікна; нове фото для неї печеться під те саме співвідношення сторін. Картки внизу лівого меню (`pvk-art/pilot-card.webp`, `udshv-art/badge.webp`) задані в кінці `dashboard-layout.css` через `::after` меню, лише в темній темі й лише від 1200px.

## Startup splash

A short intro covers the launcher from the first paint and then fades into it. Since
2026-12-07 it is built in code, not played from a video, and it plays the start view
the user picked on the launcher (`ew.startView`, read by `splashView()`; «Радар» by default):

- «Радар»: radar rings, the EW monogram, the easyWAR wordmark, «Обери свій рід
  військ», then the start modules (`START_CARDS`: without the hidden ССО and ВЛАСН)
  with their emblems in the same two columns, 3/3.
- «Колонки»: the logo in the centre, then a panel placed exactly over the launcher's
  `.ew-cols` rect, and the columns revealed left to right: the same grayscale photo
  (from the bottom, with a scan line), number, code in «EW Columns» and name. The
  shown columns are taken from `#view-start .ew-cols .ew-col:not([hidden])`, so a
  module hidden in the profile is not in the intro either; the rect is re-measured
  every 300 ms and on resize.

Either way the cross-fade into the launcher keeps the picture. Owner's requests:
«Інтро треба замінити на те, яке підійде під стартові модулі»; «Так інтро вже треба
під цей лаунчер робити» (the «Колонки» launcher).

| File | Role |
| --- | --- |
| `src/startup-splash-core.js` | pure timings (`SPLASH` for «Радар», `SPLASH_COLUMNS` for «Колонки», `introStage(clock, plan, count)`), module lists `SPLASH_TILES` (criss-cross rows) and `SPLASH_COLUMN_TILES` (left to right, with `columnNumber`) derived from `START_CARDS` (same code, colour, column; names = the launcher `<h3>`), `splashView()`, progress rules (tested in `tests/startup-splash.test.mjs`) |
| `src/startup-splash.js` | DOM: both intro scenes, «Завантаження…» bar, skip button; loaded as a module after `launcher-tools.js` |
| `src/startup-splash.css` | overlay and intro styles for both views, narrow-window rules (radar: emblems and codes only below 760 px; columns wrap like the launcher below 900 px), CSS failsafe that hides the overlay after 20 s even if the script never runs |

Images are the launcher's own: `brand-art/easywar-ew.svg`, `brand-art/emblems/<id>.webp`
and `brand-art/columns/<id>.webp`. No video, no network; the splash only reads the
start view and stores nothing.

`src/index.html` carries only three anchored additions: the stylesheet link, an
empty `<div class="ew-splash" id="ew-splash">` right after `<body>`, and the
module script before `</body>`. `script/import_unified_html.mjs` rewrites
`index.html`, so after an import re-apply those three lines;
`tests/startup-splash.test.mjs` fails if any of them is lost.

- «Радар» timeline (ms from the first frame): rings 150 → EW 700 → wordmark 1350 →
  subtitle 1750 → modules from 2150, 170 apart, rows criss-cross (left, right…) →
  slogan 3750 → loading bar at 4600.
- «Колонки» timeline: EW 300 → wordmark 850 → subtitle 1200 → panel 1850 → logo
  leaves 1950 → columns from 2100, 170 apart → slogan 3500 → loading bar at 4600.
- Parts get `is-in` / `is-out` classes from `introStage()`; the motion itself is CSS
  transitions.
- Adding or renaming a start module: change `HUD_CARDS` and the `<h3>` in
  `index.html`, add the name to `LABELS` in the core and the emblem and column photo
  to `EMBLEM_SRC` / `PHOTO_SRC` in `startup-splash.js`; the tests check them.
- Modules are labels only (no navigation). The loading bar holds at 90 % until the
  page and fonts are loaded.
- `prefers-reduced-motion: reduce` skips the splash; «Анімація: вимк.» stops the
  background drift and the sweep. The launcher is `inert` while it is shown.
- Change the slogan only in `SPLASH_SLOGAN`.

## Ознайомлення

Допомога — за запитом. `src/onboarding-shell.js` (тест `tests/onboarding-help.test.mjs`)
додає в шапку кожної сторінки круглу кнопку `.ew-help-trigger` («?»: у `.ew-start-tools`
лаунчера, в `.appbar-right` дашбордів, у `.appbar`, `.ws-topbar-home`, `.hx-mode` чи `header`
інших сторінок; у `.appbar` без `.appbar-right` її притискає праворуч `margin-inline-start: auto`)
і бічну панель `<dialog id="ew-help-dialog">` з кроками для цього модуля. Пропозиція
«Почати» / «Не зараз» показується лише на лаунчері й запам'ятовується ключем
`easywar.help.intro.v1:<profileId>` (у веб-збірці — `:browser`); прапорець `dismissed`
старого туру (`src/onboarding-core.js`, ключ `easywar.onboarding.v1`) теж вимикає її.
Сторінки Vite підключають `src/onboarding.js`; ангар не проходить через бандлер HTML, тому
`hangar/EasyWAR_hangar.html` вантажить сталий `onboarding-hangar.js` з кореня збірки
(`mountGalleryChrome` переносить підписи `.hx-band` під сцену, щоб вони не лягали на
вкладки й вигляд; тест `tests/gallery-chrome.test.mjs`). Кнопка easyWIKI має
`data-ew-tour="wiki"` і віддає `window.EW_GUIDES.open`.
Логіка без DOM — `src/onboarding-core.js` (тест `tests/onboarding.test.mjs`): визначення
модуля, стан у `localStorage`, демо-записи і заборона віддавати їх в експорт. Демо-картка не
пишеться в таблицю модуля. Файл `src/onboarding-style.js` (стилі турів) видалено 04.12.2026
як невикористаний; стилі довідки вбудовані в `src/onboarding-shell.js`.

## Технологічний шар стартового екрана

Поверх фону лаунчера і під картками лежить декоративний шар у стилі HUD: мережа вузлів на `<canvas>`,
радарний промінь навколо кола з тризубом, кутові скоби з годинником, промінь сканування, обвідка й
легкий нахил картки під курсором, моноширинні заголовки «Командування» / «Роди військ».

| Файл | Роль |
| --- | --- |
| `src/start-tech-core.js` | чиста логіка: кількість і рух вузлів, лінії між ними, позиція курсора, коли анімувати, текст годинника (тести — `tests/start-tech.test.mjs`) |
| `src/start-tech.js` | DOM: додає `canvas.ew-tech-field`, `.ew-hud`, `.ew-radar` (усі `aria-hidden`) і обробник `pointermove` на `.branch-cards` |
| `src/start-tech.css` | стилі шару; бірюзовий акцент `#60dde8` узято із заставки |
| `src/launcher-hud.js`, `src/launcher-hud-core.js`, `src/launcher-hud.css` | радіально-орбітальний HUD: картки модулів обабіч радара, панель захоплення, годинник, значки кнопок верхньої смуги `src/brand-art/tool-icons/{workspace,easywiki,map3d}.webp` (тести — `tests/launcher-hud.test.mjs`). Склад карток — `HUD_CARDS` (вісім записів, порядок задає номери «Колонок»; `side` — колонка радара: ліворуч ПВК, ПС, АА, праворуч АРТВ, УДШВ, РВ). Записи з `hidden: true` (ВЛАСН і ССО, рішення власника 07.12.2026) лишаються в переліку й у `hudCard()`, але стартовий екран бере `START_CARDS` (шість без схованих) для циклу радара, ряду запуску `data-hud-launch` і «Колонок»; ССО лежить у схованих `.branch-cards` без `data-hud`. `REVEAL_CARDS` (схована з `reveal: true`, зараз лише ВЛАСН) монтується в обох виглядах, але має клас `ew-start-hidden` і `inert`, доки `customCardShown({ customKnown, customCount }, othersShown)` не поверне `true`: стан відомий і в активному профілі ≥1 модуль `custom` (`list_dashboard_modules`); невідомо (браузер, до входу, помилка) — схована; якщо жодної іншої картки не видно — показана (запобіжник порожнього екрана). Лічильник перечитується на `ew-profiles-changed` (зі скиданням при зміні профілю й лічильником запитів проти гонки) і після повернення на стартовий екран (`MutationObserver` на `data-active-branch` у `body`: таблиці створюють і видаляють у самому модулі). Схована картка (`ew-module-off` або `ew-start-hidden`) не є ціллю радара, не наводиться, не відкривається подвійним кліком і не бере `Tab`; захоплену картку, яку сховано, `syncStartCards()` відпускає. Коли змінюється набір видимих карток, `syncStartCards()` шле `resize`, і `fitStart` з `index.html` переміряє масштаб `.start-box`. До 1040px (радар угорі, дві колонки під ним) колонки вирівняно за верхом, а середній ряд `#view-start` — `minmax(min-content, 1fr)`: що не вміщується навіть у масштабі, гортається, а не заходить під панелі. Правило `#view-start.hud-ready .orb-col .orb-card.ew-module-off, ….ew-start-hidden { display: none !important }` (специфічність 1,4,0) сильніше за `display: grid !important` карток у колонці (1,3,0), яке раніше перебивало `#view-start .ew-module-off` з `profile-gate.css` (1,1,0) |
| `src/launcher-columns.js`, `src/launcher-columns-core.js`, `src/launcher-columns.css` | вигляд «Колонки» (перемикач `.hud-view-seg` «Радар / Колонки» у `.hud-top-right`, вибір у `localStorage` `ew.startView`): `div.ew-cols` із кнопками `.ew-col` перед `.hud-dock`, клас `hud-view-columns` на `#view-start` ховає `.start-box`; назва, стан і прихованість читаються з карток HUD (`[data-hud]`, `MutationObserver` на `.orbital`), тож власного стану немає. Колонки будуються для `[...START_CARDS, ...REVEAL_CARDS]`; `sync()` ховає колонку, якщо картка має `ew-module-off` або `ew-start-hidden`, і згортає розгорнуту сцену схованої колонки. Шапка колонки `.ew-col-head` — лише текст, емблем немає: `.ew-col-index` (сталий номер `columnNumber(HUD_CARDS, id)` за місцем картки в переліку, не серед видимих колонок: 01–06, ВЛАСН — 07; риска під ним — `::after`), `.ew-col-code`, `.ew-col-name` (щонайбільше два рядки, `text-wrap: balance`, місце на два рядки, без трьох крапок, не дрібніше за 11px) і `.ew-col-state` (лампочка 5px — `:not(:empty)::before` кольору тексту; тони `data-tone` `bound`/`wait` ті самі, що в HUD). `sync()` ставить на `.ew-cols` змінну `--ew-col-n` (кількість видимих колонок): від неї й `--ew-col-grow` CSS рахує ширину назви й стану в найвужчій колонці ряду (`100cqw`, під `@supports`), тож перенос не стрибає, коли сусідню колонку розширено. Шрифт шапок і великих написів сцени — Oswald 500/600 під власною назвою `"EW Columns"` (`@font-face` у `launcher-columns.css` з відносними посиланнями на `src/guides/fonts/oswald-*.woff2`, змінна `--ew-display`); опис, службовий рядок і пігулки `.hud-chip` лишаються на `--hud-sans`. Фокус із клавіатури — подвійне кільце на `.ew-col:focus-visible::after` (тінь самої кнопки лежить під шаром фото й не видна). Клік розгортає `section.ew-col-stage` через `clip-path: inset()` від рамки колонки (`insetFromRect`): бліде скорочення `.ew-col-ghost`, надрядок `stageEyebrow(номер, код)` у `.ew-col-stage-code`, назва, опис, стан; стрілки кнопок — окремі `span.ew-col-arrow` з `aria-hidden` поза назвою кнопки; дії — `EW_LAUNCHER.openBranch` і клік по картці HUD (панель захоплення). До 900px колонки стають плитками: рядок сітки `#view-start` — `minmax(min-content, 1fr)`, екран гортається, під шапкою плитки — затемнення. Скільки плиток у ряду (561–900px), задає `tileRowSize(видимих)`: п'ять-шість — по три (`.ew-cols[data-tile-row="3"]`, `flex-basis: 32%`), інакше по чотири; `sync()` ставить `data-tile-row` в тому самому проході, що й `hidden` колонок, тож ряд перебудовується без стрибка. На телефоні (до 560px) — по дві. Фото — `src/brand-art/columns/<id>.webp` (1586×992, набір власника, оновлений 07.12.2026; розгорнута сцена показує саме їх, `PHOTO_SRC`). Смуги ПВК, ПС, АА, АРТВ і РВ беруть похідні `<id>-column.webp` (`COLUMN_PHOTO_SRC[id] || PHOTO_SRC[id]`): предмет зменшено навколо точки опори до розміру парашутиста УДШВ (≈400 px висоти кадру, ±10%), лінія землі на місці, небо, земля й боки добудовано з того самого кадру; генератор — `script/column_photos.py` (`python3 -I`, лише Pillow і numpy; таблиця параметрів і порядок перезапуску — у шапці скрипта). Сцена від 901px: `fillStage` ставить `stage.dataset.card`, а CSS — межі предмета `--ew-subject-l` / `--ew-subject-r` (частки ширини кадру, без тонких антен і лопатей; без рядка для картки — .38 / .62). Одна формула дає `--ew-shift` (зсув `background-position-x` праворуч, щоб між текстом ширини `--ew-measure-max` = `clamp(300px, 32vw, 520px)` і предметом лишалось `--ew-gap` 32px, але не більший за запас кадру ліворуч і за місце до правого краю мінус 24px для всього предмета до `--ew-fit-r`; без рядка — `--ew-subject-r`, в АРТВ — .802, кінець станин) і `--ew-measure` (ширина `.ew-col-body`, не вужча за 260px) для вікон 8:5 і ширших, де зсувати нікуди; головна кнопка `.ew-col-open` не переноситься (`white-space: nowrap`). Низька широка частина предмета — ліва межа `--ew-low-l` (без рядка — `--ew-subject-l`) і верх `--ew-low-top` (частка висоти кадру; 2 — немає): у ПС це крила Су-27 (.145 / .68), в АРТВ — колеса з прицілом (.59). Коли текст доходить до неї по горизонталі, `--ew-text-floor` тримає низ блоку над нею з проміжком `--ew-gap`, а `--ew-body-y0` / `--ew-body-y` (зсув `translate` блоку до й після появи) — верх не ближче 16px до краю вікна; інакше блок по центру, як і без правила. Усі змінні беруться через `var()` із запасними значеннями (центр кадру, `min(520px, 86vw)`, -46% / -50%), тож зламаний ланцюжок не розсипає сцену. Вежа ПВК сягає верху кадру, тож для неї `--ew-ghost-cap` обмежує кегль `.ew-col-ghost` місцем праворуч від ліхтаря (`clamp(96px, min(17vw, var(--ew-ghost-cap, 260px)), 260px)`; у високому вікні діє нижня межа 96px, напис тоді впритул до лінії ліхтаря, над ним лише антени; в інших картках обмеження немає). Межі розраховано на кадр 1586×992 (тест читає розмір із заголовка WebP): нове фото власника — того самого розміру, а межі `--ew-subject-*`, `--ew-fit-r` і `--ew-low-*` переміряти. Нова картка зі сценою — новий рядок `--ew-subject-*` у `launcher-columns.css`; чорно-білі кадри перелічено в `MONO_PHOTOS` (`data-mono`: тон `--accent` через `mix-blend-mode: color` усередині шару фото, суцільної заливки колонки кольором роду немає); тести — `tests/launcher-columns.test.mjs` |
| `src/launcher-radar-core.js` | чиста логіка фосфорного радара: кут променя, азимут картки, сила спалаху, детермінований рельєф і ізолінії (marching squares); тести — `tests/launcher-radar-core.test.mjs` |
| `src/start-dust-core.js`, `src/start-dust.js`, `src/start-dust.css` | шар «Пил у світлі»: `canvas.ew-dust` (z-index 1, помаранчевий промінь, серпанок та іскри, ≈30 кадрів/с) і `.ew-dust-scrim` (z-index 2, затемнення під написом easyWAR і віньєтка); обидва `aria-hidden`, без мережі; настрій узято з фону «Dust in Light» каталогу AnimatedWebs, але відео не використовується (тести — `tests/start-dust.test.mjs`) |
| `src/launcher-radar.js` | `canvas.ring-phosphor` усередині `.hud-radar`: промінь домальовує рельєф з післясвіченням і ставить картці `--ping` (0…1); без руху — статичний тьмяний рельєф, без `--ping` |

- `src/index.html` має лише два рядки: `<link>` на стилі після `startup-splash.css` і модуль після
  `launcher-tools.js`. Шар пилу додає рядок `<link>` на `start-dust.css` після `launcher-hud.css`; модуль
  `start-dust.js` імпортує `launcher-tools.js` одразу після `launcher-hud.js`. Після `script/import_unified_html.mjs` поверни їх; тест упаде, якщо рядків немає.
- Картки родів військ: емблема `src/brand-art/emblems/<id>.webp` у `.hud-ico` і фото `src/brand-art/branch-art/<id>.webp` у `span.hud-art` (`artLayer` у `launcher-hud.js`, `z-index: -1` під вмістом, картка `isolation: isolate`); обидва вирізано з макета лаунчера власника (06.12.2026).
- Центр HUD (`.hud-core`) несе монограму EW (`img.hud-mark.hud-mark-ew`, векторний `src/brand-art/easywar-ew.svg`,
  обведений із концепту логотипа власника; `easywar-trident.webp` більше не підключено) і напис `b.hud-wordmark` зі `span.hud-wordmark-easy` і `strong.hud-wordmark-war`;
  `textContent` лишається «easyWAR».
- Canvas не малює нових кадрів, коли ввімкнено «зменшити рух» або перемикач «Анімації» вимкнено
  (`html[data-motion="off"]`), вкладка прихована або відкрито модуль (`body[data-active-branch]`).
- Положення радара (центр 50% / 44%, ширина 86% емблеми) підігнано під `start-brand-art`; якщо
  емблему замінять, перевір його.

## Registration and sign-in gate

After the splash the launcher is covered by a registration wizard (no profiles
yet) or a sign-in screen (any later launch). The gate is mounted at startup under
the splash (`z-index` 4000 vs 5000), so it is already in place when the splash
ends, and the launcher stays `inert` until sign-in.

| File | Role |
| --- | --- |
| `src/profile-gate-core.js` | pure rules: form validation, module rows (`GATE_MODULES`: one row may enable several modules — «Командування військ» = `pvk` + `dshv`; `modulesForRows`, `rowChosen`), table slots per module (`slotsForModules`), retry delay, which screen to show (tested in `tests/profile-gate.test.mjs`) |
| `src/profile-gate.js` | DOM: login, three-step registration (profile → modules → tables), error screen; `html.ew-locked` + `inert` on the page; no network, no browser storage |
| `src/profile-gate.css` | gate styles; `.ew-module-off` hides unchosen module cards (selectors carry `#view-start` because `index.html` uses `!important` ids) |
| `src/local-profiles.js` | creates the gate, hides unchosen modules (`applyModules`), keeps the profile dialog; sign-out sets the splash skip flag and reloads |
| `src/startup-splash-core.js` | `requestSplashSkip` / `consumeSplashSkip`: one-shot `sessionStorage` flag so sign-out does not replay the intro |

- Module cards and tiles are found by the selectors in `GATE_MODULES` (`cards`
  and `tiles`, one per module of the row); `tests/profile-gate.test.mjs` fails if
  one disappears from `index.html`, so re-check it after
  `script/import_unified_html.mjs`. The splash modules (`startup-splash-core.js`)
  are the eight launcher cards (`HUD_CARDS`).
- «Армійська авіація» (`army`): the launcher card `[data-branch="army"]` opens
  `src/air.html?module=army` in `#frame-army`. The Air Force page sets
  `html[data-module="army"]` from that query (`easywar-command-mode` script), takes
  the green accent tokens from `<style id="easywar-army-aviation-css">`, keeps its
  own storage namespace `easywar.army::` (prefs, theme, IndexedDB cache) and, in
  `<script id="easywar-army-aviation-mode">`, sets the window title, the brand
  caption and the emblem (copied at runtime from the launcher card, so it is not
  embedded twice). Profile slot `army` (`local-profiles-core.js` `PROFILE_BRANCHES`,
  Rust `Branch::Army`, base table `BaseTable::Army` = the Air Force base workbook),
  module catalog branch `army` (`branchFromLocation` reads `?module=army` on
  `air.html` only). `script/build_standalone.mjs` strips the army style, script and
  probe from the command-mode (ПВК) file. In army mode that head script also defines
  `window.__EW_ARMY_ART` (`card`, `kpi`, `chart`, `db`: Mi-8 photos supplied by the owner on
  2026-10-30, graded dark green; `poster`: «Army Aviation»); the page uses it instead of the jet
  photos (`kc-photo`, `kh-jet`, `a2-hc`, `dh-jet`) and `AF_LOGO`, takes green `--bg`/`--surface`
  tokens, opens the 3D map as `map.html?embed=1&module=army` (green `--bg`/`--grid` in `map.css`), and switches «Дашборд ПС»,
  the blue KPI tone (`CC.blue`, `KCOL`) and the side-menu capsule to green. The test budget of that file was raised
  from 5 MB to 10 MB on the owner's decision (2026-10-30); it is ≈5 MB now.
- «Власний модуль» (`custom`): a launcher card `[data-branch="custom"]` (on the
  start screen only while the active profile has ≥1 `custom` module: `customCardShown`
  in `launcher-hud-core.js`, see the `launcher-hud.js` row; folding it into easyBASE is
  `docs/BACKLOG.md` P2-32, and the modular easyBASE dashboard it would fold into exists since
  P2-33, P4: `src/workspace/easybase/easybase-dashboard*.js`) opens
  `src/custom.html` in `#frame-custom` (`MODULE_SRC`, `BRANCH_TITLE`, Vite input
  `custom`). The page (`custom.css` tokens with a teal accent, `custom-app.js`
  for the shared theme switch and the hint) has only an app bar with the
  «Каталог модулів» button and a `#view-dash` host with `[data-ewmc-slot]`, so
  `dashboard-module-catalog.js` works there unchanged with branch `custom`
  (`branchFromLocation`, `BRANCH_LABELS`; colour in `public/module-styles.css`).
  Rust accepts `custom` in `dashboard_modules.branch` (migration 0021) and
  `lib.rs::dashboard_branch` maps it to no profile table slot, so XLSX-linked
  sources are refused for it.
- Outside Tauri (plain browser, `npm run dev`) there is no profile backend, so no
  gate is shown.
- The gate is a UI barrier plus the Rust unlock check of data commands, not
  protection against file tampering; see `docs/DATABASE.md` (Local profiles).

## easyWIKI (ангар, гараж, БпАК і довідник бригад)

Кнопка «easyWIKI» на головному екрані відкриває хаб у накладці поверх лаунчера. Картки техніки ведуть в `hangar/EasyWAR_hangar.html` (ангар, гараж, «Ворог»). БпАК і довідник бригад лишаються сторінками `src/guides`. Legacy HTML (`index.html`, `air.html`, `rocket.html`) для хаба не змінювався; вкладка «Довідник» у модулях відкриває той самий ангар для зіставлених статей (`src/ref-wiki.js`, `src/hangar-catalog-core.js`). Опис — в `docs/3D_MODELS.md` і `docs/USER_GUIDE.md`.

| Файл | Роль |
| --- | --- |
| `src/guides-launcher.js`, `src/guides-launcher.css` | кнопка (`prepend` у `.appbar-right`; імпорт останній у `launcher-tools.js`, тож кнопка стоїть крайньою ліворуч) і накладка з `<iframe>` на `guides/index.html`; «Закрити» та `Esc` ставлять `about:blank`, щоб WebGL-сцена не лишалась у пам'яті |
| `src/guides/index.html`, `hub.js`, `hub.css` | хаб (логотип `easywiki-wordmark.svg` і значок `hub-thumbs/icon-easywiki.webp`, банери `hub-thumbs/banner-*.webp`, значки ангара й гаража `hub-thumbs/icon-{hangar,garage}.webp` біля назв карток, фон `hub-bg.webp` під затемненням): картки ангара й гаража (`src/hangar-catalog-core.js`), БпАК і бригади; посилання «До EasyWAR» видиме лише тоді, коли хаб відкрито не в накладці |
| `hangar/EasyWAR_hangar.html`, `hangar/models/` | офлайн-ангар. В інсталятор не входить: `script/build_easywiki.mjs` (`npm run build:easywiki`) пакує сторінку, `models/g_*.js`, контури `cards/*.webp`, `aircraft-3d/ka52.glb`, `CREDITS.md` і самодостатній `onboarding-hangar.js` у `dist-easywiki/EasyWAR-easyWIKI-<версія>.zip` з маніфестом `easywiki.json` (розмір і SHA-256 кожного файла); CI додає zip до випуску. Плагін `easywar-hangar-static` віддає файли у `vite` dev, а в `dist/hangar` копіює лише з `EASYWAR_EMBED_EASYWIKI=1` (браузерна перевірка збірки) |
| `src/easywiki-core.js`, `src/easywiki-runtime.js` | чиста логіка пакета (ім'я файла, адреса завантаження, маніфест, стан для панелі) і міст до команд `get_easywiki_status` / `install_easywiki_package` / `remove_easywiki_package` (`src-tauri/src/easywiki.rs`: вибір zip у нативному діалозі, перевірка маніфесту, розпакування в `<app_local_data>/easywiki`). Панель «пакет не встановлено» рендерить `renderPackagePanel` у хабі (`#package`) і на місці кадру статті в `ref-wiki.js`; поза застосунком стан `null`, і посилання ведуть у `hangar/` поруч. Встановлений пакет вікно відкриває за власною схемою `easywiki://localhost/…` (на Windows `http://easywiki.localhost/…`): `register_uri_scheme_protocol` у `lib.rs` віддає лише файли, дозволені маніфестом (`easywiki::resolve_request`), зі своїм CSP без мережі; `frame-src` головного CSP у `tauri.conf.json` містить цю схему (рішення власника 04.12.2026), `desktop_shell::is_app_url` лишає її у вікні |
| `src/guides/<id>/` | БпАК (`uav`) входить у збірку. `rvia`, `ppo`, `ground-forces`, `aviation`, `enemy-ground` у збірку не входять |
| `src/guides/credits.js` | авторство моделей БпАК і вихідних сторінок; від нього залежать підписи сцен і `src/models/CREDITS.md` |
| `src/guides/guide-kit.js`, `room-env.js`, `base.css`, `fonts/` | спільне: читання GLB, годинник, заплатка відбиттів three, копія `RoomEnvironment` із three r160 (MIT), базові стилі, локальні шрифти woff2 (SIL OFL, тексти ліцензій у `fonts/licenses`) |

- `base.css` лише задає запасні значення: селектори `html`, `body`, `:root`, `img` у ньому обгорнуті в `:where()` (нульова специфічність), бо збірка Vite може віддати його після стилів сторінки, а фон і колір тексту задає сама сторінка (`hub.css`, `<id>/style.css`, `brigades/style.css`). Новий довідник має сам задати `background` і `color` для `body`; це перевіряє `tests/guides-base-css.test.mjs`.
- `vite.config.js` має входи `guides` (хаб), `guides-brigades` і `guides-uav`. Старі каталоги техніки входами не є, тож їхні `.glb` у `dist` не потрапляють. Авторство вихідних моделей як і раніше звіряє `tests/guides.test.mjs` із `script/guides-credits.mjs`.
- Кеш переглядача для телефона (`viewerServiceWorker`) не бере сторінок `guides*`, `.woff2` і каталогу `hangar/` (близько 270 МБ).
- Мережі немає: three із npm, шрифти й ландшафт лежать у збірці, на сторінках довідників немає `eval`, `new Function` і вбудованих скриптів (перевіряє `tests/guides.test.mjs`).
- CSP у `tauri.conf.json` не змінювали (вона `null`). Якщо її колись посилять, довідникам, імовірно, знадобляться `'wasm-unsafe-eval'` (декодер meshopt — WASM), `blob:` для текстур із GLB і `font-src 'self'`; з посиленою CSP довідники не перевіряли.
- Довідники налаштовано під three r160, а проєкт на r186. Різницю гасять `room-env.js` і заплатка `LEGACY_REFLECTIONS` у `guide-kit.js`; тест «вигляд, затверджений на three r160» падає, коли відповідний шматок шейдера three змінюється, — це сигнал переглянути `guide-kit.js`.

## Робоче середовище (розділи «Офіс» і «Обстановка»)

Кнопка «Робоче середовище» на головному екрані відкриває модуль `workspace` у накладці поверх лаунчера, так само як 3D-довідники; legacy HTML не змінювався. Модуль — окремі сторінки збірки `workspace/index.html` (оболонка з розділом «Офіс» і картками EasyGreen, EasyDoc, EasySlide, розділом «Обстановка» з карткою «Погода», розділом «Дані» з карткою easyBASE — репозиторій таблиць користувача в його теці, з 2026-12-06 окремий застосунок `easybase/app.js` в iframe головного вікна замість вкладки «Таблиці» (`tables.js`; з 2026-12-08 вкладка «Дашборд» — модулі easyBASE, окремий чанк `easybase/easybase-dashboard.js`, а давній дашборд теки `tables-dashboard.js` (до P9 файл лишається, вкладка його не імпортує) — з діаграмами ядра «Мого дашборда» блоком «Зв'язки між таблицями» (`tables-links-core.js`) і блоком «Типи повітряних суден» (`tables-aircraft-core.js`, силуети `src/brand-art/aircraft/*.png`, плакат шапки `src/brand-art/tables-hero.webp`; картка запису блоками за шапкою форми — `fieldBlocks`/`markFieldIds`/`recordSummary` у `tables-core.js`, таблиця форми «Бази даних» — `formTableModel` у `tables-dashboard-core.js`; вигляд «Особи» — картки осіб `tables-people.js` з моделлю `tables-people-core.js`); плитки теки на самому «Моєму дашборді» — чанк `tables-mine.js`, перехід до easyBASE — повідомлення `easywar-workspace-open-tables` головному екрану й адреса `?tab=tables&mode=dash&folder=…`, команди `table_repo_*`/`excel_form_*`/`doc_table_*`, файли змінюються на місці з копією в `<назва>.easywar-history`) — та вкладками «Бібліотека» (зашифроване сховище документів у базі) і «Файли» (кнопку вкладки сховано з 2026-12-04 атрибутом `hidden`, код і сховище лишаються) — сховище файлів будь-якого типу в теці на диску, зашифрованих ключем бібліотеки, з окремим розділом «Таблиці дашбордів»: таблиці, які дашборди читають і записують у тому самому зашифрованому сховищі замість файла на диску, прив'язка `ewstore:<id>:<назва>` у `local_profile_tables.path`) і `workspace/app.html?app=<id>` (сторінка одного застосунку в `<iframe>` оболонки). Контракт підключення застосунку, команди відкриття й збереження файлів і перелік файлів — у [WORKSPACE.md](WORKSPACE.md).

- easyBASE у браузері без Tauri перевіряють макет команд і смок зі скіла `run-easywar` (`.claude/skills/run-easywar/easybase-mock.mjs`, `easybase-smoke.mjs`, `driver.mjs --init`; розділ «easyBASE in the browser» у його SKILL.md). У збірку вони не входять: `tests/easybase-boundaries.test.mjs` перевіряє, що жоден файл `src/**` їх не згадує.
- `src/workspace-launcher.js` імпортується в `launcher-tools.js` після `guides-launcher.js`, тож кнопка стоїть крайньою ліворуч; перед закриттям накладки питає `EW_WORKSPACE.requestClose()` (незбережені зміни).
- Код застосунку — `src/workspace/<id>/app.js` з `mount(container, host)`; оболонка знаходить його через `import.meta.glob`, без змін у самій оболонці. Поки файлу немає, картка відкриває заглушку «у розробці».
- Підключено EasyGreen: `src/workspace/easygreen/app.js` → `mountEasyGreen` (`easygreen-panel.js`), веб-збірка GridCraft — у `src/public/workspace/easygreen/app/`. Подробиці — [EASYGREEN.md](EASYGREEN.md).
- Підключено «Погоду»: `src/workspace/weather/app.js` (логіка — `weather-core.js`); мережа лише через Rust-команди `weather_online_*`, вимкнена за замовчуванням. Подробиці — [WORKSPACE.md](WORKSPACE.md), розділ «Обстановка: Погода».
- Головна сторінка оболонки має вкладки «Розділи» і «Бібліотека» (`#ws-tabs`, шаблон WAI-ARIA tabs); у вікні редактора їх немає. Вкладка «Бібліотека» — `src/workspace/library.js` (DOM лише через `createElement`/`textContent`) і чиста логіка `library-ui-core.js`; код підвантажується динамічним `import('./library.js')` лише в настільному режимі й збирається в окремий чанк `assets/workspace-library-*.js` (спільний `jszip` — окремо), який офлайн-кеш телефона не бере. Вкладка слухає події Rust `library-state` і `office-editor-closed` через `listenTauriEvent` (`workspace-host.js`) і перечитує список при поверненні фокуса в головне вікно. Подробиці — розділ «Бібліотека» в [WORKSPACE.md](WORKSPACE.md).
- Чисті ядра даних easyBASE (етап P2, до інтерфейсу ще не під'єднані): `src/workspace/tables-label-core.js` — назва графи чи аркуша без грифа (`cleanLabel`) і ключі `columnKey`/`tableKey`, через нього тепер і `moduleTitle` у `tables-people-core.js`; `src/workspace/easybase/easybase-text-core.js` — дати, числа, години, звання, клас, типи ПС, ЛЛК і стрибки з клітинок; `src/workspace/easybase/easybase-roles-core.js` — реєстр ролей граф зі станами й рішеннями користувача; `src/workspace/easybase/easybase-data-core.js` — `buildDataset`: набір даних прототипу (підрозділи, таблиці, файли, графи, посади, особи, Ф-21, зв'язки, пальне, журнал, період, прогалини) з відповідей читача; `src/workspace/easybase/easybase-load.js` — `loadFolder`/`stale`/`changedFiles`: читання теки через `tablesApi` і наявний `loadDashboardBooks` (не `*-core.js`: викликає команди, але лише читає). Подробиці — [WORKSPACE.md](WORKSPACE.md), абзаци «Дані easyBASE: підписи, текст клітинок, ролі граф» і «Дані easyBASE: набір даних і читання теки».
- Чисте ядро easyBASE (етап P3, частина 1, до інтерфейсу ще не під'єднане): `src/workspace/easybase/easybase-format-core.js` — запис чисел із нерозривним пробілом між розрядами, годин «Г:ХХ», дат, діапазонів, відсотків зі знаком і відмінків, дати рядками «рррр-мм-дд»; `src/workspace/easybase/easybase-catalog-core.js` — 45 модулів дашборда (таблиці — за видом форми з читача), доступність із причиною «файл» (ГКП, E1 з назвою справжнього `.doc`) чи «стовпці» і картки каталогу `catalogFor` з прев'ю `{ kind, variant }`. Подробиці — [WORKSPACE.md](WORKSPACE.md), абзац «Ядро easyBASE: запис чисел і каталог модулів».
- Чисте ядро easyBASE (етап P3, частина 2, до інтерфейсу ще не під'єднане): `src/workspace/easybase/easybase-state-core.js` — стан дашборда теки й переходи з прототипу (`createStateCore(dataset, { today })`: модулі, розміри, вигляд, частини, налаштування, період, фільтри, зв'язки, додані й приховані графи з `dependents`, карусель; відмова — `notice`), типовий розклад `defaultLayout(today)`; `src/workspace/easybase/easybase-doc-core.js` — документ теки `tables.easybase.<id>` у даних профілю: запис, терпиме читання з межами, рішення для таблиць, яких немає в теці, і «Забути». Подробиці — [WORKSPACE.md](WORKSPACE.md), абзац «Ядро easyBASE: стан дашборда і документ теки».
- Чисте ядро easyBASE (етап P3, частини 3 і 4, до інтерфейсу ще не під'єднане): `src/workspace/easybase/easybase-views-core.js` — `createEasybaseCore(dataset, { today })`: види всіх 45 модулів каталогу (`VIEW_MODULES`; модулі ГКП і чотири модулі з доданими графами беруть рядки з `dataset.moduleRows` набору даних P2) (`viewFor` → `{ status, view, meta }` з періодом, фільтрами, пропозицією зв'язку, частиною даних і помилкою читання файла) і звіти вкладок (`filesReport`, `filePreview`, `columnsReport`, `peopleList`, `head`, `menuFor`, `bannerSources`, `unitOptions`). Межі коду `src/workspace/easybase/**` (без мережі, сховищ браузера, розмітки рядком, «зараз» у ядрах, пунктирів, текстів прототипу й вигаданих прізвищ) перевіряє `tests/easybase-boundaries.test.mjs`, форму кожного виду — `tests/easybase-view-contract.test.mjs`. Подробиці — [WORKSPACE.md](WORKSPACE.md), абзац «Ядро easyBASE: види модулів і звіти».
- Дашборд easyBASE (етап P4, частина 3): `src/workspace/easybase/easybase-dashboard.js` (DOM, `mountEasybaseDashboard` → `{ refresh, setView, checkStale, dispose, leave, isDirty, editing }`; останні три — конструктор P5) і `easybase-dashboard-core.js` (чисті помічники: карта «Мого дашборда», сітка, значки, меню «⋯», пошук каталогу, застарілі модулі); знак бригади — `easybase-emblem.js`, банер і «Льотний склад» — `easybase-hero.js` (перенесено з `tables-dashboard.js` без змін). `tables.js` монтує його замість `tables-dashboard.js`, вкладки теки — `role="tablist"` зі стрілками, Home і End; `workspace.js` ставить `data-app` на `#ws-app`, і `workspace.css` ховає шапку оболонки для easyBASE. Подробиці — [WORKSPACE.md](WORKSPACE.md), абзац «Дашборд easyBASE (етап P4, частина 3)».
- Конструктор дашборда easyBASE (етап P5, частина 1): чисте ядро `src/workspace/easybase/easybase-edit-core.js` (знімок і «змінено» з накладками стовпців, «Не приймати», «Повернути типовий дашборд», крок «←» «→», місце модуля на сітці `dropSlot`, самопрокрутка `edgeScroll`, тексти прототипу) і режим `.ws-easybase[data-mode="edit"]` у `easybase-dashboard.js`; `tables.js` і `easybase/app.js` перед зміною вкладки, теки й «← Розділи» викликають `leave()` («Прийняти зміни?»). Частина 2: форми персоналізації й редактор каруселі на картці в конструкторі (`personalForm`, `slideEditor` у `easybase-dashboard.js`, помічники в `easybase-dashboard-core.js`); `mount()` easyBASE віддає `beforeClose`, і оболонка (`workspace.js`, `requestCloseApp`) при закритті з неприйнятим питає діалогом застосунку замість своєї смуги. Подробиці — `docs/WORKSPACE.md`.
- Вкладки, стовпці й зв'язки easyBASE (етап P6): «Файли» — `easybase-files-core.js` / `easybase-files.js` (плитки E1/E2, «Використовують модулі», панель «Стовпці» над редактором запису в `tables.js`); каталог «За стовпцями», «Видалити стовпець…» і «Додати стовпці…» — `easybase-columns-core.js` / `easybase-columns.js`; смуга «Зв’язати» на картках пального, діалог номерів частин і шторка «Зв’язки таблиць» з картки «Зв’язки» — `easybase-links-core.js` / `easybase-links.js`. Усі рішення — лише в документі теки, файл користувача не змінюється. Подробиці — [WORKSPACE.md](WORKSPACE.md), абзаци етапу P6.

### EasyDoc (прототип)

Редактор документів на основі WordCraft (MIT OR Apache-2.0, github.com/storytold/wordcraft), зібраний у WASM. Прототип, злитий у `main` разом з рештою «Офісу».

| Файл | Роль |
| --- | --- |
| `src/workspace/easydoc/app.js` | `mount(container, host)` за контрактом [WORKSPACE.md](WORKSPACE.md): вкладає `<iframe>` на `host.resolve('workspace/easydoc/index.html')` і ставить `window.__easydocHost` — місток для сторінки редактора |
| `src/workspace/easydoc/easydoc-bridge-core.js` | чиста логіка містка: `openDocument` → `host.openFile`, `saveDocument(ім'я, байти)` → `host.saveFile` (та сама назва) або `host.saveFileAs` (нова назва, експорт у PDF), `setDirty` → `host.setDirty`; номери файлів лишаються тут |
| `src/public/workspace/easydoc/index.html`, `easydoc-host.js` | сторінка редактора: `canvas#wordcraft_canvas`, `wordcraft-web.js` і `wordcraft-web_bg.wasm` (≈ 52 МБ) без бандлера Vite; `easydoc-host.js` бере місток із батьківського вікна, а без оболонки редактор працює з браузерним вибором і завантаженням файлів |
| `src/public/workspace/easydoc/licenses/` | ліцензії WordCraft і шрифтів (MIT, Apache-2.0, NOTICE, SIL OFL) |
| `script/build_easydoc.sh`, `script/easydoc/wordcraft-web.patch` | збірка з розпакованого `wordcraft-main`: копія в тимчасову теку, наша правка веб-оболонки, `cargo build --target wasm32-unknown-unknown`, `wasm-bindgen --target web` |

- Наша правка WordCraft лише в `apps/wordcraft-web`: модуль `easywar_host.rs`; `open_async` (документи) і `download` ідуть через місток, `on_dirty` передає позначку змін, власне браузерне «Залишити сторінку?» вимкнене, коли є місток; мова інтерфейсу завжди `uk`.
- Мережі під час роботи немає (`tests/easydoc.test.mjs`). У самому WordCraft лишаються посилання «Discord», «Поділитися» та вкладка Zotero (лише локальний 127.0.0.1); без натискання вони нічого не роблять.

## Desktop behaviour

- **Tauri IPC in the iframe.** Tauri injects its bridge only into the top-level
  document. `air.html` starts with `easywar-desktop-frame-bridge`, which reuses
  the launcher's `__TAURI_INTERNALS__`.
- **Downloads** (`<a download>`: XLSX, CSV, zones JSON) are saved to the user's
  Downloads folder with a unique name; a native message shows the saved path.
- **External links** (Signal contact, DiMap) open in the system browser; the
  application window never navigates away from the local pages.
- **`confirm()` / `alert()` on macOS.** WKWebView shows no JavaScript panels by
  default, so `src-tauri/src/desktop_shell.rs` adds native NSAlert panels.
  Windows (WebView2) shows its own dialogs.

## Module editor («Оформлення»)

`src/public/map-hexbin.js` (pure logic, `tests/map-hexbin.test.mjs`) is a classic
script loaded right after `map-3d-bridge.js` in both `air.html` and `rocket.html`; it
exposes `globalThis.EWHexbin` for the «Щільність» layer of the 2D map (`drawMap`, under
the markers, off by default, preference `aviahub.hex`). The standalone build inlines it
like the other public classic scripts.

`src/public/module-editor-core.js` (pure logic, unit-tested) and
`src/public/module-editor.js` (UI and runtime) are loaded as classic scripts at
the end of both modules. The dashboard code of each module lives in a closure,
so `script/module-editor-hook.js` is inserted inside it, right before
`window.__DASH = …`. The hook exposes the reference maps (`EMBK`, `MUN_INFO`,
`CARRIERS`, …), the table rows, a re-render callback, and lets the editor
extend `munKey` / `carrierKey` for custom weapons.

Settings are stored per module in IndexedDB (namespaced by the module's storage
shim) and exported and imported as JSON. Imported files are sanitized: only
`data:image/*` images, `#hex` colors and `p-*` block ids are accepted, and texts
are inserted as text nodes only.

### Public units and weapons, owner-only rest

Since 2026-12-06 (owner decision) the header has no **Підрозділи й озброєння**
button: `mountButton` adds the **Оформлення** button only after the owner unlocks
and removes it on lock. The `units` and `weapons` tabs (`PUBLIC_TABS`) stay open
without the password through `EWModuleEditor.open`, which no page calls now. Entries carry `owner: true` when the owner
made them; others see those read-only. An entry added by someone else never
replaces a built-in one: a unit logo is applied only where the module has no
built-in emblem, and `resolveWeapon` tries the owner's entries, then the
module's built-in keys, then the rest. Settings from config version 1, when the
editor was owner-only, are treated as the owner's. Importing a file (owner-only)
keeps the units and weapons added on that computer unless the file has the same
name.

The other tabs (images, texts, colours, blocks, file) need the owner password.
A hidden trigger opens a password prompt;
the password is checked with PBKDF2-SHA256 (600 000 iterations, WebCrypto)
against `src/public/module-editor-access.js`, which holds only the salt and hash.
Change the password with `node script/set_editor_password.mjs` and rebuild —
older builds keep accepting the old password. Five wrong attempts pause input for
60 s. Unlocking lasts until the module reloads; the button then reads
**Оформлення** and **Заблокувати** returns it to the public mode.

This protects the in-app UI; it is not a boundary against someone who can modify
the installed application files or the local IndexedDB on that computer.

## Manual entry («Довільне внесення»)

The «Внесення доповідей» tab of `air.html` and `rocket.html` has a second way to
add rows next to «Зі звіту»: a form whose fields are the columns of the open
table (header + Excel column letter next to each field; Rocket Forces also gets
«Підрозділ (від кого машина)» and «Вогнева бригада» when the table has them).

| File | Role |
| --- | --- |
| `src/manual-entry-core.js` | pure rules, no DOM: fields by table columns (`manualFields`), cleaning and normalising values (time, count, target numbers, crew, DPI/MGRS), `analyzeDraft` (errors / warnings / empty columns), `previewCells`, suggestions; takes `AVCORE` as an argument (tested in `tests/manual-entry.test.mjs` against the real CORE of both pages) |
| `src/manual-entry.js` | DOM: mode switch, form, preview row, duplicate confirmation; loaded as a module at the end of both pages |
| `src/manual-entry.css` | only what the pages lack (mode switch, column badge, field errors, preview row); everything else reuses `.panel .grid .f .chips .btn .notice .dupnote` |

- **The write path is the page's own.** The only legacy edits are in each page's
  `addSelected(fromAuto, explicit)` (four one-line changes: an optional list of
  records that replaces the parsed report, and no clearing of the report text or
  focus change when it is given) and one `<script type="module">` tag. The form
  calls `window.__AV.addSelected(false, [record])`, so № and «Місяць», the
  `appendRows` self-check, the duplicate rule, the session list, undo and the
  write-through-handle behaviour are exactly those of the report path.
- **Safety check.** The module checks `addSelected.length >= 2` and offers manual
  entry only then: an unpatched page would add the parsed report instead of the form.
- **Mode.** The report section and the results panel get `ew-report-only` and are
  hidden by `#view-entry.ew-manual-on`; `#sessionWrap` (list and undo) stays.
  The choice is kept in `localStorage` (`ew.entry.mode.air|rocket`, under the
  module's own storage prefix); the draft is never stored. Ctrl/⌘+Enter is
  intercepted on `window` in the capture phase so the page's own handler cannot
  add a pending parsed report. A Signal review forces «Зі звіту».
- **Re-importing `rocket.html`** (`script/import_unified_html.mjs`) removes both
  edits like it removes the other module tags; `tests/manual-entry-pages.test.mjs`
  fails until they are applied again. Keep new fields in sync with `FIELD_ORDER` of
  the page's CORE: the form only shows columns that exist in the open table.

## Каталог стовпців, плиток і блоків (крок 1: формат)

`src/catalog-core.js` — чисте ядро (без DOM, мережі, сховищ, `eval`) для майбутнього
конструктора таблиць: розбирає й перевіряє JSON-каталог (`parseCatalogText`,
`validateCatalog`), повертає глибоко заморожену копію або список помилок зі шляхами.
Каталог описує і вкладки лівого меню виду (`nav`: перша — незмінний «Дашборд», решта з вільними
підписами), а `deriveTable` рахує, які стовпці потрібні обраним модулям дашборда: нова таблиця
отримує порядок виду, наявна зберігає порядок користувача, стовпці з даними не зникають.
`validateTableSchema` перевіряє схему таблиці `easywar.table` (порядок і заголовки, обрані із
запропонованих): дашборд читатиме таблицю за нею, а не за позицією стовпця. Усе, що збирає
користувач, належить його профілю й лежатиме в його базі.
Формат, обмеження й приклад — у [CATALOG.md](CATALOG.md); `tests/catalog-core.test.mjs`
бере приклад саме з цього документа, тож приклад і валідатор не розходяться.
Наступні кроки (конструктор порожньої таблиці, динамічні блоки в «Розташування блоків») —
у розділі «Дорожня карта» того ж документа й у `BACKLOG.md`.

## Каталог (крок 2: картки ПС як описи)

Шість карток блоку «Основні показники» модуля ПС (`src/air.html`) тепер описано як вбудований
каталог `src/catalogs/ps-builtin.js` (шар `builtin`), а підрахунок винесено в чисте ядро
`src/tiles-core.js` (`computeTile`/`computeTiles`, без DOM/мережі/сховищ/годинника/динамічного коду;
семантику див. у [CATALOG.md](CATALOG.md)). Перехідник `src/ps-kpi.js` (`window.PSKpi.buildCards`)
зводить рядки парсера до записів за id стовпців, обирає базу порівняння (попередній період / половини)
і повертає конфіги для наявного `kpiCard`. У `air.html` блок складання карток у `renderAll` замінено
на виклик `window.PSKpi.buildCards(...).map(kpiCard)` зі **старим кодом як запасним шляхом** у гілці
`else`; шапку й ефективність (`el.kpiEff`, `kh`) не змінено. Підключення — `<script type="module"
src="./ps-kpi.js">` перед `sqlite-dashboard-source.js`. Вигляд карток не змінився: «до/після» на
9 сценаріях дають піксельно ідентичні знімки (перевірено скілом `run-easywar`). Тести —
`tests/tiles-core.test.mjs` (ядро) і `tests/ps-kpi.test.mjs` (каталог + перехідник проти еталону
старого коду сторінки на випадкових наборах). Картки РВіА (`rocket.html`) — E2, дозволено 2026-10-29: числа шести карток блоку «Основні показники»
(підсумок `agg`, ефективність, ряди міні-графіків, зміна до попереднього періоду або друга половина
проти першої, «макс. за добу», «мін. за місяць», частки) тепер рахує чисте ядро
`src/module-adapters/rv-kpi-core.js` (формули перенесено дослівно). `rocket.html` — класичний
inline-скрипт і не імпортує модулі, тому перехідник `src/rv-kpi.js` (`<script type="module"
src="./rv-kpi.js">` перед `udshv-dashboard.js`) кладе ядро в `window.RVKpiCore` і подає подію
`rvkpi:ready`; функції сторінки `agg`, `eff`, `kpiSeries`, `rocketOutcome`, `inc` лишились, але
звертаються до ядра, щоб інші розділи (ефективність, підрозділи, цілі) рахували так само. Якщо
таблицю відкрито раніше, ніж завантажився модуль (автономний файл із вбудованою таблицею), дашборд
`renderAll` нічого не малює й домальовується на `rvkpi:ready`. Підписи, форматування чисел
(`N0`/`N1`), `kpiCard` і `axisLabels` лишились на сторінці. Автономна збірка
(`script/build_standalone.mjs`) вбудовує модулі як є, окремих змін не потрібно. Тести —
`tests/module-adapter-rv.test.mjs` (еталон «до» дослівно, 500 випадкових наборів, ручні значення,
реєстр, перехідник) і `tests/rocket-kpi.test.mjs` (справжній код `renderAll` з ядром).

## Rocket Forces reference styling

`src/public/rocket-refs.js` (built by `script/rocket-refs/build.py` from
`template.js` and the images in `script/rocket-refs/img/`, cut from the
September 2026 mockups) adds target-type photos, the M30A1 / M31A1 / ATACMS / M26
banners, a unified KPI card layout, and munition/target details to the selected-
group strip. It only decorates the rendered DOM and module maps via the editor
hook; the v3.1 source stays unchanged, and every image can be replaced in the
editor.

## Емблеми підрозділів і значки боєприпасів

- `src/unit-emblems-core.js` (чиста логіка, тест `tests/unit-emblem-names.test.mjs`): `emblemFile(name)` зіставляє назву підрозділу з
  одним із файлів `src/unit-art/` (шаблони `PATTERNS` і загальний номер + тип `одшбр/ошп/оабр/реабр/омбр/оєбр`)); невідомий підрозділ з позначкою «ССО» у назві отримує загальний знак `sso-generic`.
- `src/unit-emblems.js`: `emblemOf(name)` (адреса через `import.meta.glob`, у Node-тестах обгорнуто в `try/catch`), `crestImg(name, cls, placeholder)` —
  `img.crest` або порожній круг `span.crest.crest-ph`. Використовують `udshv-dashboard.js` (`.ud-crest`) і `artillery-app.js` (`unitCell`).
- `src/artillery-icons-core.js`: `AMMO_BY_GROUP`, `ammoFile`, `chargeIconFile` — назва боєприпасу чи заряду → файл у `src/ammo-art/`
  (`charge-*.webp` — знімки процедурних моделей зарядів). Плитки «Зведення» в Артилерії беруть фон з атрибута `data-art` (`artillery.css`).
- Вкладка «Довідник» Артилерії викликає `ref-wiki.mount(..., { illustrationOnly })`: лише список, 3D-сцена й підпис про походження моделі; повну
  статтю вмикає прапорець `REF_ILLUSTRATION_ONLY = false` в `artillery-app.js`.

## Карта дашборда: кордон, межі областей, шар DIMAP

`src/public/map-borders.js` (класичний скрипт, `window.EWBorders`; тест `tests/map-borders.test.mjs`) читає локальний
`map-assets/oblast-borders.json` (генерує `script/map_borders.py`) і в `drawMap()` обох сторінок (`air.html`, `rocket.html`)
малює після сітки групу `.ew-borders`: межі областей і державний кордон. Контури лежать у градусах і накладаються одним
`transform="matrix(…)"`, бо проєкція карти лінійна; товщина ліній тримається через `vector-effect: non-scaling-stroke`.
Шар DIMAP (`src/public/dimap-layer-core.js` — логіка, `dimap-layer.js` — DOM) віддає `view.zones` (область і рівень
тривоги) і малює їх через `EWBorders.paintZones`; поки файл меж не завантажився, лишається пляма в центрі області.
Тривога рівня `local` несе `place`; `paintZones` шукає район у `map-assets/raion-borders.json` (139 районів, генерує
`script/map_borders.py --raions`, довантажується один раз із першою такою тривогою) і обводить його, інакше — пунктир
області. У видимих підписах шар називається «МУЛЯЖ-ПЛАНШЕТ»; назви файлів, класів і команд лишилися `dimap`.

## Довідник: сцена «Інтерактивної моделі»

Стан на 05.12.2026: у `air.html` і `rocket.html` кнопка `#tab-ref` має підпис «easyWIKI», а `showView('ref')`
викликає `wikiOpen()` (накладка лаунчера `window.parent.EW_GUIDES.open()`, поза лаунчером — `guides/index.html`)
і не перемикає вигляд. `#view-ref` і `RefWiki.mount` у ПС/РВ лишились у коді, але з інтерфейсу не відкриваються;
Артилерія далі показує свій довідник.

Вкладка «Довідник» (ПС і РВіА) складається з ES-модулів у `src/`, які збирає Vite (three — з npm). Усе працює без мережі:
моделі лежать у `src/models/*.glb`, ландшафт — у `src/public/aircraft-3d/landscape.js`. `aircraft-viewer.html` лишається окремою
сторінкою для літаків і вертольотів, що мають власний переглядач.

| Модуль | Призначення |
| --- | --- |
| `ref-wiki.js` | вкладка: список статей, стаття, кнопки фаз, ряди кнопок керування машиною (будуються зі списку `controls` рушія), підпис дії |
| `ref-viewer.js` | `RefViewer`: сцена, завантаження `.glb`, камера-орбіта, позначки; `startSim` бере рушій `Machine` за `cfg.machine`, інакше `Sim` |
| `ref-sim-data.js` | дані сценаріїв: фази за типом (`SIM_PHASES`, `MACHINE_PHASES`), `simOf(entry)`, `legacySim` (запасний простий сценарій) |
| `ref-sim.js` | `Sim`: прості сценарії (літак, вертоліт, ракета, бомба, снаряд); модель стоїть у центрі, земля їде під нею |
| `ref-spin.js` | гвинти, повітряні гвинти й колеса літаків і вертольотів, вирізані з мешів моделі (таблиця `SPINS`) |
| `ref-machine.js` | `Machine`: рушій наземної техніки — рельєф, ходова, вузли (`RIGS`), політ ракет залпу, камера за ракетою, клавіші |
| `ref-launchers.js`, `ref-tel.js` | вузли пускових: пакети з кліпом (HIMARS, M270) і піднімний пакет на опорах (Вільха, Сапсан) |
| `ref-crane.js` | вузли машин забезпечення: стріла, телескоп чи жираф, гак, сошники, відвал |
| `ref-gear.js` | колеса (повертають і крутяться) і гусениці (ланки по колу) |
| `ref-terrain.js` | ландшафт і сітка висот, на яку лягає корпус |
| `ref-flight.js` | ракети залпу (`ROCKETS`, `Flight`) і уламки (`Debris`) |
| `ref-mesh.js` | розрізання меша на вузли: зв'язні компоненти, вибір за коробками й циліндрами, `carve`, `attach` |
| `ref-rig-data.js` | виміряні дані вузлів кожної моделі: пускові, ходова, крани, гвинти й колеса |
| `ref-fx.js` | спільні функції й пул частинок диму, пилу та вогню |

Файли моделей не змінюються: вузли, що рухаються, вирізаються з мешів у пам'яті один раз на модель (`entry.parts`), а в спокої
кожна вершина лежить там, де була у файлі. Якщо вирізання не вдалося, стаття лишається без цього вузла, а коли не запустився
рушій техніки, `RefViewer` показує запасний простий `Sim` тієї самої статті. Модульні тести (`npm run test:unit`) вантажать
справжні `.glb` у Node (`tests/helpers/glb-scene.mjs`, текстури відкидаються) і порівнюють геометрію до й після розрізання
(`tests/helpers/mesh-compare.mjs`). Перевірки в браузері — лише в програмному WebGL (SwiftShader).

## Importing a new unified HTML

```text
node script/import_unified_html.mjs /path/to/EasyWAR_UNIFIED.html --air-out /tmp/unified-air.html
```

The script rewrites `src/index.html` and `src/rocket.html` (adding the module
editor hook and scripts) and saves the Air module for review. `src/air.html` is **not** overwritten: port the Air changes
by hand with narrow anchored patches (see `AGENTS.md`), then run
`npm run test:unit`.

## Стиль «Глибина» (`design-depth.css`)

`src/design-depth.css` — спільні токени стилю «Глибина» з макета Figma «EasyWAR — 3D-макет» (сторінка «00 Основа стилю»): фон і поверхні `--dp-bg-*`/`--dp-surface-*`, лінії, текст, кольори родів військ і результатів, радіуси, тіні шарів глибини `--dp-depth-1…4`, перспектива. Файл містить лише змінні й сам нічого не перефарбовує. Перший модуль на токенах — «Робоче середовище»: `workspace/index.html` підключає `../design-depth.css` перед `workspace.css`, а шар `workspace/workspace-depth.css` після нього (колір кожного застосунку `--app` за `data-app`, нахил карток із перспективою, що вимикається «зменшити рух» і `html[data-motion="off"]`). Поява екрана (як у макеті Figma «04 · Робоче середовище»): `@keyframes dp-rise` рухає верхню панель, заголовки розділів і картки по черзі через властивість `translate`, а не `transform`, тож нахил карток при наведенні не конфліктує; `animation-fill-mode: backwards`, без нескінченних анімацій; вимикається тими самими «зменшити рух» і `data-motion="off"`. Контрастна рамка кнопок `--interactive-line` лишається з `workspace.css`. Світло під курсором (ідея компонента CursorSpotlight, без React): `workspace/cursor-spotlight.js` — один делегований `pointermove` на контейнері розділів ставить картці `--sl-x/--sl-y` і клас `is-lit`, а `.ws-card::before` (під вмістом завдяки `isolation: isolate` і `z-index: -1`) малює радіальний градієнт кольору `--app`; дотик, недоступні картки, «зменшити рух» і `data-motion="off"` світло вимикають. Тести — `tests/design-depth.test.mjs`, `tests/workspace-spotlight.test.mjs`.

## Дизайн-токени (`tokens.css`)

`src/tokens.css` — єдине джерело кольорів, шкал тексту, відступів, радіусів і руху (лише змінні `--ds-*`).
Підключається в `air.html`, `rocket.html`, `artillery.html`, `custom.html` перед стилями, що на нього спираються
(`ui-kit.css`, `artillery.css`, `custom.css`). Шари, правила й стан переходу — `docs/DESIGN_SYSTEM.md`;
JSON для Figma — `node script/design-tokens.mjs` → `docs/design/tokens.json`. Тест — `tests/design-tokens-css.test.mjs`.

## Шар стандарту 3.0 «Tactical Professional» (`tactical-3.css`)

`src/tactical-3.css` — перший крок модернізації за `docs/design-system/DESIGN_STANDARD.md`. Підключається **останнім** стилем у `air.html`, `rocket.html`, `artillery.html` (після `ui-kit.css`) і `workspace/index.html` (після `workspace-depth.css`). Містить токени `--tp-*` (значення збігаються з `docs/design-system/DESIGN_TOKENS.json`) і перенаправляє на них токени модулів: `--bg/--surface/--line/--ink/--muted` дашбордів, `--ew-*` ui-kit, `--dp-*` «Глибини», `--panel/--raised/--text` «Робочого середовища», `--ref-*` шкіри РВ `rocket-ref24`. Акценти родів військ (`--accent`, `--ref-gold`) не змінює (DS-006). Прибирає `backdrop-filter` і `text-shadow` усюди, фото-фони сторінок і героїв, фото в KPI-картках і рядках типів цілей, кольорове світіння карток і кнопок; дає видиму фокусну рамку 2 px. Світла тема (`data-theme="light"`) поки не перефарбовується. `html[data-ds="legacy"]` вимикає шар для порівняння. На РВ/УДШВ шар перекриває стилі, які вставляє `public/rocket-refs.js` (банер `#p-kpis .kh`, картки `.kc.ewr-kc`, плитки `.kc-t`, рядки `.tt-row.ewr-tt`), селекторами з `body`, `#p-kpis` і подвоєними класами; `rocket.html` не змінюється. Спільний компонент KPI стандарту (bullet graph) — `src/kpi-bullet-core.js` (чиста логіка), `src/kpi-bullet.js` (`renderKpiBullet`), `src/kpi-bullet.css` (токени `--tp-*` із запасними значеннями); перше застосування — «Укомплектованість» у `workspace/tables-dashboard.js`. Статична перевірка CSS — `script/design-system/check_css.mjs` з базовою лінією `css-baseline.json` (тест `tests/design-css.test.mjs`). «Офіс» (картки `[data-app="easydoc|easygreen|easyslide"]`) шар не змінює за рішенням власника 07.12.2026: правила карток і глобальні правила їх оминають, а всередині карток повернено токени «Глибини»; вікно редактора (`workspace/app.html`) шар не підключає. Тести: `tests/tactical-layer.test.mjs` (синхронність токенів, шар останній, «храповик» — нові файли з `backdrop-filter` заборонені) і `tests/design-tokens.test.mjs`.

Верхня смуга ПС і РВ (`src/appbar-dock.js`, правила в `src/appbar-dock-core.js`, тест `tests/appbar-dock.test.mjs`; підключається `<script type="module">` одразу після `tactical-3.css` в `air.html` і `rocket.html`). Поки видно дашборд і його `.side` (екран від 900 px, без `data-ds="legacy"`), переносить `nav.tabs`, `#presentBtn` і `#fileChip` у бічне меню (`.ewx-dock` над `.snav`, `.ewx-file` знизу), а `#motionBtn`, `#themeBtn`, `#skinBtn`, `.ref-filter-toggle` — у меню `.ewx-tools` перед `.ew-help-trigger`. Елементи переставляються самі (обробники лишаються), на їхніх місцях стоять коментарі-мітки, тож в інших розділах і на вузькому екрані все повертається назад. Бічному меню РВ додає `.side-toggle` (ключ `side.collapsed`, атрибут `data-side-collapsed`, як у ПС). Стилі модуль вставляє сам (`#ewx-dock-css`).

## Спільний шар оформлення дашбордів (`ui-kit`)

`src/ui-kit.css` і `src/public/ui-kit.js` підключені в `air.html` та `rocket.html`
останніми в `<head>` (одразу після `tokens.css`). Це лише вигляд, розміщення й Motion: логіка, метрики й дані
дашбордів не змінюються. Акцент береться з `--accent` модуля (ПС синій, РВ золотий);
панелі, панель інструментів, сегментовані перемикачі, таблиці, банер «Основні показники»
і дашборди ПВК та УДШВ мають спільні радіуси, межі, тіні та рух. Поява елементів
анімується лише при першому відкритті (клас `html.ew-boot`), рух вимикається
`prefers-reduced-motion` і перемикачем `html[data-motion="off"]`. Фото й візуалізації
карток не вилучаються. Дашборди ПВК і УДШВ мають власний акцент (синій і малиновий) через
локальні `--ew-accent`; тло шапки ПВК — абстрактний рельєф `src/pvk-art/relief-banner.webp`.

Технологічний шар модулів — `src/public/module-tech.css`: `ui-kit.js` додає `<link id="ew-tech-css">`
усюди, крім `file://` (файли для телефона його не мають). Стилізує порожній екран (`.dpanel.empty-state`
у ПС/РВ, `.panel.welcome` в артилерії; `::after` вітальної панелі артилерії не чіпає — там зображення роду
військ) і заголовки секцій `.dpanel > .ph > h2`. Колір — `--accent` модуля; при `html[data-skin]` не діє.

Стиль «Пункт керування» (за довідником Heightwell) живе окремо в `src/public/heightwell-theme.css`
і `src/public/fonts/heightwell/` (Space Grotesk для латиниці й цифр, Onest для кирилиці в одній гарнітурі
«HW Grotesk», IBM Plex Mono для міток; усі SIL OFL 1.1, ліцензії поруч). Сторінки його не підключають:
`ui-kit.js` додає `<link id="ew-skin-css">` лише після вмикання, ставить `html[data-skin="heightwell"]` і
зберігає вибір у `localStorage` (`aviahub.skin`); кнопка `#skinBtn` (клас `.ew-skin-btn`) стає одразу після
`#themeBtn`. Усі правила стилю — під `html[data-skin="heightwell"]:not([data-theme="light"])` і лише
перевизначають токени модулів (`--bg`, `--surface`, `--ink`, `--accent`, `--sans`, `--mono` тощо); світло
розділу — `--hw-chapter` за `data-ew-module`. Файли командування для телефона (`build_standalone.mjs`,
без `public/`) стиль не несуть: якщо файлу немає, `ui-kit.js` знімає атрибут і ховає кнопку.
Тести — `tests/heightwell-theme.test.mjs`.

Поля дат: `ui-kit.js` (розділ 4) кладе поверх кожного `input[type=date]` текстове поле `.ew-date-t`
з форматом дд.мм.рррр, а сам `input[type=date]` (`.ew-date-n`) лишає для значення ISO, подій
`input`/`change` і календаря. Обробники модулів не змінюються; присвоєння `input.value` оновлює текст.
Розбір дати — `window.EWDate` (тест `tests/ui-kit-date.test.mjs`).

`artillery.html` теж підключає `ui-kit.css`/`ui-kit.js` (`data-ew-module="artillery"`), але має власні токени в
`artillery.css`: блок «Спільний вигляд дашбордів» у кінці файлу перетворює вкладки на бічне меню
(CSS через `body:has(#tabs:not([hidden]))`, від 900 px; нижче — рядок вкладок із прокруткою), перемальовує
картки KPI, панелі, таблиці й додає Motion (`html.ew-boot`). Обгортки сторінки мають клас `.stack`
з колонкою `minmax(0, 1fr)`, щоб широкі таблиці прокручувались усередині панелей і не розтягували сторінку.

Розкладка дашборда ПС за замовчуванням збігається з РВ: угорі карта й праворуч «Топ-5 підрозділів» та «Тип цілі»,
нижче блок «Основні показники» з шістьма картками в один ряд. Ключ збереженого макета ПС змінено на
`easywar.layout.air.reference.v1`, тож власні розкладки, збережені раніше (`easywar.layout.v2`), скидаються
до нової типової; їх можна знову налаштувати в «Розташуванні блоків». Стилі прив'язані до
`html[data-ew-module="air"]`, який виставляє вбудований скрипт теми в `air.html` (у `rocket.html` — `rocket`).

### Перший екран без прокручування (ПС і РВ)

На вікнах від 1400×850 перший екран дашборда (карта, праворуч «Топ-5 підрозділів» і «Тип цілі», банер із шістьма
картками) вміщується без прокручування: висота ряду з картою рахується від висоти вікна (`--fit-card`,
`--fit-kh`, `--fit-top` у `ui-kit.css`), картки мають однакову висоту, а шість карток завжди в одному рядку.
На менших вікнах лишається звичайне прокручування. У ПС панель «Період / Ефективність» схована за кнопкою
фільтрів у шапці (клас `filters-open` на `.dmain`, функція `filterToggleInit` в `air.html`), як у РВ.
На першому екрані приховано лише підпис «від 5 вильотів» у «Топ-5» (є на сторінці «Підрозділи»), короткий
пояснювальний рядок під 3D-картою та рядок-слоган під типами цілей у ПС.

### Шапка й бічне меню ПС — як у РВ

Шапка ПС — один рядок (бренд, вкладки, кнопки), тема — іконкою ☀/☾, зарезервованого під плаваючі кнопки
лаунчера місця (`padding-right: 196px`) більше немає, як і в РВ. Лічильник «60 записів» у чипі файла
ховається на вікнах вужче 1560 px, кнопка джерела (лише в десктопі) обмежена за шириною. Бічне меню ПС
вужче (`--sw: 188px`), пункти компактні (38 px, 13 px), активний — рамка й підсвітка акцентом, фото-картка
знизу має рамку. Усе в `src/ui-kit.css` під `html[data-ew-module="air"]`.

### Карта й банер ПС — як у РВ

У панелі «Карта операцій» ПС підкладка, шари й довідковий рядок схована за кнопкою «Параметри карти»
(іконка з чотирма квадратиками в шапці панелі; клас `options-open` на `#p-map`), шапка панелі компактна,
як у РВ. Літак у банері «Основні показники» розтягнуто на всю ширину банера, текст і показники лежать поверх.

### 3D-карта: вісім виглядів поверхні (`map.html`, `map-app.js`)

Перемикач `.seg` у `src/map.html` має кнопки `m-sat`, `m-hyp`, `m-shade`, `m-con`, `m-model`, `m-wire`, `m-dots`,
`m-neon`; номери режимів задає `MODE` (0…7) у `src/map-app.js`, і той самий номер іде в уніформу `uMode` спільного
шейдера поверхні (базова плита, регіональні й міські клаптики ділять уніформи через `patchMaterial`). Супутник і
рельєф беруть кольори з теми сторінки; решта шість мають власний рядок у `SCENE_STYLES` (`bg`, `paper`, `ink`,
`wall`, `fg`, `muted`; `dark: null` означає «однаково в обох темах» — чорні вигляди). `applyTheme()` переносить рядок
в уніформи `uBg`/`uPaper`/`uInk`/`uWall`, колір очищення, видимість тіні плінта й стиль підписів
(`Labels.restyle({fg, bg, muted})`: `fg` — текст, `bg` — обвідка, тож їх контраст має бути ≥ 7). У фрагментному
шейдері: `contour(h, step)` — горизонталі завширшки близько пікселя (`fwidth`), що згасають там, де на піксель
припадає понад чверть кроку; `neon(h)` — термоградієнт із семи зупинок; сітка каркаса — `uGridDiv` (клітинок
0,25° на всю плиту), тож її крок не залежить від роздільності `heights.png`. Режим «Точки» вмикає `THREE.Points`
із власним `dotsMat` поверх тієї самої геометрії чанків (`ch.dots`, `farDots`; видимість — `syncOverlays()` разом із
перемикачем «Сітка»). Забудова міст: `bldSetFor(mode)` повертає набір матеріалів — фото-фасади для супутника й
рельєфу, матові одноколірні (`monoMats`) для макета, креслення й відмивки, дротяні для каркаса, точок і неону;
`setMode` підміняє матеріал у вже завантажених містах, а `cityMesh` бере його під час завантаження. Легенда
`#legend` показується для рельєфу й неону (клас `neon` перемикає градієнт у `map.css`). Вибір зберігається в
`localStorage` `ukr3d.mode`; невідоме значення повертає до супутника. Контракт перевіряє
`tests/map-view-modes.test.mjs` (кнопки, таблиця стилів і контраст, гілки шейдера, матеріали, збереження).

### Адаптивність і світла тема (ПС, РВ, ПВК, УДШВ)

Блоки «Адаптивність і світла тема», «Панель вибору» й «Легенда кільцевої діаграми» в кінці `src/ui-kit.css`:
шапка ПС перебудовується на вікнах ≤1365, ≤1319 і ≤720 px; шапка панелі карти РВ на вікнах вужче 1280 px має
`height: auto`; заголовки таблиці «Топ-5» компактніші на вікнах вужче 1400 px; панелі вибору (`.dsel`, показники
`.ds-st`) мають колонки `minmax(0, 1fr)` — від 1100 px вони двоколонкові, від 720 px одноколонкові, показники
переносяться, а панель типу цілей РВ на 1101–1439 px стискає колонки й не виходить за межі; легенда кільцевої діаграми
переносить назви; банер ПВК на вікнах ≤900 px затемнений по всій ширині. У світлій темі РВ картки типів цілей і
підписи показників мають контрастні кольори. У `air.html` і `rocket.html` функція `markNav()` на самому верху
сторінки (прокрутка <24 px) підсвічує перший пункт («Дашборд ПС» / «Дашборд РВ»), бо перший екран вміщується у вікно й нижчі розділи не мають
перебивати підсвітку. У вбудованій карті (`src/map.css`) на вікнах ≤640 і ≤420 px панель шарів піднято над
підписами джерел.

Компактні шапки (2.3.2). Кінець `src/dashboard-layout.css` (підключений у `air.html` і `rocket.html`) тримає
спільні правила з `!important`, бо вбудовані стилі сторінок стоять пізніше: `.appbar:has(> .tabs)` — один ряд
із меншими відступами, від 1240 px і вужче дії `.appbar-right` переносяться окремим рядком праворуч (вкладки не
займають власного рядка); `html .kpipanel .kh` — заголовок, підзаголовок і «Ефективність» в один рядок, декоративні
`.kh-c`, `.kh-slogan`, `.kh-tr` приховано; `html .kpipanel .kpi-grid` і `.kc` — єдина сітка плиток
`repeat(auto-fill, minmax(172px, 1fr))`, однакові відступи, іконка 24 px, число `clamp(24px, 1.9vw, 32px)`
(для РВ вага правила піднята через `:is(#p-kpis, *)`, бо skin `.rocket-ref24` задає розмір через `#p-kpis`);
`.pvk-hero`, `.pvk-base-hero`, `.ud-hero` — один рядок з емблемою 44 px, заголовком 20 px і діями.

### Стартовий екран (лаунчер)

`src/index.html` має `<style id="easywar-start-shared-look">`: картки командувань і родів військ — скляні, з кадрами
з `launcher-bg.webp` (позиція й масштаб кадру задаються змінними `--sl-x`, `--sl-y`, `--sl-size`), ПВК має синю межу,
ДШВ — червону, картки з'являються з Motion (`slRise`, вимикається `prefers-reduced-motion`). На широких вікнах
(від 1000 px і співвідношення сторін від 3:2) картки згруповано в секції «Командування» і «Роди військ» (заголовки
малюються псевдоелементами `.branch-cards::before/::after`), картки командувань горизонтальні, ряд родів військ —
ПС, РВ, Артилерія, Армійська авіація. Розмітка, обробники й дані лаунчера не змінюються, тому картки командувань
і далі розкриваються за кліком, а РВ й Артилерія лишаються окремими картками. Світлої теми лаунчер не має.

Кнопки над відкритим модулем. Лаунчер показує модулі в iframe того самого походження, тому `adoptControls()`
у `src/index.html` після `openBranch()` і події `load` фрейма вставляє в шапку сторінки (`.appbar-right`, інакше
`header.appbar`/`.appbar`) кнопку `#ew-launcher-home` «← Рід військ», а для сторінок без власного `#themeBtn`
(артилерія, власний модуль) ще й `#ew-launcher-theme`; стилі — рядок `ADOPT_CSS`, вставлений у `<style id="ew-launcher-style">`
сторінки. Коли це вдалося, `body[data-controls-adopted="1"]` ховає плаваючі `#branch-controls` і `#module-label`;
сторінки без шапки (3D-карта, ангар) лишаються з плаваючими кнопками. `syncThemeButton()` оновлює гліф обох
перемикачів теми.

### Довідник: силует і контур літаків

`src/ref-art/<id>-sil.webp` (чорний силует) і `<id>-lin.webp` (лінійний профіль): чорні зображення на прозорому тлі для МіГ-29, F-16, Су-27, Су-25, Mirage 2000 (`id` статті з `ref-data.js`). `ref-wiki.js` підвантажує адреси динамічно з `ref-art-urls.js` (`import.meta.glob`, лише збірка Vite; у Node-тестах модуль не вантажиться й розділ мовчки пропускається). Розділ «Силует і контур» з'являється, коли для статті є файли; без `media.thumb` силует стає мініатюрою списку. У темній темі зображення інвертуються CSS-фільтром, у світлій показуються як є.

## Каталог модулів дашборда («Каталог модулів»)

Користувацькі модулі додаються на дашборд з вбудованого каталогу шаблонів; для кожного модуля Rust створює власну локальну таблицю SQLite (міграція `0010`, див. `docs/DATABASE.md`). Нових зовнішніх залежностей немає.

| Файл | Призначення |
|---|---|
| `src/dashboard-module-catalog-core.js` | чиста логіка без DOM і Tauri: гілка за адресою (`rocket.html` → `rocket`, `?command=pvk` / `?command=dshv` → `pvk` / `dshv`, інакше `air`), нормалізація каталогу й модулів з відповіді Rust (`moduleTitle` показує нову назву «Журнал хронометражу польотів» для модуля `flight-hours`, створеного зі старою типовою назвою, не змінюючи збережену), розбір і перевірка введених значень, формати полів журналу польотів (тривалість `год:хв` ↔ десяткові години — `parseDuration`/`formatDuration`; висота польоту та межі хмар у метрах або `0,3 км` — `parseHeight`; паливо в літрах із кілограмами за густиною 0,8 — `formatFuel`; межі значень `fieldLimits`/`outsideLimits` (хмарність 0–10; видимість, паливо, вантаж, пасажири й заходи/посадки за РСП не менше 0; перевіряє лише `parseFieldInput`, без `min`/`max` у полі); значення таблиці `formatFieldValue`, підказки й плейсхолдери полів рядка `fieldHint`/`fieldPlaceholder`; `rowForWrite` не переписує незмінене поле, перевіряє НМХ ≤ ВМХ і екіпаж до `MAX_CREW` = 8 осіб — `crewCount`/`crewSummary` (позивний командира `crew_ke_callsign` — звичайне текстове поле після номера ПС, не особа: у цей підрахунок не входить); помилка значення — `FieldValueError` з ключем поля (`fieldKey`), за яким редактор ставить курсор у клітинку з помилкою; ширини колонок рядка `fieldColumnWidth`; групи колонок `fieldSections` (основні, «Метеоумови», «Екіпаж») і підстановка погоди в новий запис `inheritedValues`), підготовка рядків до збереження (`rowsAfterSave`, `rowsAfterDelete`, `replaceRowsRequest`), `tableEditState`, модель попереднього перегляду; тести — `tests/dashboard-module-catalog.test.mjs` |
| `src/dashboard-module-catalog.js` | DOM-обв'язка: кнопка «Каталог модулів» у `.appbar-right`, секція «Мій дашборд» — окрема вкладка лівого меню (`src/personal-dashboard.js`: ключ `my-dashboard`, назва, атрибут гнізда `data-ewmc-slot`). ПВК і УДШВ (`pvk-dashboard.js`, `udshv-dashboard.js`) самі додають пункт меню (лише коли є `__TAURI_INTERNALS__.invoke`) і порожню сторінку з `data-ewmc-slot`; у ПС і РВ каталог сам вставляє кнопку `.snav-b.ewmc-mine-tab` перед `.snav-entry` бічного меню й ховає решту `.dmain` класом `body.ewmc-mine-open` (legacy-HTML не змінено). `MutationObserver` на `#view-dash` / `#view-udshv` (піддерево) переносить секцію в гніздо або в `.dmain`, а поза вкладкою прибирає її зі сторінки, картка модуля з кнопкою «Видалити модуль і дані» (підтвердження в самій картці, без системних діалогів), діалоги каталогу й створення модуля та **сторінка модуля** (`showModulePage`). Сторінка — повноекранний модальний `<dialog data-view="table">` (шар поверх документа: дашборд під нею недосяжний, сповіщення `.ewmc-toast` додається всередину відкритого діалогу): шапка з кнопкою «← До дашборда», назвою, лічильниками й «+ Додати рядок», під нею панель запису й таблиця на всю висоту (гортається лише таблиця; шапка колонок, «№» зліва й «Дія» справа закріплені). Запис — один рядок таблиці: 35 полів у клітинках `<tr class="ewmc-editing">`, а форма `#ewmc-row-form` стоїть у панелі над таблицею й з'єднана з ними атрибутом `form` (Enter зберігає); у новому записі погода має позначку підстановки з кнопкою «Очистити», екіпаж — лічильник складу, кнопки «Перейти до» ставлять курсор у першу клітинку групи. Escape спершу скасовує рядок (`state.cancelEdit`), потім повертає на дашборд; над таблицею — пошук у записах, групи колонок і щільність (`tableColumnGroups`, `visibleColumnKeys`, `rowMatchesQuery`, `normalizeDensity` з ядра; лише показ: колонки ховаються атрибутом `hidden`, `colgroup` перебудовується, на час правки видно всі колонки, а пошук і групи вимкнено; запит і група — у `state.tableViews` на час роботи, щільність — у `localStorage` `easywar.moduleTable.density`); після додавання таблиця гортається до нового рядка, після правки лишається на місці; фокус повертається на кнопку модуля. **Живий перегляд** (`livePreview`, `section.ewmc-preview` під таблицею, прихований поза рядком запису): картка `.ewmc-live-card` з тим самим `visual()` / `mountChart`, що й на дашборді; під час набору `startEdit` не частіше разу на кадр (`requestAnimationFrame` на `input`/`change`) збирає `draftRow(fields, значення, база)` — поблажливий розбір, який пропускає недописане й хибне поле і повертає `issues` та `active` — і передає `rowsWithDraft(rows, індекс, чернетка)` у `preview.update`; повторний `mountChart` на тому ж вузлі лише перемальовує діаграму. Чернетка нічого не зберігає: запис, як і раніше, іде через `rowForWrite` → `replace_dashboard_module_rows`. Лише `textContent`, без `innerHTML`. Працює, лише якщо доступний `__TAURI_INTERNALS__.invoke`; у браузері без Tauri нічого не додає Вікно створення модуля має блок «Дані з вашої таблиці» (`sourceBlock`): у лівій колонці форми (`.ewmc-create-main`) під назвою, перед довгим списком колонок нової таблиці. Він знаходить таблицю профілю (`inspect_linked_module_source`) або файл, обраний у вікні вибору (`pick_module_source`), читає вибраний аркуш (`read_module_source_sheet`), показує план із `dashboard-module-source-core.js` і лише за галочкою передає записи в `create_dashboard_module` (`rows`); без галочки виклик такий самий, як раніше. Друга галочка («Протягнути метеоумови…», `model.carry`, за умовчанням увімкнена, з'являється лише коли `plan.carry.possible > 0`) вирішує, чи записи без метеоумов беруть їх із попереднього запису тієї ж льотної зміни: записи для виклику збирає `importRows(plan, { carryWeather, build })`. Екран «Перевірка» (`showReview`, `dialog.dataset.view = 'review'`; `Esc` і «← До створення» повертають ту саму форму) показує зауваження плану (`reviewState`) з сирим текстом клітинки й полем виправлення; введений текст перевіряє `correctionOutcome`, виправлення живуть у моделі блоку (`model.corrections`, `model.build = buildImport(...)`), а під час створення йдуть у `create_dashboard_module` окремим параметром `corrections` (`correctionRecords`). На сторінці модуля клітинки з виправленнями мають клас `ewmc-corrected` і позначку ✎, над таблицею — розділ «Виправлено під час підтягування з таблиці» з даних `corrections` відповіді `get_dashboard_module_data`. Кнопка створення неактивна, поки таблицю читають. В автономних файлах (`script/build_standalone.mjs` підставляє `__EW_NO_MODULE_CATALOG__`) каталогу немає: модулям потрібна SQLite застосунку. |
| `src/dashboard-module-catalog.css` | стилі шару `ewmc-*`: картки, каталог, сторінка модуля (`.ewmc-dialog[data-view=table]`, `.ewmc-page-head`, `.ewmc-page-body`), таблиця з `table-layout: fixed`, закріплені колонки, панель запису |
| `src/dashboard-module-charts-core.js` | чиста логіка моделей діаграм без DOM і Tauri: `chartModel(module, rows)` — за ролями полів шаблону (час/категорія, `series`, `metric`, `status`, `order`…) будує структуру для кожного з 24 видів (метеоумови — через `dashboard-module-weather-core.js`) (ряди з номерами слотів палітри в порядку появи, «гарні» поділки `niceTicks`, згортання понад 8 рядів і 12 категорій в «Інші», сортування часу, агрегація правилом показника, календар останнього місяця, когортна матриця, воронка за порядком етапів, точки карти з вагою, стрічка подій за часом, KPI з історією; зміна KPI, %, береться з поля `delta` останнього запису, а коли його немає — `kpiChange` рахує її від попереднього запису того ж підпису й одиниці, `deltaNote` каже, пораховано чи введено вручну); `chartSummary` — словесний підпис для доступності; журнал польотів завжди — смуги нальоту за типом ПС. Невідома схема не валить дашборд: модель спадає до таблиці. |
| `src/dashboard-module-charts.js` | малювання моделей: SVG (лінії, площі, стовпчики, смуги, кільця, шкала, радар, карта, двобічна гістограма) і DOM-списки (KPI, прогрес, таблиця, воронка, календар, когорти, стрічка, рейтинг), погодна панель (SVG-карта з ізолініями, обрізаними контуром України через `clipPath`, виноски без накладання, кнопки шкали часу перемикають кадр без читання бази, рядок показників) без innerHTML і мережі; марки за `dataviz`: стовпчики до 24 px із заокругленим кінцем даних і 2 px проміжком, лінії 2 px, маркери r=4 з кільцем кольору поверхні, тонка суцільна сітка, значення в підказках `<title>`, легенда лише для ≥ 2 рядів, текст у кольорах тексту. `mountChart(container, model)` малює під ширину контейнера й перемальовує через `ResizeObserver`; `renderChart(model, { width, height, compact })` — чиста функція розміру. Кольори — CSS-змінні `--ewmc-s1…s8` (темна й світла тема окремо, перевірені `validate_palette.js`), статуси `--ewmc-good/warn/bad`, розбіжна пара `--ewmc-pos/neg`. |
| `src/dashboard-module-weather-core.js` | чиста логіка картки «Метеоумови» без DOM, Tauri і WebGL: `weatherModel` (кадри часу до `FRAME_LIMIT` = 24, пункти з оцінкою небезпеки `weatherHazard`, рядок показників, сітка хмарності `idwGrid` і ізолінії `contourSegments` для рівнів `CLOUD_LEVELS` 3/6/8), підписи `weatherText`, а також допоміжні функції 3D-сцени: розбір `heights.png` (`decodeHeights`, `smoothHeights`, `sampleRelief`), проєкція в кілометри сцени (`reliefProject`, `reliefSize`, `reliefY` з перебільшенням `RELIEF_EXAGGERATION` = 25) і розкладка хмар над пунктом між НМХ і ВМХ (`cloudPuffs`, детермінований `seededRandom`). Тести — `tests/dashboard-module-weather.test.mjs`. |
| `src/dashboard-module-weather-3d.js` | 3D-рельєф погоди на весь екран (`openWeatherRelief`): `<dialog class="ewmc-wx3d">`, three.js + `OrbitControls`, рельєф із `map-assets/heights.png` (кешується на сесію) з ізогіпсами в шейдері, море, приглушена територія поза маскою, хмари `THREE.Points` з канвасною текстурою, шпильки й підписи-спрайти пунктів, кільця небезпеки, повзунок моментів часу й рядок показників. Завантажується лише динамічним `import()` з кнопки «3D-рельєф» (окремий чанк збірки); у автономному файлі (`script/build_standalone.mjs` підставляє `__EW_NO_WEATHER_RELIEF__`) кнопки й чанка немає. Закриття звільняє рендерер, геометрії, матеріали й текстури. Без WebGL — пояснення замість сцени. |
| `src/dashboard-module-geo.js` | спрощений контур України (материк і Крим, 266 точок) для картки «Карта подій», згенерований `script/dashboard_geo.py` з `src/public/map-assets/coast.json` (geoBoundaries, © OpenStreetMap contributors, ODbL); вбудований як константа, тож карта не читає файлів під час роботи. |
| `src/dashboard-module-source-core.js` | чиста логіка підтягування даних з таблиці без DOM і Tauri: нормалізація заголовків (`normalizeHeader`: регістр, пунктуація, `№`, латинські двійники в кириличних словах), зіставлення заголовків із полями шаблону за назвою поля, словником назв журналу польотів і загальним словником (`sourceProfile`, `matchHeaders`; повторені колонки «Вправа» — за порядком, кілька колонок «Інший екіпаж» — одне поле, метеоумови однією клітинкою — чотири поля), пошук рядка заголовків у перших 25 рядках (`findHeaderRow`), оцінка аркушів (`rankSheets`, `enoughMatches`: достатньо всіх обов'язкових і 5 колонок або 60 % шаблону), перетворення клітинок на значення полів (`convertCell`: тривалості лише `год:хв`, висота, паливо з кілограмами, час доби, СМУ, дати), план підтягування (`planImport`: записи, пропущені рядки з причинами, попередження, зауваження правил форми через `rowRuleProblem`, ліміт 10 000, `plan.carry` — метеоумови, які можна протягнути на записи без них: набір одного запису переходить на наступні записи тієї ж льотної зміни за `flight_shift_number`, поки таблиця не дасть нове значення; не переходить через зміну зміни, без номера зміни, після нерозібраної клітинки метеоумов і з погоди, що порушує правило НМХ/ВМХ; пропущений рядок теж зсуває погоду; поля метеоумов беруться з груп форми `fieldSections`), `importRows` (записи для створення модуля з протягнутою погодою або без неї), шар виправлень екрана «Перевірка» (`plan.timeline` — рядки з даними по порядку, `plan.issues` — зауваження з рядком, колонкою й сирим текстом; `correctionOutcome`, `buildImport` — записи з виправленнями на копіях, повернення пропущених записів і нове протягування погоди; `reviewState`, `correctionRecords`) і підписи для вікна (`describePlan`, `sheetOptionLabel`). Те, що неоднозначне, не вгадується. |
| `src/dashboard-module-mapping-core.js` | чиста логіка ручного вибору стовпців без DOM і Tauri: профіль стовпців аркуша (`detectHeaderIndex`, `profileColumns`, `columnSummary` — тип, кількість різних значень, перші з них; «лічильник» № за порядком не годиться ні в метрику, ні в категорію), сумісність стовпця з колонкою шаблону (`fieldNeed`, `compatibility`), «кількість записів» як константа 1 на непорожній рядок (`COUNT`, `canCount`, `countAllowed`: лише для видів діаграм з `COUNTABLE_KINDS`; обраний числовий стовпець сильніший за `COUNT`), розкладка обраних стовпців по колонках шаблону (`suggestBinding` → `{picks, used, missing, unused, fit}`, `bindTemplate`, `describeBinding`) і ранжування всіх шаблонів каталогу за обраним (`rankTemplates`: спершу ті, що беруть усе обране). Зіставлення передається в `planImport(..., { binding })` з `dashboard-module-source-core.js` (гілка `bindingMatch`; константи `COUNT` лягають у рядки в `readRow`), тож перевірка, зауваження, виправлення й `importRows` ті самі, що й після підбору за назвами; тести — `tests/dashboard-module-mapping.test.mjs` |
| `src/dashboard-module-picker.js` | DOM вибору стовпців мишею (`columnPicker`): рядок заголовків, кнопка «∑ Кількість записів», таблиця перших рядків із клікабельними заголовками (`aria-pressed`, фокус лишається на стовпці), розділ «Куди піде» (по `select` на колонку шаблону), статус і пропозиції — міні-картки `visual()` з рядками користувача та кнопка «Створити такий модуль», що через `onChoose` переносить вибір (`handoff`) у форму іншого шаблону. Лише `textContent`; клавіатура: Tab/Enter/Space на заголовках. Підключається з `sourceBlock` (`openManual`, `startManual`, `applyBinding`) у `dashboard-module-catalog.js`; картка зразка вгорі вікна створення (`.ewmc-create-live`, `position: sticky`, на низьких вікнах — звичайна) малюється з рядків користувача (`paintPreview`, `previewRows`); стилі — `.ewmc-pick*`, `.ewmc-suggest*` у `dashboard-module-catalog.css` |
| `src/dashboard-module-quick-core.js` | чиста логіка екрана «Створити з моєї таблиці» без DOM і Tauri: стовпці, позначені за замовчуванням (`autoSelect`: перша категорія з 2+ значеннями, перша дата, перше число не-лічильник, без числа — `COUNT`), аркуш за замовчуванням (`defaultSheet`: найбільше рядків), назва модуля «шаблон: головний стовпець» (`quickTitle`, до 80 символів), пропозиції (`quickSuggestions`: `rankTemplates` + `planImport`/`importRows`/`importGaps`, без порожніх, до 6; `ready` — імпорт повний і чистий) і запит створення одним натисканням (`quickCreateRequest`, стиль `standard`); тести — `tests/dashboard-module-quick.test.mjs` |
| `src/dashboard-module-quick.js` | DOM екрана «Створити з моєї таблиці» (`quickModule`) у вікні каталогу (`showQuick`, кнопка `data-action="show-quick"`): таблиця профілю (`inspect_linked_module_source`) або файл (`pick_module_source`), вибір аркуша, позначки-стовпці (`aria-pressed`), перші рядки, картки-пропозиції з кнопками «Створити» (лише для `ready`, через `create_dashboard_module`) і «Налаштувати…» — звичайна форма `showCreate` з `preset` (таблиця, аркуш, рядок заголовків, позначені стовпці, назва; огляд таблиці в Rust переходить формі). Огляд забувається (`release`) при закритті й поверненні до каталогу. Після будь-якого створення модуля `confirmDates` у `dashboard-module-catalog.js` викликає `confirmNewModuleDates` (`profile-schema-client.js` → `autoEventDate` у `profile-schema-modules-core.js`): єдина колонка дати нового модуля одразу отримує роль «Дата події». Стилі — `.ewmq*` у `dashboard-module-catalog.css` |

`air.html` і `rocket.html` підключають CSS у `<head>`, а модуль — останнім `<script type="module">` (правка в обох файлах). Модуль викликає дев'ять Tauri-команд: `get_dashboard_module_catalog`, `list_dashboard_modules`, `delete_dashboard_module` (кнопка «Видалити модуль і дані» у картці з підтвердженням у самій картці: метадані, виправлення й таблиця `dashboard_data_<id>` зникають однією транзакцією; команда приймає `expectedUpdatedAt` — `updatedAt` картки, без нього нічого не видаляє, а при застарілій версії відповідає «таблицю змінено в іншому вікні» (`Conflict`); інтерфейс перечитує картки й чекає нового підтвердження, `runModuleDelete` у ядрі), `create_dashboard_module` (необов'язковий `rows` — записи, підтягнуті з таблиці користувача: модуль і записи створюються однією транзакцією, а некоректний запис скасовує створення; необов'язковий `style` — стиль оформлення з `MODULE_STYLES` ядра: `standard`, `branch` або `heightwell`, колір дає гілка модуля через `data-branch`, а шрифти «Пункт керування» підвантажує `window.EWUiSkin.loadCss()` з `ui-kit.js`; стиль готового модуля змінює перемикач «Стиль» у шапці сторінки модуля через `set_dashboard_module_style` — лише вигляд, `updatedAt` модуля не змінюється, тож відкрита таблиця не отримує конфлікту; правила карток — у `src/public/module-styles.css`, який каталог підключає лише в застосунку), `get_dashboard_module_data`, `replace_dashboard_module_rows` і три команди читання таблиці — `inspect_linked_module_source` (аркуші таблиці профілю й перші 25 рядків кожного; `null`, якщо таблицю не прив'язано), `pick_module_source` (вікно вибору .xlsx; шлях лишається лише в пам'яті Rust, інтерфейс шляхів не передає) і `read_module_source_sheet({ selection, sheet })` (усі непорожні рядки одного аркуша). Обидва огляди повертають непрозорий `selection` (`src-tauri/src/module_source_selection.rs`): Rust тримає за ним шлях, мітку вікна, профіль, номер сеансу входу й SHA-256 вмісту; аркуш читається лише за цим ідентифікатором у тому самому вікні, профілі й сеансі та лише якщо вміст (а для таблиці профілю — і прив'язка) не змінився, інакше помилка з проханням перечитати. `read_module_source_sheet({ selection, release: true })` забуває огляд після закриття форми; закриття вікна й вихід з профілю теж його забувають. Нових команд і дозволів для цього немає. Підтягування вмикається само лише для повного чистого плану (`importGaps(plan, build).complete` у ядрі); неповний імпорт потребує галочки підтвердження (`source.unconfirmed()` блокує кнопку створення). Значення `date`/`datetime` перевіряються повністю і в ядрі (`isCalendarDate`, `isLocalDateTime`), і в Rust (`validate_value`): дата без часу в полі `datetime` не стає північчю; усі, крім каталогу, потребують активного локального профілю. Читач (`src-tauri/src/module_source.rs`, `calamine`) лише читає: XLSX не змінюється й нічого в нього не дописується; capabilities Tauri для цього не змінювалися. Збереження транзакційно переписує весь набір рядків модуля: рядок із `rowId` зберігає свій номер і `created_at`, рядок, якого немає у списку, видаляється (кнопка «Видалити запис» із підтвердженням у самому діалозі, без системних діалогів браузера). Клієнт завжди передає `expectedUpdatedAt` — `updatedAt` модуля, з яким відкрито таблицю (у Rust вона обов'язкова: без неї чи з порожньою запис відхиляється й нічого не змінює); застаріла версія дає відповідь «таблицю змінено в іншому вікні», після чого інтерфейс перечитує дані (`reopenFresh`) і нічого не перезаписує. Таблиця, яку не вдалося прочитати (`failed`), і таблиця понад 10 000 рядків відкриваються лише для читання (`tableEditState`): запис замінив би рядки, яких користувач не бачить.

## EasyFLY для телефона (`src/mobile/easyfly/`, один HTML-файл)

Основний шлях (рішення власника 2026-11-02 «поки як html»): `npm run build:easyfly-html` → `script/build_easyfly_html.mjs` збирає сторінку Vite без запису на диск і вбудовує стилі й модулі в один `dist-standalone/EasyFLY.html` (без маніфесту й значків, без зовнішніх посилань — `leftoverReferences` перевіряє). Додатково є PWA-збірка `npm run build:easyfly-phone` (`vite.easyfly-phone.config.js`, dev: `dev:easyfly-phone` на 5174, preview: `preview:easyfly-phone` на 4174) з коренем `src/mobile/easyfly`, виходом `dist-easyfly-phone/` і власним `public/` (маніфест `easyfly.webmanifest`, значки). У головну збірку `npm run build` і кеш `viewerServiceWorker` сторінка не входить. Нативної оболонки Tauri для iOS немає (власник відмовився 2026-11-02). Склад:

- `index.html` + `main.js` — екран замка (створити / відкрити сховище парольною фразою, стерти сховище, автозамок через 5 хв у фоні) і монтування того самого `src/workspace/easyfly/app.js` через `mount(container, host)`; DOM лише через `createElement`.
- `phone-host-core.js` — host за контрактом `docs/WORKSPACE.md` без Tauri: `profile` = сховище, `openFile` через `<input type="file">`, `saveFileAs` через Web Share API (`shareViaNavigator`: 'shared' | 'cancelled' | 'unsupported') із запасним завантаженням; `desktop: false`, `phone: true`, `collectives: null`.
- `vault-core.js` — усі дані профілю в одному зашифрованому записі (`easyfly.vault.v1`): PBKDF2-SHA-256 (310 000 ітерацій) → AES-256-GCM, новий nonce на кожен запис; інтерфейс `read/write/remove/list` як у `profile-store.js`. Сховище обирає `selectStorage`: IndexedDB → localStorage → пам'ять (пробний запис; у файлі з `file://` чи в приватному режимі перші два можуть бути вимкнені, тоді екран замка попереджає).
- Головний екран «Сьогодні» (тема «тепле світіння», шрифт Manrope локально): модель `todayHome` у `glow-core.js`, екран `views/summary.js` (дуга готовності, картка зміни, заборони, стан за пілотами; без підлеглих — особистий екран і, для ролі КЕ, список комісування). Нижня панель: ДАШБОРД / МІЙ / Польоти / Штурман / Ще (`PHONE_NAV`; `NAV_ITEMS[].short` — підписи панелі; маршрути з «Ще» перелічені в `backTarget`). За макетом «було / стало» (2026-12-06): картинки в `src/workspace/easyfly/art/*.webp` (вбудовуються Vite як data-URI; подяки — `views/about.js`), стартовий екран у `app.js` (`showStart`), екран замка в `src/mobile/easyfly/main.js` + `phone.css`, рух між екранами — класи `ef-motion-deeper` / `ef-motion-back` на `.ef-view` (`[data-motion="off"]` і `prefers-reduced-motion` вимикають зсув). **Польоти** (`views/flights.js`, модель `flightsModel`) — картка зміни і список льотних змін; **Ще** (`views/more.js`, `rowValue`) — картка розділів; **Пілоти** (`views/pilots.js`, `pilotsListModel`) — список із капсулами; профіль (`views/pilot.js`) — шапка з круглими кнопками, `komisHero`; **Штурман** (`views/navigator.js`) — огляд `homeScreen` (вкладка `home`, `navSession.editing`). У штурмані поруч з ІШР / бортжурналом / ШПП — маршрути `timing` і `sheet` (`timing-core.js`, `views/timing.js`, `views/sheet.js`, `sheet-html.js`): живий хронометраж і чернетка польотного листа. Колонки комісування КЕ — `keBoard` у `fly-core.js`. Калькулятори штурмана — `nav-calc-core.js` і `views/calculators.js`, без мережі. Тести `tests/easyfly-glow.test.mjs`, `tests/easyfly-dashboard.test.mjs`, `tests/easyfly-timing.test.mjs`, `tests/easyfly-ke-board.test.mjs`. Модель `dashboardView` лишається для плиток і часток.
- Відпустки (спільні з настільною версією): `fly-core.js` (`LEAVE_KINDS`, `leaveDays`, `leaveWarnings`, `medicalAfterLeave`, `leaveTotals`), `fly-store.js` (необов'язкова колекція `leaves`, перевірка полів), `fly-state.js` (`addLeave`/`updateLeave`/`deleteLeave`, `leaveRows`, `leaveSchedule`, маршрут `leaves`, вкладка профілю `leaves`), екран `views/leaves.js`, форма `views/leaves-form.js`, тести `tests/easyfly-leaves.test.mjs`.
- Тести: `tests/easyfly-phone.test.mjs` (WebCrypto з Node, вибір сховища, `inlinePage` збірки, текстові контракти: без `invoke`, `fetch`, адрес).

## EasySlide (прототип)

Редактор презентацій у модулі «Робоче середовище» → «Офіс», підключений за контрактом із
[WORKSPACE.md](WORKSPACE.md). Це веб-збірка DeckCraft (Rust → WASM, egui, MIT OR Apache-2.0)
з вузькими правками (`script/easyslide/easyslide-web.patch`). Прототип, злитий у `main` разом з рештою «Офісу».

| Файл | Призначення |
|---|---|
| `src/workspace/easyslide/app.js` | `mount(container, host)`: полотно `#deckcraft_canvas`, `window.easyslideHost`, запуск WASM за адресою `host.resolve('workspace/easyslide/…')`; `unmount`, `isDirty` |
| `src/workspace/easyslide/host-core.js` | міст без DOM: `createEasySlideHost(host, notify)` → `open(purpose)` через `host.openFile`, `save(name, bytes)`: `.pptx` під назвою відкритого файлу — `host.saveFile` у той самий номер (документ бібліотеки — нова версія), інакше `host.saveFileAs` (true лише для `.pptx`/`.deckcraft`, експорт PDF/PNG/JPG/GIF/TXT позначку змін не знімає), `setState(dirty, title)` → `host.setDirty`/`host.setTitle`. Тести — `tests/easyslide-host.test.mjs` |
| `src/workspace/easyslide/easyslide.css` | полотно на весь контейнер; прихованому `<input>` eframe повертає `box-sizing: content-box` (з `border-box` оболонки Chromium псує введення кирилиці) |
| `src/public/workspace/easyslide/` | зібраний редактор (`deckcraft-web_bg.wasm`, ≈48 МБ; мережа не потрібна), ліцензії DeckCraft і шрифтів (Inter, BIZ UDPGothic — OFL), `README.md` з хешами |
| `script/easyslide/uk.tsv`, `script/easyslide/l10n.mjs` | український інтерфейс редактора: словник «англійський рядок → переклад» (з шаблонами `{}`) і генератор таблиць Rust; тести — `tests/easyslide-l10n.test.mjs` |
| `script/easyslide/build.sh`, `*.patch` | перезбірка WASM в окремій теці поза репозиторієм; правки DeckCraft і гачок перекладу egui |

Файли відкриваються й зберігаються командами оболонки `office_*` (`src-tauri/src/office_files.rs`);
власних команд EasySlide не має. CSP і capabilities Tauri не змінювалися.

## Схема профілю (E3)

Рішення користувача про стовпці його таблиць живуть окремо від шаблонів модулів. Чисте ядро —
`src/profile-schema-core.js`: джерело (`module-table`, ключ, версія, стовпці в порядку користувача),
зіставлення стовпець–роль (`confirmed`/`rejected`, одиниця), пропозиції за заголовками
(`suggestBindings`: `bound`/`single`/`ambiguous`/`unknown`, нічого не записують), оновлення шаблону
(`updateSourceColumns`: нові стовпці в кінець, вибір, порядок і підписи цілі, стовпець зі
зіставленням, якого в шаблону вже немає, лишається як `orphan`), читання рядка за ключем у будь-якому
порядку (`readRow`), доступність визначень реєстру E1 (`availability`) і текст попередження перед
видаленням стовпця (`columnDependents`). Збереження — `src/profile-schema-client.js` над командами
`get_profile_schema`, `save_profile_schema`, `reset_profile_schema` (Rust: `profile_schema.rs`, таблиця
`profile_schemas`, міграція 0017): профіль береться з сеансу, запис вимагає ревізії, яку клієнт
прочитав, а при конфлікті зміна один раз повторюється на свіжій схемі. Модулі дашборда
користувача вже є джерелами схеми (`profile-schema-modules-core.js`; синхронізація після кожного
читання модулів у `dashboard-module-catalog.js`, прибирання джерела після видалення модуля). Екран «Ролі стовпців»
(`profile-schema-panel.js` + `profile-schema-view-core.js`) — розділ над таблицею на сторінці модуля;
читання дашбордів за підтвердженими ролями ще не підключено (залишок E3). Тести — `tests/profile-schema.test.mjs`,
`tests/profile-schema-client.test.mjs`.

Зв'язки між таблицями (E3б, B2) зберігаються в тому самому документі v1 необов'язковими полями `relations` і
`groups` (без нової міграції, команди чи capability): `confirmRelation` / `rejectRelation` / `clearRelation` /
`clearRelations` («Скинути зв'язки»), `setGroups`, читання `relatedSources`, `staleRelations` («перевірте», якщо
стовпець ключа зник чи змінив тип). Одна пара таблиць має не більш як один підтверджений ключ; «багато до багатьох» —
лише вручну із застереженням; схема зберігає імена стовпців, кардинальність і основу, але не значення клітинок.
`removeSource` прибирає зв'язки таблиці й розпускає групи, що розпались; `updateSourceColumns` не губить стовпці
ключа (лишає їх як `orphan`); `columnDependents` додатково називає зв'язки, що користуються стовпцем. Екрана для
рішень ще немає (майстер — B3). Тести — `tests/profile-schema-relations.test.mjs`; Rust-ліміти (256 зв'язків, 64 групи) — `profile_schema.rs`.

## Екземпляри модулів і розкладка (E4)

`src/module-instance-core.js` — чисте ядро розкладки «Мій дашборд» профілю без DOM, сховищ і
годинника (поки ніде не підключене до екрана):

- `emptyLayout(profileId)`, `addInstance`, `duplicateInstance`, `removeInstance`, `updateInstance`,
  `rebindInstance`, `placeInstance`, `setSharedPeriod`: усі повертають нову заморожену розкладку або
  `{ ok: false, code }`. Один модуль на одній таблиці — до `MAX_COPIES` (4) разів (різні таблиці одного шаблону лічаться окремо); кожен екземпляр має власні назву,
  період (`shared` / `all` / `last-days` / `range`) і стиль, а також розміщення `{ x, y, w, h }` на сітці
  12 колонок.
- `src/module-instance-modules-core.js`: кожен модуль користувача має принаймні одну картку
  (`ensureModuleInstances`, `forgetModuleInstances`; визначення — `rust-template:<шаблон>`), період діє
  за підтвердженою роллю «Дата події» (`periodColumn`, `rowsInPeriod`): без підтвердженого стовпця
  період не застосовується й не приховує рядків, рядки без дати за обмеженого періоду рахуються окремо.
- `effectivePeriod(layout, id, today)`: межі `{ from, to }`; «останні N днів» рахуються від дати, яку
  передає виклик.
- `instanceState(layout, schema, id, definitions)` і `sourceConsistency`: стан картки за схемою
  профілю (`available` / `missing` / `source-missing` / `unknown-definition`), версія джерела й ролі;
  всі картки одного джерела бачать те саме.
- `serializeLayout` / `parseLayout` перевіряють формат, версію, ліміти й посилання розміщень; розкладку
  новішої версії не читають. Збереження — `src/dashboard-layout-client.js`
  (`loadDashboardLayout`, `saveDashboardLayout`, `resetDashboardLayout`, `updateDashboardLayout`
  з одним повтором на свіжій розкладці при конфлікті ревізій) і команди `get_dashboard_layout`,
  `save_dashboard_layout`, `reset_dashboard_layout` (профіль із сеансу); екрана конструктора ще нема.

Екран (перший крок конструктора) — `src/dashboard-layout-panel.js` (показ: `sharedPeriodBar`,
`instanceBar`) і `src/dashboard-layout-view-core.js` (модель: `cardModel`, `orderedCards`, вибір
періоду). У `dashboard-module-catalog.js` `loadModules` після читання модулів кличе `syncLayout`
(кожному модулю картка, свіжа схема профілю), `renderHost` малює картки за розкладкою (збій розкладки
повертає малювання «по одному на модуль»), `renderModule(module, payload, placed)` показує рядки
періоду картки. Зміни розкладки — через `changeLayout` (`updateDashboardLayout`, один повтор при
конфлікті ревізій). Картки стоять у порядку розміщень; перетягування, розмір, колір і фон — наступні
кроки E4.

## Повторний імпорт з переглядом змін (E3в, ядро)

`src/table-update-core.js` — чисте ядро без DOM, Tauri, годинника й мережі (поки не підключене до екрана):
`fileFingerprint(headers)` і `recognizeSource(sources, headers)` упізнають відому таблицю за заголовками;
`suggestKeyColumns(fields, oldRows, newRows)` пропонує ключ рядка; `diffRows({ fields, oldRows, newRows,
keyColumns, correctedCells })` дає додані, змінені, зниклі й неоднозначні рядки та лічильники (`counts`);
`previewDiff` обрізає списки для показу; `applyDiff(oldRows, diff, { removed })` збирає нові рядки модуля
(змінені значення беруться з нової версії, крім виправлених вручну; зниклі лишаються, якщо користувач
не обрав `remove`). Без ключа порівняння не виконується (`no_key`), рядки не зіставляються за порядком.

Екран: `src/dashboard-module-update.js` (`updatePanel({ el, invoke, module, payload, onApplied, onConflict })`,
`<details>` на сторінці модуля після «Ролей стовпців», не монтується для таблиці лише для читання) і
`src/table-update-view-core.js` (`summaryLines`, `hasChanges`, `changeText`, `rowLabel`, `readiness`,
`keyOptions`). Єдиний запис — `replace_dashboard_module_rows` з `replaceRowsRequest`, тобто з перевіркою
позначки версії; огляд файла забувається (`release: true`) після застосування й при згортанні панелі.

Віджети «Мого дашборда»: `src/dashboard-widgets-core.js` (каталог `WIDGETS`, `addWidget`, `widgetCards`, логіка годинника, календаря, таймера й плеєра) і `src/dashboard-widgets.js` (дошка `createWidgetBoard`, екран каталогу `widgetCatalogPanel`). У розкладці це картки з `sourceId: 'widget'` і `definitionId: 'widget:<вид>'`; `orderedCards` їх пропускає, дошка малюється над картками модулів і без жодного модуля. Плитки живуть між перемальовуваннями `renderHost`, тому плеєр і таймер не обриваються. Без мережі, без нових команд Tauri й міграцій.

Живий фон «Плазма» за дашбордами: `src/dashboard-gradient-bg-core.js` (конфіг `PLASMA_BACKGROUND` з експорту Gradient Studio, шейдери без змін; `BRANCH_PLASMA_COLORS` і `plasmaForBranch(branch)` міняють лише два перші кольори під рід військ) і `src/dashboard-gradient-bg.js` (`createGradientBackground({ config, maxRatio })` → `<canvas class="ewmc-bg">` на WebGL, 30 кадрів/с, лише коли видно й вкладка активна; `prefers-reduced-motion` — один нерухомий кадр). `dashboard-module-catalog.js` і `artillery-app.js` ставлять одне полотно `.ewmc-bg-page` (роздільність ×0,5) першим дитиною `<body>` і додають клас `ew-plasma` на `<html>` (лише позначка). З 06.12.2026 (рішення власника) плакати сторінок лишаються видимими, а «Плазма» лягає поверх них ледь помітним шаром. CSS: фіксований шар позаду вмісту (`z-index:-1`, `opacity:.22`, `pointer-events:none`), у світлій темі й друку прихований. Без мережі й сховища.

Розмір і порядок карток (E4): `module-instance-core.js` — `SIZE_CHOICES`, `orderedIds`, `moveInstance(layout, id, targetId)`,
`resizeInstance(layout, id, width)`; `dashboard-layout-view-core.js` — `sizeChoices(width)`, `orderedCards` повертає й
`at` (розміщення). `instanceBar` має список розміру, кнопки `move-earlier`/`move-later` і ручку `drag-card`;
`renderModule` ставить `grid-column: span w`, сітка `.ewmc-dashboard-grid[data-layout]` — 12 колонок, а картка
приймає `drop` від ручки іншої. Висоту `h` розкладка зберігає, але екран її поки не застосовує.
Стиль картки: `dashboard-layout-view-core.js` — `STYLE_CHOICES` (три стилі каталогу), `cardStyle(moduleStyle, instance)`;
вибір лежить у `instance.style.background` (`standard`/`branch`/`heightwell`; старе `plain` = `standard`). Без вибору звичайний
стиль модуля стає `branch`, власний стиль модуля не перебивається. CSS — наявний `module-styles.css`, нових правил немає;
список у смужці картки — `data-action=card-style`.

## Зв'язування таблиць (E3б, блок B1 — ядро)

`src/table-link-core.js` — чисте ядро без DOM, Tauri, сховищ, годинника й мережі; не підключене до екрана,
нічого не записує. Таблиця на вході: `{ sourceId, title, columns, roles, rows, truncated }`, її складає
`tableFromSchema(schema, sourceId, rows, { truncated })` зі схеми профілю. Далі:
`candidateKeys(left, right)` — кандидати ключа (до 5) з 1–3 стовпців: спершу пари з однаковою підтвердженою
роллю (`basis: 'roles'`), потім за збігом значень (`'values'`); ключ унікальний хоча б з одного боку
(1:1, 1:N, N:1, N:M ядро саме не пропонує), частка збігу ≥ 0,8 на меншому боці; порядкові номери 1..N і
кількість боєприпасів ключем не вважаються. Повноту пошуку ядро не гарантує, а явно звітує: результат
`candidateKeys` має `exhaustive` (true, лише коли жодне обмеження не спрацювало) і `reasons` ⊆
`columns-limited`, `pairs-limited`, `candidates-limited`, `truncated`, `type-mismatch` (дата проти тексту з датами
не порівнювалась), `role-skipped` (підтверджена роль не дала пари: стовпець непридатний або види різні),
`component-prefilter`, `sample-prefilter` (відсів складених ключів за часткою збігу компонентів або за вибіркою 200 рядків);
`exclusions` — стовпці, виключені з ключів без показу значень (`measure`, `sequential`, `few-values`,
`blank`, `flag`). Слеш- і дефіс-дати «дд/мм» з обома частинами ≤ 12 неоднозначні: порядок лише
припускається (день/місяць); доказ «день першим» (частина > 12) рахується окремо для кожного формату стовпця, кандидат має `caution: date-order-assumed`, `linkIssues` дає питання
`date-order-assumed`, `describeCandidate` це зазначає; автоматично ядро зв'язок не підтверджує —
підтвердження за користувачем (майстер, B3). `caution: incomplete-read` — усічене читання. `evaluateKey` оцінює ключ, який вказала людина (будь-яка кардинальність); `suggestRelations(tables,
{ tick, cancelled })` — усі пари до 8 таблиць, асинхронно (інтерфейс може віддавати керування й
скасовувати); `linkIssues` — питання до закриття (невпізнаний заголовок, неоднозначний стовпець, формати
дат у стовпці й між таблицями, усічене читання, ключі без пари); `keyConflicts` — різні значення для одного
ключа (лічильники й приклади, значення лише в результаті виклику, у схему не кладуться); `describeCandidate`,
`connectedGroups`, `canonicalDate`. Рядки читаються до `LINK_LIMITS.maxRows` (10 000, як
`get_dashboard_module_data`); усічене читання робить кандидата неповним (`complete: false`).
Відомі межі B1 (не помилки, а те, чого ядро не обіцяє): пошук — лише ключі до трьох стовпців, унікальні хоча б з
одного боку (1:1, 1:N, N:1); чотири й більше стовпців і N:M окремої причини не мають, порожній результат
з `exhaustive: true` означає «немає в цих межах»; відсів за вибіркою зважений за рядками, тож ключ із вкрай
нерівномірними частотами може бути відсіяний (звітується через `sample-prefilter`); числа читаються як `Number`,
тому ідентифікатори від 17 цифр, подані числом, зливаються (задавайте їм текстовий тип), а `007` і `7` не збігаються;
`keyConflicts` показує нормалізовані значення й не повідомляє про припущений порядок дат; ISO-час із зсувом
відкидається разом зі зсувом; `tick` викликається лише між парами таблиць, тож на 10 000 рядків одна пара
може тримати потік понад секунду (≈1,5 с у найгіршому виміряному випадку, 12 нерозпізнаних ролей), а 28 пар
у такому випадку — десятки секунд: у майстрі B3 пошук має йти порціями.
Збереження зв'язків у схемі профілю, майстер у «Моєму дашборді» й групи — наступні блоки, тільки за рішенням власника.

## Екран «Усі визначення модулів» (реєстр E1 на екрані)

`src/module-registry-view-core.js` (чисте): `buildRegistry` (шаблони Rust з `get_dashboard_module_catalog`, каталог ПС
v1 і блоки вкладок через `listDefinitions` + `validateRegistry`), `filterDefinitions` (слова через пробіл за назвою,
обчисленням, назвами ролей і місцями; тип, вигляд, рід військ), `facets`, `definitionView` (людські тексти, однакові
вимоги зведені з кількістю, `addable` лише для шаблонів «Мого дашборда», що є в каталозі збірки; для решти `reason` —
де блок уже стоїть), `addRequest` (`{ branch, templateId, title, style: 'standard' }` або `null`), `VISUAL_LABELS`
(тест вимагає підпис для кожного виду в реєстрі). `src/module-registry-panel.js` — DOM: пошук, три списки, картки,
кнопка `add-definition`; лише `textContent`. У `dashboard-module-catalog.js`: кнопка `show-registry` поруч із пошуком
каталогу, `showRegistry()` (`dialog.dataset.view = 'registry'`, перелік кешується в `state.registry`), додавання —
`create_dashboard_module` із `addRequest`, далі `loadModules()` (розкладка E4 ставить картку). Нових команд Tauri,
записів у схему профілю, міграцій, capabilities і CSP немає. CSS — `.ewmc-reg*`, `.ewmc-catalog-tools`. Тести —
`tests/module-registry-view.test.mjs`.
Збереження зв'язків у схемі профілю (B2) і підтвердження на екрані (B3) описано нижче; групи (B4) — наступний блок.

### Підказки зв'язків на екрані (E3б, показ ядра B1)

`src/table-link-view-core.js` (чисте): `linkInputs(schema, modules, data)` добирає таблиці з модулів гілки
(`tableFromSchema`; лише ті, що є в схемі й прочитані; решта в `skipped` з причиною; до `maxTables` = 8, понад
10 000 рядків або `truncated` — усічене читання), `pairView` (кандидати з `describeCandidate`, повнота, причини й
виключення людською мовою, питання з `linkIssues` через `issueText`; значень клітинок немає), `summaryLine`.
`src/table-link-panel.js` — DOM: `<details class="ewmc-links">` «Зв'язки між таблицями» з кнопками
`find-links` / `cancel-links`; пошук через `suggestRelations` із `tick` (віддає керування між парами) і
`cancelled` (кнопка або зникла з сторінки панель, `!panel.isConnected`); лише `textContent`, без `innerHTML`.
Панель бере `state.schema` і `state.data` каталогу й сама **не викликає Tauri**: рішення (B3) вона віддає функції
`apply(change)`, яку дає `dashboard-module-catalog.js` (`applyLinkChange` → `updateProfileSchema`, ті самі команди
`get/save_profile_schema`, без нових команд і capabilities), а після запису кличе `onChange` (`refreshRelatedLines`).
У каталозі панель додає `renderHost` перед сіткою карток, коли модулів ≥ 2 і схему прочитано. Рішення (B3):
`decisionOf` (`open` / `confirmed` / `rejected` / `taken`), `confirmArgs` / `rejectArgs`, `confirmBlock` (кандидат з
припущеним порядком «день/місяць» не підтверджується), `savedRelationViews`, `rejectedRelationViews`, `relatedLine`
(рядок «Зв'язано з: …» `p.ewmc-related[data-related-for]` на картці модуля). Кнопки: `confirm-relation`,
`replace-relation`, `reject-relation`, `clear-relation`, `restore-relation`.
Групи й попередження (B4): `suggestedGroups` (компоненти зв'язності підтверджених зв'язків з ≥ 2 таблиць, `g1`, `g2`…),
`groupsNeedSaving`, `savedGroupViews`, `deleteLinksNote` (текст у картці модуля перед видаленням: `p.ewmc-delete-links[data-delete-links-for]`,
оновлюється разом із `refreshRelatedLines`); кнопки `split-groups` (`setGroups`), `clear-groups`, `reset-links` →
`confirm-reset-links` (`clearRelations`, два кроки).
Читання за зв'язком (перший крок): `linkCoverage` (`table-link-core.js`: рядки з парою за ключем у кожній із двох таблиць, `complete`
для усіченого читання) і `linkCoverageViews` (`table-link-view-core.js`: текст по кожному підтвердженому зв'язку; «перевірте» й непрочитані дані
пропускаються з поясненням). У картці `ul.ewmc-related-stats[data-related-stats-for]` заповнює `fillCoverage` через `setTimeout(0)` після малювання
і з `refreshRelatedLines`; тільки підрахунок, без фільтра й без змін у картках. `removeSource` розпускає групу, що лишилась з однієї таблиці.
Перегляд об'єднання (B5, перший крок): `mergePreview` (`table-link-core.js`: повне зовнішнє з'єднання двох профільних таблиць за ключем,
помилки `bad_key`/`many_many`, дублі заголовків із суфіксом « (Назва таблиці)», перші `sample` рядків) і `mergePreviewView`
(`table-link-view-core.js`: підсумок і зразок для екрана). Кнопка `preview-merge` біля підтвердженого зв'язку (`togglePreview`, `mergeNode`
у `table-link-panel.js`) лише показує блок `.ewmc-links-merge`; жодного `apply`/запису схеми й жодного нового модуля.
Завантаження об'єднаної таблиці: `mergeDownloadView` (усі рядки через `mergePreview` з `sample: Infinity`; неповно прочитане не віддається) і
`tableCsv` (`;`, BOM, CRLF, як в інших вивантаженнях) у `table-link-view-core.js`; кнопка `download-merge` у панелі викликає `download(filename, text)`
(за замовчуванням `downloadText`: blob-посилання, без Tauri). Нічого не пишеться в схему профілю й у таблиці модулів.
Модуль з об'єднаної таблиці: `mergeModuleView` (`table-link-view-core.js`) будує запит `create_dashboard_module` з `templateId: 'merged-table'`
(`MERGED_TEMPLATE_ID`, збігається з Rust) і `customFields` (`label`, `dataType`: `integer`/`real`/`date`/`text` за значеннями, `role`, `aggregation`);
рядки ключуються `c1`, `c2`, …, порожнє — `null`; відмовляє при неповному читанні, >10 000 рядків, >64 стовпців, клітинці >4096. Кнопка
`create-merged-module` у панелі викликає `createModule(request)`, який передає `createMergedModule` каталогу: той самий `invoke('create_dashboard_module', request)`,
далі `loadModules()` (розкладка E4 ставить картку) і сповіщення. Лише `invoke` у каталозі, панель і ядро його не викликають. Нових команд і capabilities немає:
у наявної команди з'явився необов'язковий `customFields`.
Оновлення знімка: `createMergedModule(request, { relationId, rowCount })` після створення чекає `state.syncing` (синхронізацію джерел схеми) і пише знімок
`setSnapshot` (`profile-schema-core.js`, поле `snapshots` схеми профілю: `sourceId`, `relationId`, `builtAt`, `rowCount`; без міграції й команд).
`table-link-snapshot-core.js` (чисте): `snapshotInfo`, `refreshView` (перебудова з поточних вихідних через `mergeModuleView`, порівняння стовпців знімка за назвою й типом,
`countChanges` — додано/зникне/без змін, запит із повною заміною рядків без `rowId`), `refreshSummary`. `table-link-snapshot-panel.js` — DOM: `<details class="ewmc-update ewmc-snapshot">`
на сторінці таблиці-знімка (кнопки `check-snapshot`, `apply-snapshot`, `confirm-snapshot`); `table-link-snapshot-client.js` — `replaceSnapshotRows` (та сама
`replace_dashboard_module_rows` з `expectedUpdatedAt`). Каталог перед перевіркою читає обидві вихідні таблиці наново (`readSnapshotSources`) і після заміни оновлює дату
знімка. Тести — `tests/table-link-snapshot.test.mjs`.

Блок реєстру → основна таблиця (E5): `module-add-columns-core.js` (чисте, без `Object.freeze` на верхньому рівні — інакше виклик лишається у збірці ПВК-lite):
`planAddColumns` (які ролі блоку є, які зіставити з наявним стовпцем за підписом, які додати; ключі `c{n}` далі за наявними; ліміт 64), `bindingsAfterAdd`
(ключі нових стовпців — з відповіді команди за підписом), `confirmPlanBindings`, `addFieldsRequest`, `createUserTableRequest`, `userTables`.
`module-add-columns-client.js` — `saveBlockColumns` (`add_dashboard_module_fields` чи `create_dashboard_module` для `user-table`) і `bindBlockColumns` (синхронізація схеми +
зіставлення ролей одним записом). `module-add-columns-panel.js` — DOM: `<details class="ewmc-update ewmc-addcols">` на картці реєстру (кнопки `add-columns`,
`confirm-add-columns`, галочка `with-optional`; наявні класи, нового CSS немає). Каталог передає в `registryPanel` `columnsBox` і виконує `addBlockColumns`.
Тести — `tests/module-add-columns.test.mjs`.
Картка блока з основної таблиці (E5, крок 4): `module-block-card-core.js` (чисте) — `hasBlockCard` (поки шість карток РВ `legacy:rv-kpi-*`), `rvRow` (значення за ролями →
рядок моделі РВ), `blockCardModel` (перевірка ролей через `availability`, числа — `agg`/`resKind`/`shareOfOps` з `module-adapters/rv-kpi-core.js`, модель виду `kpi` для
`mountChart`). Після додавання блока каталог ставить картку розкладки (`addInstance` з `definitionId` блока і `sourceId` основної таблиці); `renderModule` для такої картки
малює картку блока (`blockCardView`, див. нижче) і не показує «Видалити модуль і дані». `resKind` перенесено в ядро дослівно з rocket.html (тест порівнює текст).
Блоки-діаграми спільних вкладок ПС/РВ (розподіл і динаміка результатів, час доби, активність за днями, тип носія/цілі, боєприпаси, топ-5 підрозділів, повторні цілі,
вогневі бригади): рядки моделі РВ зводяться до рядків службового модуля з полями `category`/`day`/`series`/`value`, малюнок — `chartModel` (ті самі види, що й шаблони).
Описи діаграм будуються ліниво (`charts()`), бо виклики на верхньому рівні лишилися б у збірці ПВК-lite.
Вигляд карток блоків (E5, крок 6): `module-block-card-view.js` — `blockCardView` (окремий `<article class="ewmc-module ewmc-block">` з налаштуваннями за `details.ewmc-block-tools`
«⋯»), `kpiNode` (тон `data-tone`, підпис, число, зміна, рядок плиток, праворуч кільце частки — дуга SVG без пунктиру — або міні-графік; показник займає всю картку без
заголовка), `deltaTone`. Рамка всіх карток розкладки (крім стилю «Пункт керування») — одна тонка лінія без кутиків (`.ewmc-dashboard-grid[data-layout] .ewmc-module`). Модель показника в ядрі доповнено `tone`, `share`, `tiles`, `delta` (зміна з
`computeRvKpis`). `placeBlockCard` ставить нову картку перед карткою основної таблиці, нову таблицю розтягує на 12 колонок. Звичайна картка розкладки ховає `instanceBar`, «Видалити модуль
і дані» й «Структуру таблиці» в те саме меню «⋯» (`.ewmc-card-menu`). Розмір «Мала» (`SIZE_CHOICES`, 2 колонки) малює показник компактно (`.ewmc-block.is-compact`: підпис і число). Вид діаграми й колір картки блока зберігаються в `instance.style.view` і `instance.style.accent` (поля розкладки вже були, міграції немає): `chartViews(definitionId)` дає варіанти виду, `CARD_PALETTES` — кольори (`data-palette` на картці перевизначає `--ewmc-s1…8`, у показника — тон); `blockChoices` малює обидва вибори в «⋯». Діаграми результатів беруть колір за змістом (`RESULT_SLOTS`). Лінії діаграм (`line`, `area`, лінія в `combo`) — плавні: `monotonePath` у `dashboard-module-charts.js` (монотонна кубічна інтерполяція, крива не виходить за значення сусідніх точок); область заливається градієнтом до прозорого (`.ewmc-area-fade`). Стовпчики й смуги (`columnPath`, `barPath`) мають заокруглений кінець даних дугою радіусом до 8 px (не більше половини товщини); у накопиченому стовпці — лише крайній відрізок. На «Моєму дашборді» легенда серій (`.ewmc-legend`) переставлена над малюнком праворуч (`order:-1` у `public/module-styles.css`), позначки круглі. Стилі — `public/module-styles.css` (у ПВК-lite не вбудовуються).
Тести — `tests/module-block-card.test.mjs`.
Карта операцій (E5, крок 9): `coordinates-core.js` (чисте) — `parseCoordinates` (MGRS із кириличними двійниками літер і десяткова пара; `mgrsToLatLon` — те саме перетворення, що вбудоване в `air.html`/`rocket.html`); `rvRow` дістає `coords` з ролі `coordinates`, а `charts()['legacy:strike-map']` у `module-block-card-core.js` будує рядки для виду `map` (`mapModel` у `dashboard-module-charts-core.js`: `latitude`, `longitude`, `label` — номер цілі, `status` — результат). `resultPoints` фарбує точки за результатом (`POINT_TONES`) і складає легенду за кольорами; `mapChart` малює її через `figure({ legendItems, legendColor })`, а понад 12 точок — дрібнішими кружками. `chartViews` для карти порожній (вибору виду немає); `placeBlockCard` ставить карту розміром 6×5. Блоки-переліки (E5, крок 8): `LIST_IDS` у `module-block-card-core.js` — `legacy:records-journal` (`journalModel`, 8 записів, найновіші зверху) і `legacy:data-quality` (`qualityModel`, 10 записів, категорії проблем, `recordIssues`); `blockCardModel` повертає `{ kind: 'list', model }`, `module-block-card-view.js` малює їх `listNode` (класи `.ewmc-bl*` у `public/module-styles.css`). `blockRequirements`/`withBlockRequirements` дають блоку вимоги, яких немає в реєстрі (для якості даних — обов'язкова дата), і каталог використовує їх у `columnsBox`. Шаблони «Зібрати за шаблоном» (E5, крок 7): `module-preset-core.js` (чисте) — `PRESETS` (блоки в порядку дашборда, підписи карток, що відрізняються від РВ), `presetsFor(branch)`,
`planPreset` (один `planAddColumns` на об'єднані обов'язкові ролі всіх блоків і картки, яких ще немає на таблиці), `placePreset` (по черзі `placeBlockCard`, без повторів);
`module-preset-panel.js` — розділ `details.ewmc-preset` у вікні «Каталог модулів» (наявні класи `ewmc-update`, без нового CSS); запис — `assemblePreset` у `dashboard-module-catalog.js`
(стовпці → ролі → одна зміна розкладки). Назва картки (`instance.title`), відмінна від назви визначення, стає підписом показника (`blockCardModel({ title })`). Тести — `tests/module-preset.test.mjs`.
CSS — `.ewmc-links*` у `dashboard-module-catalog.css`. Тести — `tests/table-link-view.test.mjs`
(логіка й текстові контракти: імпорт, відсутність `invoke`, `innerHTML`, запису схеми).

