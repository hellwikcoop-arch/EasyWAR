#!/usr/bin/env bash
# Регресійний прогін EasyFLY на симуляторі iPhone (CI, .github/workflows/easyfly-ios.yml).
# Ставить .app начисто, запускає, робить скриншоти, розпізнає текст (Vision) і перевіряє,
# що сторінка EasyFLY намалювалася (екран сховища), застосунок живий і без звітів про падіння.
# Пише звіт report.md. Ненульовий код — якщо хоч одна перевірка впала.
#
# Використання: ios/ci/smoke.sh <шлях до EasyFLY.app> <UDID симулятора> <тека для звіту>
set -uo pipefail

APP="$1"; UDID="$2"; OUT="$3"
BUNDLE="com.hellwikcoop.easyfly"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"
failures=0
rows=()
check() { if [ "$2" = "0" ]; then rows+=("| ✅ | $1 | $3 |"); else rows+=("| ❌ | $1 | $3 |"); failures=$((failures + 1)); fi; }
shot() { xcrun simctl io "$UDID" screenshot "$OUT/$1.png" >/dev/null 2>&1; swift "$HERE/ocr.swift" "$OUT/$1.png" > "$OUT/$1.txt" 2>/dev/null || true; }

xcrun simctl uninstall "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
if xcrun simctl install "$UDID" "$APP" > "$OUT/install.txt" 2>&1; then check "Встановлення .app" 0 "ok"; else check "Встановлення .app" 1 "$(tail -1 "$OUT/install.txt")"; fi

start=$(date +%s)
launch=$(xcrun simctl launch "$UDID" "$BUNDLE" 2>&1)
pid=$(printf '%s' "$launch" | sed -n 's/.*: \([0-9][0-9]*\)$/\1/p')
check "Запуск застосунку" "$([ -n "$pid" ] && echo 0 || echo 1)" "pid ${pid:-немає}"

# Сторінка вантажиться з бандла і розгортає Vite-бандл: даємо їй час. Позитивна перевірка:
# на екрані розпізнано заголовок EasyFLY і кнопку створення сховища.
lock_ok=1
for _ in $(seq 1 20); do
  sleep 3
  shot 1-lock
  if grep -qi "EasyFLY" "$OUT/1-lock.txt" && grep -qiE "Створити|сховище|Парольна" "$OUT/1-lock.txt"; then lock_ok=0; break; fi
done
took=$(( $(date +%s) - start ))
check "Екран сховища намальовано (розпізнано «EasyFLY» і форму)" "$lock_ok" "за ${took} с; текст: 1-lock.txt, скриншот: 1-lock.png"

# Повторний запуск (холодний старт після завершення): сторінка має з'явитися знову.
xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1
xcrun simctl launch "$UDID" "$BUNDLE" >/dev/null 2>&1
re_ok=1
for _ in $(seq 1 15); do
  sleep 3
  shot 2-relaunch
  if grep -qi "EasyFLY" "$OUT/2-relaunch.txt"; then re_ok=0; break; fi
done
check "Після перезапуску сторінка знову на екрані" "$re_ok" "текст: 2-relaunch.txt, скриншот: 2-relaunch.png"

alive=$(xcrun simctl spawn "$UDID" launchctl list 2>/dev/null | grep -c "$BUNDLE" || true)
check "Процес живий" "$([ "$alive" != "0" ] && echo 0 || echo 1)" "записів launchctl: $alive"

crashes=$(find "$HOME/Library/Logs/DiagnosticReports" -name 'EasyFLY*' -newermt "@$start" 2>/dev/null | wc -l | tr -d ' ')
find "$HOME/Library/Logs/DiagnosticReports" -name 'EasyFLY*' -newermt "@$start" -exec cp {} "$OUT/" \; 2>/dev/null || true
check "Без звітів про падіння" "$([ "$crashes" = "0" ] && echo 0 || echo 1)" "знайдено: $crashes"

xcrun simctl spawn "$UDID" log show --last 5m --style compact --predicate "process == \"EasyFLY\"" > "$OUT/log.txt" 2>/dev/null || true
blocked=$(grep -ciE "WebContent.*(crash|terminated)|Received memory warning" "$OUT/log.txt" || true)
check "Процес WebContent не падав" "$([ "$blocked" = "0" ] && echo 0 || echo 1)" "рядків: $blocked (log.txt)"

{
  echo "## EasyFLY iPhone: регресійний прогін на симуляторі"
  echo
  echo "Пристрій: $(xcrun simctl list devices | grep "$UDID" | sed 's/ (.*//' | xargs) · $(xcrun simctl list runtimes | grep -m1 iOS | sed 's/ (.*//')"
  echo
  echo "| | Перевірка | Деталі |"
  echo "|---|---|---|"
  printf '%s\n' "${rows[@]}"
  echo
  if [ "$failures" = "0" ]; then echo "**Усі перевірки пройдено.**"; else echo "**Не пройдено перевірок: $failures.** Скриншоти, розпізнаний текст і журнал — в артефакті прогону."; fi
} > "$OUT/report.md"
cat "$OUT/report.md"
[ "$failures" = "0" ]
