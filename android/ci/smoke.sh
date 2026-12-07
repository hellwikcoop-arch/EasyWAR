#!/usr/bin/env bash
# Регресійний прогін EasyFLY на емуляторі Android (CI, .github/workflows/easyfly-android.yml).
# Ставить APK начисто, відкриває застосунок, перевіряє екран сховища, створює сховище
# синтетичною фразою і перевіряє, що застосунок відкрився. Збирає скриншоти, logcat,
# дерево інтерфейсу і пише звіт report.md. Ненульовий код — якщо хоч одна перевірка впала.
#
# Використання: android/ci/smoke.sh <шлях до APK> <тека для звіту>
# Потрібно: запущений емулятор або пристрій, видимий через adb.
set -uo pipefail

# Кожен виклик adb обмежено в часі: якщо емулятор зник, прогін має впасти з поясненням,
# а не висіти на «waiting for device» до тайм-ауту кроку.
ADB_BIN=$(command -v adb)
adb() { timeout 90 "$ADB_BIN" "$@"; }
alive() { [ "$(adb get-state 2>/dev/null | tr -d '\r')" = "device" ]; }

APK="$1"
OUT="$2"
PKG="ua.easywar.easyfly"
# Синтетична фраза лише для тесту на чистому емуляторі: це не секрет.
PHRASE="ci-synthetic-phrase-2026-easyfly"
mkdir -p "$OUT"

failures=0
rows=()
check() { # check <назва> <0|1> <деталі>
  if [ "$2" = "0" ]; then rows+=("| ✅ | $1 | $3 |"); else rows+=("| ❌ | $1 | $3 |"); failures=$((failures + 1)); fi
}
dump_ui() { # dump_ui <ім'я>
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb pull /sdcard/ui.xml "$OUT/$1.xml" >/dev/null 2>&1 || : > "$OUT/$1.xml"
}
shot() { adb exec-out screencap -p > "$OUT/$1.png" 2>/dev/null || true; }
has() { grep -qF -- "$2" "$OUT/$1.xml"; }
report() {
  {
    echo "## EasyFLY Android: регресійний прогін на емуляторі"
    echo
    echo "APK: \`$(basename "$APK")\` · пристрій: $(adb shell getprop ro.product.model 2>/dev/null | tr -d '\r'), Android $(adb shell getprop ro.build.version.release 2>/dev/null | tr -d '\r')"
    echo
    echo "| | Перевірка | Деталі |"
    echo "|---|---|---|"
    printf '%s\n' "${rows[@]}"
    echo
    if [ "$failures" = "0" ]; then echo "**Усі перевірки пройдено.**"; else echo "**Не пройдено перевірок: $failures.** Скриншоти, logcat і дерева інтерфейсу — в артефакті прогону."; fi
  } > "$OUT/report.md"
  cat "$OUT/report.md"
}
lost() { # lost <етап>: якщо пристрій зник з adb, записати це як перевірку, що впала, і завершити звіт
  alive && return 0
  procs=$(pgrep -fc 'qemu-system|emulator -avd' || true)
  check "Пристрій видимий через adb ($1)" 1 "adb get-state: $(adb get-state 2>&1 | tr -d '\r' | head -1); процесів емулятора на хості: ${procs:-0} (деталі — out/diag)"
  report
  exit 1
}

adb uninstall "$PKG" >/dev/null 2>&1 || true
if adb install -r "$APK" > "$OUT/install.txt" 2>&1; then
  check "Встановлення APK" 0 "$(tail -1 "$OUT/install.txt")"
else
  check "Встановлення APK" 1 "$(tail -1 "$OUT/install.txt")"
fi

lost "після встановлення APK"
perms=$(adb shell dumpsys package "$PKG" | grep -c "android.permission.INTERNET" || true)
check "Немає дозволу INTERNET" "$([ "$perms" = "0" ] && echo 0 || echo 1)" "згадок у dumpsys: $perms"

adb logcat -c
start=$(adb shell am start -W -n "$PKG/.MainActivity" 2>&1)
total=$(printf '%s\n' "$start" | sed -n 's/^TotalTime: *//p' | tr -d '\r')
check "Запуск активності" "$(printf '%s' "$start" | grep -q 'Status: ok' && echo 0 || echo 1)" "холодний старт ${total:-?} мс"

# Зонд WebView через DevTools (debug-APK налагоджуваний): винятки JS, консоль, стан документа,
# доступність localStorage/IndexedDB. Перезавантажує сторінку, тому йде до сценарію.
sleep 8
lost "після запуску активності"
# Знімок logcat одразу після запуску: якщо емулятор зникне пізніше, хоч щось залишиться.
adb logcat -d > "$OUT/logcat-start.txt" 2>/dev/null || true
wpid=$(adb shell pidof "$PKG" | tr -d '\r')
if [ -n "$wpid" ] && adb forward tcp:9222 "localabstract:webview_devtools_remote_$wpid" >/dev/null 2>&1; then
  node "$(dirname "$0")/webview-probe.mjs" 9222 "$OUT/probe.json" > /dev/null
  probe=$(node -e '
    const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    if (!r.ok) { console.log("1|зонд не спрацював: " + String(r.error).split("\n")[0]); process.exit(); }
    const s = r.state;
    const bad = r.exceptions.length > 0 || s.bodyLength < 200 || s.idbOpen !== "ok" || s.localStorage !== "ok";
    console.log((bad ? 1 : 0) + "|" + `body ${s.bodyLength} симв., винятків ${r.exceptions.length}, IndexedDB: ${s.idbOpen}, localStorage: ${s.localStorage}, secure: ${s.secure}, origin: ${s.origin} (probe.json)`);
  ' "$OUT/probe.json")
  check "Стан сторінки у WebView (зонд DevTools)" "${probe%%|*}" "${probe#*|}"
else
  check "Стан сторінки у WebView (зонд DevTools)" 1 "немає сокета налагодження WebView (pid ${wpid:-немає})"
fi

# Сторінка вантажиться з assets і розгортає Vite-бандл: даємо їй час.
lock_ok=1
for _ in $(seq 1 30); do
  dump_ui lock
  if has lock "Створити сховище"; then lock_ok=0; break; fi
  sleep 2
done
shot 1-lock
check "Екран сховища (кнопка «Створити сховище»)" "$lock_ok" "дерево: lock.xml, скриншот: 1-lock.png"
if [ "$lock_ok" != "0" ] || has lock "Сховище браузера недоступне"; then mem=1; else mem=0; fi
check "Сховище WebView доступне (немає попередження про пам'ять)" "$mem" "IndexedDB/localStorage у WebView"

# Створення сховища: заповнюємо обидва поля і надсилаємо форму через DevTools (введення з
# клавіатури емулятора ненадійне: IME ріже рядки). Далі працює справжня логіка сторінки.
fill=$(node "$(dirname "$0")/webview-eval.mjs" 9222 "(() => {
  const [a, b] = document.querySelectorAll('input[type=password]');
  if (!a || !b) return 'немає полів';
  a.value = '$PHRASE'; b.value = '$PHRASE';
  document.querySelector('form').requestSubmit();
  return 'надіслано';
})()" 2>&1)
echo "заповнення форми: $fill"
app_ok=1
for _ in $(seq 1 30); do
  sleep 2
  dump_ui app
  if [ "$lock_ok" = "0" ] && ! has app "Створити сховище" && ! has app "Створюю"; then app_ok=0; break; fi
  [ "$lock_ok" = "0" ] || break
done
shot 2-app
if [ "$app_ok" = "0" ]; then
  mounted=$(node "$(dirname "$0")/webview-eval.mjs" 9222 "String(!!document.querySelector('.efp-easyfly') && document.querySelector('.efp-easyfly').innerText.length > 20)" 2>&1)
  [ "$mounted" = "true" ] || app_ok=1
fi
detail="дерево: app.xml, скриншот: 2-app.png"
if [ "$lock_ok" != "0" ]; then detail="пропущено: екран сховища не з'явився"; fi
if has app "Фрази не збігаються"; then detail="форма відповіла «Фрази не збігаються»"; fi
if [ "$app_ok" != "0" ] && [ "${mounted:-}" != "" ] && [ "$mounted" != "true" ]; then detail="екран блокування зник, але EasyFLY не змонтовано: $mounted"; fi
if [ "$app_ok" != "0" ] && [ "$fill" != "надіслано" ]; then detail="форму не заповнено: $fill"; fi
check "Сховище створено, застосунок відкрився" "$app_ok" "$detail"

lost "після створення сховища"
# Перестворення активності (зміна розміру шрифту не входить у configChanges): сторінка має
# завантажитися знову і показати замок «Відкрити» для вже створеного сховища.
adb shell settings put system font_scale 1.15
# Дерево доступності WebView після перестворення наповнюється із запізненням, тому
# замок «Відкрити» перевіряємо і в дереві, і в самій сторінці через DevTools.
re_ok=1
for _ in $(seq 1 30); do
  sleep 2
  dump_ui recreate
  if has recreate "Відкрити"; then re_ok=0; break; fi
  re_dom=$(node "$(dirname "$0")/webview-eval.mjs" 9222 "String(!!document.body && document.body.innerText.includes('Відкрити'))" 2>&1)
  if [ "$re_dom" = "true" ]; then re_ok=0; break; fi
done
shot 3-recreate
adb shell settings put system font_scale 1.0
check "Після перестворення активності сторінка відкривається знову" "$re_ok" "дерево: recreate.xml, скриншот: 3-recreate.png"

lost "після перестворення активності"
pid=$(adb shell pidof "$PKG" | tr -d '\r')
check "Процес живий після сценарію" "$([ -n "$pid" ] && echo 0 || echo 1)" "pid ${pid:-немає}"

adb logcat -d > "$OUT/logcat.txt"
fatal=$(grep -c "FATAL EXCEPTION" "$OUT/logcat.txt" || true)
check "Без падінь Java (FATAL EXCEPTION)" "$([ "$fatal" = "0" ] && echo 0 || echo 1)" "знайдено: $fatal"
grep -E "CONSOLE|chromium" "$OUT/logcat.txt" | grep -E "Uncaught|TypeError|ReferenceError|SyntaxError" > "$OUT/js-errors.txt" || true
jserr=$(wc -l < "$OUT/js-errors.txt" | tr -d ' ')
check "Без помилок JavaScript у консолі WebView" "$([ "$jserr" = "0" ] && echo 0 || echo 1)" "рядків: $jserr (js-errors.txt)"

report
[ "$failures" = "0" ]
