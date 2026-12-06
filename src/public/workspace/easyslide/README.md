# EasySlide (прототип) — веб-збірка DeckCraft

Редактор презентацій для EasyWAR (прототип), підключений до «Робочого середовища» → «Офіс».

| Файл | Що це |
|---|---|
| `deckcraft-web.js`, `deckcraft-web_bg.wasm` | Веб-збірка застосунку `apps/deckcraft-web` з DeckCraft 0.8.0 (архів `deckcraft-main`, github.com/storytold/deckcraft), зібрана `wasm-bindgen` 0.2.129 (`--target web --weak-refs`), без `wasm-opt` |
| `licenses/DeckCraft-*` | Ліцензія DeckCraft: MIT OR Apache-2.0, і його NOTICE |
| `licenses/Inter-OFL.txt`, `licenses/BIZUDPGothic-OFL.txt` | Шрифти, вбудовані у збірку (craft-fonts, ревізія 43913056ce82a3fdad0ef69f6b88d1dc922a8104), SIL OFL 1.1 |

База коду — main DeckCraft на коміті e5a407d6 (найпізніший перед правками EasyWAR від 20.10, на
який патчі лягають без конфліктів; тег v0.8.0 — ні).

Логотипи ArtCraft не входять у збірку й під ліцензію MIT/Apache не підпадають.

## Що змінено в коді DeckCraft

Патч `script/easyslide/easyslide-web.patch`:

- `apps/deckcraft-web/src/web.rs` — якщо сторінка визначає `window.easyslideHost`, редактор
  починає з порожньої презентації, відкриває файли через `easyslideHost.open(purpose)`, зберігає
  через `easyslideHost.save(name, bytes)` (системні вікна EasyWAR замість вибору файлу й
  завантаження браузера) і повідомляє `easyslideHost.setState(dirty, title)`; після підтвердженого
  збереження `.pptx` знімає позначку змін.
- `crates/engine/src/recovery.rs` — без `std::process::id()` у WASM (інакше редактор падає).
- `crates/ui-egui/src/lib.rs` — у веб-збірці «Зберегти» пропонує `.pptx`, а не `.deckcraft`.
- Український інтерфейс: `apps/deckcraft-web/src/uk.rs` ставить перекладач у гачок egui
  (`egui::l10n`, патч `script/easyslide/egui-l10n.patch` до egui 0.36.2, підключеного через
  `[patch.crates-io]` з `vendor/egui`). egui пропускає крізь нього підписи, кнопки, підказки й текст
  `Painter` перед розкладкою; текст, який редагують (`TextEdit`, вміст слайдів), не перекладається.
  Словник — `script/easyslide/uk.tsv` (≈1750 рядків і ≈90 шаблонів із `{}`), у таблиці Rust його
  перетворює `script/easyslide/l10n.mjs`. Ширину стрічкових кнопок і вкладок
  (`crates/ui-egui/src/widgets.rs`, `ribbon.rs`, `status.rs`) DeckCraft міряє за перекладеним текстом.

Патч `script/easyslide/easyslide-mark.patch` — емблема EasySlide ліворуч у шапці перед панеллю
швидкого доступу (модуль `script/office-marks/easywar_mark.rs`, пікселі `easyslide-mark.rgba`).

Міст і запуск — `src/workspace/easyslide/` (`app.js`, `host-core.js`), див. `docs/UNIFIED_FRONTEND.md`.

## Перезбірка

`script/easyslide/build.sh <deckcraft-main> <craft-fonts>` — лише в окремій теці поза репозиторієм.
Під час роботи застосунку нічого не завантажується з мережі.

SHA-256 цієї збірки:

```
a45ce4922477b0fa193fe0407506d86db97b4a96ecbec7d0ae20b10d4dbb5e1f  deckcraft-web.js
1fc65f2d1419ff98503bd6c98691c12851ca10aa6320c9cb396ee141359115cb  deckcraft-web_bg.wasm
```
