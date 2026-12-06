# EasyFLY для iPhone (Xcode)

Нативний застосунок-оболонка: SwiftUI + WKWebView, усередині — та сама офлайн-сторінка
EasyFLY, що й `dist-standalone/EasyFLY.html` (EasyFLY з `main`, оболонка «Глибина»).
Інтернет застосунку не потрібен і не використовується: усі `http(s)`-запити заблоковано,
відкривається лише вбудований файл. Дані — у зашифрованому сховищі сторінки (парольна фраза),
у пісочниці застосунку на телефоні. Копія даних — «Копія у файл…» → меню «Поділитися» →
«Зберегти у Файли»; відновлення — вибір файлу `.easyfly`.

## Як поставити на свій iPhone

Потрібно: Mac з Xcode 15 або новішим, iPhone з iOS 15+, кабель, Apple ID (безкоштовного
достатньо).

1. Отримайте гілку: `git fetch origin && git checkout claude/easyfly-ios`
   (або розпакуйте архів `EasyFLY-iOS.zip`).
2. Відкрийте `ios/EasyFLY.xcodeproj` (подвійний клік) — відкриється Xcode.
3. Ліворуч клацніть синій значок **EasyFLY** → ціль **EasyFLY** → вкладка
   **Signing & Capabilities**:
   - **Team** — оберіть свій Apple ID (якщо його нема: *Add an Account…* і увійдіть);
   - якщо Xcode пише, що ідентифікатор зайнятий, змініть **Bundle Identifier**, наприклад
     `com.ваше-імʼя.easyfly`.
4. Під'єднайте iPhone кабелем, розблокуйте, на питання «Довіряти цьому комп'ютеру?» — **Довіряти**.
5. На iPhone увімкніть **Режим розробника**: Параметри → Приватність і безпека →
   Режим розробника → увімкнути → перезавантаження → підтвердити.
   (Пункт з'являється після першого під'єднання до Xcode.)
6. У Xcode вгорі в списку пристроїв оберіть свій iPhone і натисніть **▶ Run** (⌘R).
7. Перший запуск iPhone заблокує: Параметри → Загальні → **VPN і керування пристроєм** →
   ваш Apple ID → **Довіряти**. Потім відкрийте EasyFLY з головного екрана.

З безкоштовним Apple ID застосунок працює 7 днів, далі просто натисніть ▶ Run ще раз
(дані на телефоні збережуться). З платним обліковим записом розробника — рік.

## Оновити EasyFLY у застосунку

Сторінка лежить у `ios/EasyFLY/Web/EasyFLY.html` і збирається з коду EasyFLY:

```bash
npm ci
npm run build:easyfly-ios
```

Після цього ▶ Run у Xcode. Дані на телефоні не стираються.

## Що всередині

| Файл | Що робить |
|---|---|
| `EasyFLY/EasyFLYApp.swift` | точка входу SwiftUI, темний фон як у сторінки |
| `EasyFLY/EasyFLYWebView.swift` | WKWebView: блок мережі, діалоги JS українською, збереження файлу через «Поділитися» |
| `EasyFLY/Web/EasyFLY.html` | зібрана сторінка EasyFLY (`npm run build:easyfly-ios`) |
| `EasyFLY/Assets.xcassets` | значок застосунку |

Перевірка в репозиторії: `node --test tests/easyfly-ios.test.mjs` (текстові контракти).

## Автоматична збірка (GitHub Actions)

`.github/workflows/easyfly-ios.yml` запускається на macOS на кожен пуш у гілку `claude/easyfly-ios`,
що зачіпає `ios/`, сторінку EasyFLY або її джерела. Він перевіряє контракти і свіжість
`EasyFLY.html`, збирає застосунок для симулятора і непідписаний `.ipa` для iPhone, а на симуляторі
(`ios/ci/smoke.sh`) встановлює його, розпізнає текст на скриншоті (Vision) і перевіряє, що сторінка
намалювалася, переживає перезапуск і що немає звітів про падіння.

Після зеленого прогону оновлюється тестовий пре-реліз `easyfly-ios-test` (не Latest). Постійні
посилання:

- https://github.com/hellwikcoop-arch/EasyWAR/releases/download/easyfly-ios-test/EasyFLY-unsigned.ipa
  — непідписаний. iPhone ставить лише підписані застосунки: підпишіть своїм Apple ID через
  Sideloadly чи AltStore (безкоштовний підпис діє 7 днів) або зберіть з Xcode, як вище.
- https://github.com/hellwikcoop-arch/EasyWAR/releases/download/easyfly-ios-test/EasyFLY-simulator.zip
  — для Xcode Simulator або онлайн-симуляторів (Appetize тощо).
