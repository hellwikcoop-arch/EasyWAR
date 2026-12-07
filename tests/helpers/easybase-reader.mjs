// Міст контрактних тестів до читача форм easyBASE: єдиного джерела правди про розпізнавання
// паперових форм. Читач живе в Rust (`src-tauri/src/excel_forms`); тут його не портують, а
// запускають приклад `excel_form_contract_runner`, який віддає JSON у формі відповідей команд
// `table_repo_scan`, `excel_form_inspect`, `excel_form_read` і `excel_form_check_extras`.
//
// Один запуск cargo на процес `node --test` і на кожен окремий вхід: результат запам'ятовується.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const MANIFEST = fileURLToPath(new URL('../../src-tauri/Cargo.toml', import.meta.url));
const REPOSITORY = fileURLToPath(new URL('../..', import.meta.url));
const EXAMPLE = 'excel_form_contract_runner';
/** Холодна збірка прикладу може тривати хвилини; тепла — секунди. */
const TIMEOUT_MS = 20 * 60 * 1000;
const MAX_BUFFER = 128 * 1024 * 1024;

const memo = new Map();

/** Чи є `cargo` у цьому середовищі (тести пропускаються без нього, як у `xlsx-legacy-contract`). */
export function cargoAvailable() {
  const probe = spawnSync('cargo', ['--version']);
  return !(probe.error && probe.error.code === 'ENOENT');
}

function validate(cases) {
  if (!Array.isArray(cases) || cases.length === 0) {
    throw new Error('easybase-reader: потрібен непорожній масив випадків [{name, bytes}]');
  }
  const seen = new Set();
  for (const { name, bytes } of cases) {
    if (typeof name !== 'string' || !name || /[\\/]/u.test(name)) {
      throw new Error(`easybase-reader: ім'я випадку має бути одним компонентом шляху: ${JSON.stringify(name)}`);
    }
    if (seen.has(name.toLowerCase())) {
      throw new Error(`easybase-reader: імена випадків мають бути унікальними без урахування регістру: ${name}`);
    }
    seen.add(name.toLowerCase());
    if (!ArrayBuffer.isView(bytes)) {
      throw new Error(`easybase-reader: bytes має бути Uint8Array: ${name}`);
    }
  }
}

function inputKey(cases) {
  const hash = createHash('sha256');
  for (const { name, bytes } of cases) {
    hash.update(`${Buffer.byteLength(name)}:${name}:${bytes.length}:`);
    hash.update(bytes);
  }
  return hash.digest('hex');
}

/**
 * Прочитати книги читачем Rust. `cases` — `[{name: 'книга.xlsx', bytes: Uint8Array}]`
 * (до 32 випадків, до 32 МіБ). Повертає JSON виконавця:
 * `{readerRevision, caps, files, books, views, extras, errors}`.
 * Однаковий вхід у цьому процесі не запускає cargo вдруге.
 */
export function readBooks(cases) {
  validate(cases);
  const key = inputKey(cases);
  if (memo.has(key)) return memo.get(key);
  const request = JSON.stringify({
    cases: cases.map(({ name, bytes }) => ({ name, bytes: Array.from(bytes) })),
  });
  const result = spawnSync('cargo', [
    'run', '--quiet', '--locked', '--manifest-path', MANIFEST, '--example', EXAMPLE,
  ], {
    cwd: REPOSITORY,
    env: { ...process.env, CARGO_TERM_COLOR: 'never' },
    input: request,
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER,
    timeout: TIMEOUT_MS,
  });
  if (result.error) {
    throw new Error(`easybase-reader: не вдалося запустити cargo (${result.error.message})`);
  }
  if (result.status !== 0) {
    throw new Error(
      `easybase-reader: ${EXAMPLE} завершився зі статусом ${result.status}${result.signal ? ` (сигнал ${result.signal})` : ''}:\n${result.stderr}`
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`easybase-reader: ${EXAMPLE} віддав не JSON (${error.message}):\n${result.stdout.slice(0, 500)}\n${result.stderr}`);
  }
  memo.set(key, parsed);
  return parsed;
}

/** Підсумок книги (`excel_form_inspect`) за іменем файлу. */
export function bookOf(output, fileName) {
  return output.books.find(book => book.fileName === fileName);
}

/** Вигляд форми (`excel_form_read`) для аркуша книги: `{fileName, digest, writable, layout}`. */
export function viewOf(output, fileName, sheet) {
  return output.views.find(view => view.fileName === fileName && view.layout.sheet === sheet);
}

/** Додаткові клітинки для перевірки заповнення (`excel_form_check_extras`) для аркуша книги. */
export function extrasOf(output, fileName, sheet) {
  return output.extras.find(extras => extras.fileName === fileName && extras.sheet === sheet);
}

/** Прямий доступ до `layout` вигляду: `layoutOf(output, 'книга.xlsx', 'БР')`. */
export function layoutOf(output, fileName, sheet) {
  return viewOf(output, fileName, sheet)?.layout;
}
