---
name: run-easywar
description: Build, run, and drive EasyWAR (Tauri 2 desktop app with a Vite frontend - launcher, ПС and РВіА modules). Use when asked to start EasyWAR, run its tests, build it, take a screenshot of its UI, load a table into a dashboard, open a mission card or 3D munition model, or otherwise interact with the running app in a browser or in the real desktop window.
---

EasyWAR is a Tauri 2 app whose whole UI is a Vite multi-page frontend (`index.html` launcher, `air.html` ПС, `rocket.html` РВіА). The agent path is: build the frontend, serve `dist/` with `vite preview`, and drive it with **`.claude/skills/run-easywar/driver.mjs`**. That is a Playwright/Chromium REPL that reads one command per stdin line and writes screenshots to `/tmp/easywar-shots/`. For what exists only in the desktop shell (native file dialog, profiles, backup, updates, Signal), build the debug binary and drive the real WebKitGTK window under Xvfb with **`.claude/skills/run-easywar/desktop.sh`** (xdotool clicks plus full-screen screenshots). Test tables come from **`.claude/skills/run-easywar/fixtures.py`**: synthetic data only, never real operational tables.

All paths are relative to the repo root.

## Prerequisites

Ubuntu packages: the four Tauri libraries match CI and `.claude/hooks/session-start.sh`; `xvfb xdotool imagemagick` are only for the desktop path. In a root container, drop `sudo`.

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libayatana-appindicator3-dev xvfb xdotool imagemagick
```

This container already had Node 22, Rust/cargo 1.94, `python3` with `openpyxl`, a global `playwright` npm package, and Chromium at `/opt/pw-browsers/chromium`. The driver loads `playwright` from the project first, then from `npm root -g`.

## Setup

```bash
npm install --no-save --no-audit --no-fund
python3 .claude/skills/run-easywar/fixtures.py
```

`fixtures.py` fills the empty base templates (`src-tauri/resources/base-tables/`) with 240 deterministic fake rows each and writes `/tmp/easywar-fixtures/air.xlsx` and `/tmp/easywar-fixtures/rocket.xlsx`. The rows use «Тестове N» places, TS- numbers and valid 37U MGRS squares. Pass a directory as the first argument to write elsewhere. Never commit the generated XLSX.

## Build

```bash
EASYWAR_EMBED_EASYWIKI=1 npm run build   # the flag copies hangar/ (ангар і гараж, ≈330 MB) into dist/hangar; the installer ships it as a separate package instead
```

This writes the frontend to `dist/`. For the desktop path, also build the debug binary (about 1 min with a warm cargo cache):

```bash
npm run tauri build -- --debug --no-bundle
```

The binary lands at `src-tauri/target/debug/easywar`.

## Run (agent path): browser + driver

Start the preview server and poll until it answers:

```bash
lsof -ti:4173 -sTCP:LISTEN | xargs -r kill
nohup npx vite preview --port 4173 --strictPort >/tmp/easywar-preview.log 2>&1 &
timeout 30 bash -c 'until curl -sf http://localhost:4173/ >/dev/null; do sleep .5; done'
```

One representative flow: launcher → ПС module → load a table (the module switches to «База даних», 240 rows) → GBU-39 mission card with its 3D model → turn the model.

```bash
node .claude/skills/run-easywar/driver.mjs --reduced-motion <<'EOF'
open index.html
wait-for .branch-card[data-branch=air]
ss launcher
click .branch-card[data-branch=air]
frame air
load /tmp/easywar-fixtures/air.xlsx
wait 1500
ss air-database
passport GBU-39
wait 1500
ss-el .mw-stage gbu39-3d
drag 160
wait 1000
ss-el .mw-stage gbu39-3d-turned
errors
EOF
```

Expected output: `rows 240`, `passport GBU-39 3d: true`. `errors` should show only the launcher's favicon 404 (see Gotchas). Look at the PNGs in `/tmp/easywar-shots/`.

A module can also be opened directly, without the launcher and its iframe:

```bash
node .claude/skills/run-easywar/driver.mjs <<'EOF'
open rocket.html
load /tmp/easywar-fixtures/rocket.xlsx
wait 2000
ss rocket-dashboard
text .kpi-grid
EOF
```

For step-by-step work, keep the driver open in tmux and poll for each command's echo:

```bash
tmux new-session -d -s ew -x 200 -y 50
tmux send-keys -t ew 'node .claude/skills/run-easywar/driver.mjs --reduced-motion' Enter
timeout 30 bash -c 'until tmux capture-pane -t ew -p | grep -q "^ready"; do sleep .2; done'
tmux send-keys -t ew 'open air.html' Enter
timeout 30 bash -c 'until tmux capture-pane -t ew -p | grep -q "^url"; do sleep .2; done'
tmux send-keys -t ew 'load /tmp/easywar-fixtures/air.xlsx' Enter
timeout 30 bash -c 'until tmux capture-pane -t ew -p | grep -q "^rows"; do sleep .2; done'
tmux capture-pane -t ew -p | grep -v '^$' | tail -4
tmux send-keys -t ew 'quit' Enter
tmux kill-session -t ew
```

Stop the preview server when done:

```bash
lsof -ti:4173 -sTCP:LISTEN | xargs -r kill
```

Driver options:
- `--url` (default `http://localhost:4173/`, or `$EASYWAR_URL`);
- `--reduced-motion`;
- `--width 1600` and `--height 1000`;
- `--scale 1`;
- `--shots /tmp/easywar-shots`;
- `--init <file>`: a script that runs in every frame before the page's own code (`context.addInitScript`), e.g. the easyBASE command mock below;
- `CHROMIUM_PATH` env var to use another Chromium.

The driver echoes every line as `> cmd`. A failing command prints `error: …` and the run continues.

| command | what it does |
|---|---|
| `open <page>` | go to `index.html` / `air.html` / `rocket.html` (relative to `--url`); context = page |
| `frame <air\|rocket\|main>` | switch context into the launcher's `#frame-air` / `#frame-rocket` iframe, or back |
| `load <xlsx>` | connect a table in the current module through `window.__AV.connect`, the same path as «Відкрити таблицю…»; prints `rows N` |
| `passport <munition>` | open the mission card for the first row whose munition contains the text; waits for the 3D stage; prints `3d: true/false` |
| `drag <dx>` | drag the 3D model horizontally by dx px (turns it) |
| `click <sel>` / `fill <sel> <text>` / `press <key>` | Playwright actions in the current context |
| `wait <ms>` / `wait-for <sel>` | fixed pause / wait for a selector (20 s) |
| `text <sel>` / `eval <js>` | print innerText / result of a JS expression in the current context |
| `ss [name]` / `ss-el <sel> [name]` | screenshot of the viewport / of one element → `/tmp/easywar-shots/<name>.png` |
| `errors` | page errors, console errors and HTTP ≥ 400 responses collected so far |
| `quit` | close the browser (also happens at end of stdin) |

## easyBASE in the browser: command mock and smoke

easyBASE (`workspace/app.html?app=easybase`) reads table folders only through Tauri commands, so in a plain browser it shows a note and nothing else. `easybase-mock.mjs` builds the synthetic folder (`tests/fixtures/easybase-synthetic.mjs`), reads it with the real Rust reader (`cargo run --example excel_form_contract_runner`, through `tests/helpers/easybase-reader.mjs`) and writes `/tmp/easywar-easybase-mock.js`. That script sets `window.__TAURI_INTERNALS__ = { invoke }` and answers what the page asks: `table_repo_list_folders`, `table_repo_scan`, `excel_form_inspect`, `excel_form_read`, `excel_form_check_extras`, `excel_form_folder_journal`, `excel_form_history` (empty), `table_repo_open_in_editor` (does nothing), `collective_share_inbox` (`{code:'none'}`, for the EasyFLY poller) and `profile_data_get/set/remove/list` (in memory). Any other command fails with «Макет easyBASE: команда … недоступна» and is listed in `__EASYBASE_MOCK__.unknown`. Synthetic data only; the generated file stays in `/tmp` and is never committed, and nothing under `src/` refers to it (`tests/easybase-boundaries.test.mjs`).

```bash
CARGO_TARGET_DIR=src-tauri/target node .claude/skills/run-easywar/easybase-mock.mjs   # ~1 s warm, minutes on a cold cargo
npm run build && nohup npx vite preview --port 4173 --strictPort >/tmp/easywar-preview.log 2>&1 &
node .claude/skills/run-easywar/driver.mjs --init /tmp/easywar-easybase-mock.js --width 1440 --height 900 <<'EOF'
open workspace/app.html?app=easybase
wait-for #eb-grid .eb-mod
wait 1500
ss easybase-dashboard
eval window.__EASYBASE_MOCK__.unknown
EOF
```

Mock switches live in `window.__EASYBASE_MOCK__` (and in the tab's sessionStorage, so they and the in-memory profile survive a reload): `.set({ locked, readError, stale, delay, stray })`, `.reset()`, `.calls`, `.unknown`, `.dump()` (the profile records), `.stray`. The same from the address: `&ebmock=locked,error,stale,slow,stray`.
- `locked: true` — `profile_data_*` fail like Rust before the profile is opened: the dashboard shows «Розклад дашборда не збережеться…» and keeps the layout in memory only.
- `readError: true` (the fuel book) or a file name — `excel_form_inspect/read` fail for that file. The shared folder read caches good files, so set it **before** a reload.
- `stale: true` or a file name — `table_repo_scan` reports a newer time and size for the file. Set it **after** the first read, then `window.dispatchEvent(new Event('focus'))`: the file's modules turn «Дані застаріли…».
- `delay: 1500` — every command except `profile_data_*` answers late, so «Дані завантажуються…» stays on screen.
- `stray: true` (smoke only) — `excel_form_read` returns one leave date of 09.02.2016 for one synthetic person (a record whose leave sits between the others), so «Весь доступний період» keeps its range and shows «Не враховано 1 дату — вона далеко від решти даних.» with «Показати». `.stray` says which record and what the list row must read (computed by the generator with the easyBASE core). Set it **before** a reload.

`easybase-smoke.mjs` is the P4/P5/P6 smoke of the real dashboard (ported from the prototype's `proto/test/smoke.mjs`). It walks the default layout, the four periods and a chosen range, the «Весь доступний період» note and «Показати» list of unaccounted dates (switch `stray`; Enter and Space on the disclosure, `aria-expanded`, focus kept, no note in other periods), a card's own period, two click filters and «Скинути всі», the «⋯» menu (arrow keys, Tab trap, Escape, size, view, style, colour, background), «Таблицею», copies up to the limit (the 5th is refused with the exact text), the catalog (every filter count, search, empty search, place a module), «Картка підрозділу», the carousel (buttons, dots, keys, switch, countdown `наступний через M:SS`; the `clock` run pauses the page clock and checks the one-minute turn), tabs (arrows, Home, End; `tab=tables` without `mode` opens «Льотний склад»; `focus=fuel` lights the fuel card), the constructor (`.ws-easybase[data-mode="edit"]`; «⠿», «←», «→» and arrow keys with the edge messages; a mouse drag with the ghost and the «Модуль стане тут» placeholder, Escape mid-drag, a drop outside the grid, auto-scroll of `#ws-container` near the edges; a drag from the catalog, docked on wide screens and a drawer on narrow ones; on the phone the drags are real touches sent with CDP `Input.dispatchTouchEvent` and the page must see `pointerType` `touch`; «Прийняти зміни?» with exact texts, button order, Tab trap, Escape = «Редагувати далі», «Не приймати» restoring the layout, «Прийняти» surviving a reload; unaccepted changes are not written; the folder tabs and «← Розділи» ask first; «Повернути типовий дашборд» asks and is undone by «Не приймати»; under «зменшити рух» no animation runs while dragging), «Льотний склад» with dashboard filters (two chips from the dashboard show up there with «Скинути всі», the people count equals the `kpi-people` card with and without filters, focus goes to the search after «Скинути всі», the search «майор» finds «м-р»), «Файли» (tile states from the exact E1/E2 set, «Використовують модулі: …», format icons; an opened file has the «Стовпці» panel above the record editor: `aria-expanded`, state chips, «приховано», the exact phones note, no phone text, «Підтвердити» / «Це не вона» moving focus to the other button of the same column and writing `decisions.roles` into the folder document; «Видалити стовпець…» in that panel opens the same warning inside `.ws-tables-dialogs` with a Tab trap, Escape returns focus, «Видалити стовпець» moves focus to «Повернути» and writes `decisions.hiddenColumns`, and no file write command is called; the synthetic `.doc` tile shows «Word 97–2003 не читається» and only «Відкрити в EasyDoc»), the catalog's «За стовпцями» view (the «Модулі» / «За стовпцями» toggle with `aria-pressed`; on the wide screen «Видалити стовпець…» opens an `alertdialog` that ends with the exact «У файлі «…» стовпець лишається: EasyWAR ваш файл не змінює.», Escape returns focus, «Видалити стовпець» moves the column to «Приховані в easyBASE» and writes `decisions.hiddenColumns`, «Повернути» brings it back, and no file write command is called; inside the constructor «Додати стовпці…» for «Справність техніки» keeps the main-table choice `aria-disabled` and says why without closing, «Строки перевірок» added to the main table is placed with «Немає даних», the §1.9 hint and «Відкрити в EasyGreen» calling `table_repo_open_in_editor`, and «Не приймати» removes both the columns and the module; on narrower screens the warning fits with a Tab trap, and under `pointer:coarse` the table select and the add-columns choices are at least 44 px), table links (the «Зв’язати» strip only under a unit filter, «Не зв’язувати», the «Зв’язки таблиць» drawer opened from the «Зв’язки» card and, once the link is decided, from the fuel card's «⋯» menu; the drawer starts with the card's numbers and the dashboard filter; «Повернути пропозицію», the unit-number dialog, «Зв’язати», «Розірвати», «Відкрити запис»), the loading / read error / stale states, reload from the in-memory profile, the locked profile, toasts reaching the live region, no `службового користування` / `ДСК`, phone-shaped values or personal columns in `document.body.innerText`, no sideways scroll, no overlap in the black header, and no console errors except the favicon 404. The workspace page itself does not scroll: `#ws-container` (`position: fixed; overflow: auto`) does, so scroll it, not `window`, when a check needs another part of the dashboard. On the Vite dev server it also mounts the «Мій дашборд» strip (`/workspace/tables-mine.js`) and checks that its six tiles equal the KPI cards, and it checks that a background `view.refresh()` (what `tables.js` calls after a write on «Файли» or an EasyFLY poll) keeps focus and every typed letter in a card field, in «Прийняти зміни?» and in the «⋯» menu (a route adds one line to `/workspace/tables.js` that exposes the view); in the built preview those modules have hashed names, so these steps are skipped with a note.

```bash
node .claude/skills/run-easywar/easybase-smoke.mjs --url http://localhost:4173/ --shots /tmp/easywar-shots/easybase
node .claude/skills/run-easywar/easybase-smoke.mjs --only wide,phone          # some runs
node .claude/skills/run-easywar/easybase-smoke.mjs --width 1280 --height 720   # one custom screen
node .claude/skills/run-easywar/easybase-smoke.mjs --reduced-motion            # every run with «зменшити рух»
SMOKE_VERBOSE=1 node .claude/skills/run-easywar/easybase-smoke.mjs --only wide # full Playwright call log on failure
```

Runs: `wide` 1440×900 (full walk), `laptop` 1180×800, `small` 1024×700, `phone` 390×844, `reduced` (1440, reduced motion), `clock` (1440, paused page clock). Every run installs the page clock at 2026-12-07 09:00 Kyiv time, the synthetic «today». It prints `ok`/`FAIL` per run with step and assertion counts and the screenshot list, and exits 0 when everything passed, 1 on any failure (screenshot `fail-<run>.png`), 2 when the mock file is missing. CI does not run it: it needs Chromium, a built or served frontend and the mock.

## Run (agent path): real desktop window

Needs the debug binary from Build. The window fills a 1440×900 Xvfb screen at 0,0, so the coordinates below are stable. Each `start` uses throwaway XDG dirs under `/tmp/easywar-desktop/home`, so the app starts from a clean state and never touches `~/.config/com.hellwikcoop.easywar`.

```bash
D=.claude/skills/run-easywar/desktop.sh
$D start
$D ss desktop-launcher
$D click 583 528
sleep 4
$D click 128 655
$D open-file /tmp/easywar-fixtures/air.xlsx
sleep 6
$D ss desktop-air-loaded
$D click 700 825
sleep 9
$D scroll 720 500 10
sleep 4
$D ss desktop-passport-3d
$D stop
```

The script above does this:
- `583 528` is the «Повітряні сили» card on the launcher. The module takes a few seconds to load; a click sent earlier is lost.
- `128 655` is «Відкрити таблицю…» in the empty ПС module; it opens the GTK file dialog.
- `open-file` waits for the dialog window (`Select File`), then types the path into it (Ctrl+L, path, Enter). If the dialog never appears, it exits 1 instead of typing into the app.
- After loading, the module shows «База даних» with 240 rows.
- `700 825` is a table row (with the fixture data, operation №235, GBU-39); clicking it opens its mission card.
- The scroll brings «Схема боєприпасу» (the 3D model) into view.

Screenshots go to `/tmp/easywar-shots/` and the app log to `/tmp/easywar-desktop/app.log`. Other subcommands: `key <xdotool key>` and `type <text>`. `EASYWAR_DISPLAY` (default `:99`) and `EASYWAR_SHOTS` override the display and the screenshot directory.

## Run (human path)

`./script/build_and_run.sh` wraps `npm run tauri dev` (Vite dev server plus a desktop window; stop with Ctrl-C). It was not exercised headless here; use the desktop path above instead.

## Test

These are the same checks as the CI `checks` job:

```bash
node script/release_version.mjs
npm run test:unit
npm run build
```

`npm run test:unit` → 116 tests, all pass. It includes the XLSX contract test, which runs `cargo run --example xlsx_contract_runner` (warm after the session hook).

## Gotchas

- **Launcher modules are iframes.** After clicking `.branch-card[data-branch=air]`, selectors and `load` only work after `frame air`. Alternatively, `open air.html` skips the launcher.
- **The browser build hides desktop-only UI.** The launcher's «Профілі / Резервна копія / Оновлення / Signal» buttons only render in the Tauri shell. The SQLite dashboard source says «Доступно лише в десктоп-застосунку». To see or test them, use `desktop.sh`.
- **3D runs on software WebGL, and it is slow.** The driver passes `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist` so WebGL does not depend on a GPU; in this container WebGL2 and the 3D stage worked even without those flags. Frames lag, so screenshots taken during the wing-deploy animation land on arbitrary frames. Use `--reduced-motion` (static pose, wings open) and `drag` for other angles.
- **`ss-el` clips by bounding box** instead of using Playwright's element screenshot. That is instant; an element screenshot of the 3D stage waited ~3.3 s for the running render loop to look "stable".
- **After `open index.html`, `errors` lists `console: Failed to load resource: the server responded with a status of 404 (Not Found)`** with no URL. It is `/favicon.ico`: the launcher has no `<link rel="icon">`, while `air.html` and `rocket.html` inline theirs. It is harmless; every other entry is real.
- **Fixture MGRS must be valid 100 km squares.** Random letter pairs put points thousands of km away, and the dashboard map zooms out to fit them. `fixtures.py` only uses 37U C–F × P–Q (about 48–49.5° N).
- **No CDP in WebKitGTK.** The desktop shell can only be driven by screen coordinates, keys and screenshots. Run web-side logic (selectors, `eval`) through `driver.mjs`; it is the same frontend code.
- **The desktop window paints late.** It appears white and the launcher paints 5–10 s later with a cold cache. `desktop.sh start` waits until the screen has contrast. After the file dialog closes, the loaded table repaints about 3 s later; a mission card takes about 5–9 s after the click. Earlier screenshots show the old screen (for example, the empty «Відкрийте таблицю…» state) or only the blurred backdrop, even though the app has already moved on.
- **`open-file` only knows the «Select File» dialog.** Dialogs opened by profile binding («Прив'язати таблицю…», «Наші втрати…») have a Ukrainian title, so `open-file` exits 1 with «немає діалогу». The dialog is open anyway: send `$D key ctrl+l`, then type the path with a slow delay (`DISPLAY=:99 xdotool type --delay 160 -- '/tmp/x.xlsx'`), then `Return`. At the default 20 ms delay GTK's inline path completion garbles longer paths («/tmp/zownloss.xlsxwnloss.xlsx»); a short path directly under `/tmp` with Latin letters is the most reliable.
- **Harmless desktop log noise:** `libEGL warning: DRI3 error: Could not get DRI3 device` and `dconf-WARNING … Failed to execute child process "dbus-launch"`.

## Troubleshooting

- **`Error: Port 4173 is already in use`** from `vite preview --strictPort`: an older preview server is still running. Run `lsof -ti:4173 -sTCP:LISTEN | xargs -r kill`, then start again.
- **`xdpyinfo: command not found`** while waiting for Xvfb: it is not installed here. `desktop.sh` polls with `xdotool getdisplaygeometry` instead.
- **`немає src-tauri/target/debug/easywar`** from `desktop.sh start`: run `npm run tauri build -- --debug --no-bundle` first.
- **Desktop screenshot is all white or all black:** the webview has not painted yet. Wait and take the screenshot again; `start` already does this for the launcher.
