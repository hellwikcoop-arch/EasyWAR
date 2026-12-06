#!/usr/bin/env bash
# EasyDoc (прототип): збирає веб-версію WordCraft (WASM) з наших правок і кладе її в
# src/public/workspace/easydoc/, звідки Vite копіює її в збірку. Мережа потрібна лише під час збірки
# (залежності cargo); готовий редактор працює офлайн.
#
#   script/build_easydoc.sh <тека з розпакованим wordcraft-main>
#
# Потрібні: rustup-ціль wasm32-unknown-unknown і wasm-bindgen-cli тієї версії, що в Cargo.lock
# WordCraft (0.2.129). Чужий код не змінюється на місці: копіюється в тимчасову теку, туди
# накладаються script/easydoc/wordcraft-web.patch (міст до EasyWAR, українська) і
# script/easydoc/easydoc-branding.patch (без вікна «Про WordCraft», вкладок Contributors/Models,
# Discord і зовнішніх посилань; типове ім'я автора «Користувач EasyDoc»). У перекладі uk.tsv назва
# WordCraft у видимих рядках замінюється на EasyDoc. Атрибуція WordCraft (MIT/Apache-2.0) лишається
# в licenses/ поруч зі збіркою і в пункті «Ліцензії» EasyWAR.
#
# Перевірена база: storytold/wordcraft 9b4b948c6ecf29401e01ad58626d3c1983b83770 (версія 0.8.0).
set -euo pipefail

src="${1:?вкажіть теку з розпакованим wordcraft-main}"
repo="$(cd "$(dirname "$0")/.." && pwd)"
out="$repo/src/public/workspace/easydoc"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cp -R "$src" "$work/wordcraft"
patch -d "$work/wordcraft" -p1 < "$repo/script/easydoc/wordcraft-web.patch"
patch -d "$work/wordcraft" -p1 < "$repo/script/easydoc/easydoc-branding.patch"
# Емблема EasyDoc у шапці (script/office-marks: модуль egui і пікселі емблеми).
patch -d "$work/wordcraft" -p1 < "$repo/script/easydoc/easydoc-mark.patch"
cp "$repo/script/office-marks/easywar_mark.rs" "$work/wordcraft/crates/ui-egui/src/"
cp "$repo/script/office-marks/easydoc-mark.rgba" "$work/wordcraft/crates/ui-egui/src/easywar_mark.rgba"
# Лише переклад (третя колонка), ключі англійською лишаються як є.
uk="$work/wordcraft/crates/ui-egui/src/i18n/uk.tsv"
awk -F'\t' 'BEGIN{OFS="\t"} /^#/ {print; next} NF>=3 {gsub(/WordCraft/, "EasyDoc", $3)} {print}' "$uk" > "$uk.new" && mv "$uk.new" "$uk"
(cd "$work/wordcraft" && CARGO_TARGET_DIR="${EASYDOC_TARGET_DIR:-$work/target}" \
  cargo build --locked --release -p wordcraft-web --target wasm32-unknown-unknown)
wasm-bindgen --target web --no-typescript --remove-name-section --remove-producers-section --out-dir "$work/web" \
  "${EASYDOC_TARGET_DIR:-$work/target}/wasm32-unknown-unknown/release/wordcraft-web.wasm"
# wasm-opt (перевірено binaryen 132; старий wasm-opt 108 з apt ламає таблицю посилань — редактор не запускається з «WebAssembly.Table.grow()»).
if command -v wasm-opt >/dev/null; then
  wasm-opt -Oz --enable-bulk-memory --enable-nontrapping-float-to-int \
    -o "$work/web/wordcraft-web_bg.wasm" "$work/web/wordcraft-web_bg.wasm"
fi
cp "$work/web/wordcraft-web.js" "$work/web/wordcraft-web_bg.wasm" "$out/"
echo "EasyDoc зібрано: $out"
