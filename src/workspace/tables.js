// Вкладка «Таблиці» оболонки «Робочого середовища» (головне вікно настільного застосунку):
// репозиторій таблиць користувача. Користувач додає теку з таблицями; EasyWAR зберігає лише
// шлях до неї й показує файли плитками. Форму .xlsx (особовий список, рівень підготовки, ПММ)
// можна відкрити, знайти запис за ПІБ / ключем і внести зміни: спершу «було → стане», потім
// запис у сам файл з резервною копією в теку `<назва>.easywar-history` поруч. .xls — лише
// перегляд (підказка зберегти як .xlsx), .docx — новий файл-знімок на дату з шаблону.
// Вкладки «Дашборд | Льотний склад | Файли» (role=tablist): дашборд теки з модулів easyBASE
// (easybase/easybase-dashboard.js, окремий чанк) читає ті самі форми тими самими командами через
// спільне читання теки, «Льотний склад» — список осіб (easybase/easybase-hero.js) з відкриттям
// запису у формі цієї вкладки. «Файли» — плитки easyBASE (easybase/easybase-files.js: стан E1/E2,
// «Використовують модулі: …», «додано, бо потрібен модулю «…»») і панель «Стовпці» відкритого аркуша;
// рішення про ролі граф дашборд зберігає в документі теки, файл користувача від них не змінюється.
// Усі виклики Tauri — через tablesApi (tables-core.js). DOM лише через createElement і textContent.
import { findInvoke } from './workspace-host.js';
import { createProfileStore } from './profile-store.js';
import { forgetFolder, forgetFolderFile, readFolderBooks } from './tables-folder-read.js';
import { forgetFolderDocument } from './easybase/easybase-store.js';
import { columnsBlock, filesBlock } from './easybase/easybase-files.js';
import {
  APPLIED_KEY, CELL_BASELINE_KEY, POLL_MS, RESULT_WRITTEN, cellsForInbox, mergeApplied, mergeBaselineCells, normalizeApplied, planEasyflyWrites, selfUpdateMark, spansApplied, statusText, tableCellChanges, unsentCells,
} from './tables-easyfly-core.js';
import {
  buildChanges, buildWriteRequest, canOpen, editorFor, errorText, openedInEditorText, fieldBlocks, fileChip, filterRecords, formFields, markFieldIds, recordSummary,
  buildBatchRequest, buildRestoreRequest, buildUndeleteRequest, copyLabel, trashItems, versionLine, bulkFields, bulkRows, draftKey, groupRecords, isDateText, newRecordDraft, recordActions, sectionTemplates, isPermissionError, journalLine, previewLines, sortRepoFiles, tablesApi, todayText, tabKeyTarget,
} from './tables-core.js';

const BUSY_TEXT = 'Зачекайте: попередня дія ще виконується.';

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
  return node;
}

const flatText = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const button = (text, onclick, extra = {}) => el('button', { type: 'button', class: 'ws-btn', text, onclick, ...extra });

/** Монтує вкладку в `root`. → { activate() } — перечитати теки, коли вкладку відкрито. */
export function mountTables(root, { invoke = findInvoke(window), initial = null, toolbar = null } = {}) {
  const api = tablesApi(invoke);
  const profile = createProfileStore({ invoke });
  const state = {
    folders: [],
    folderId: '',
    files: [],
    file: null,      // відкритий файл репозиторію
    book: null,      // BookSummary
    sheet: '',
    view: null,      // FormView
    doc: null,       // DocView
    record: null,    // вибраний запис
    draft: {},       // { fieldId: текст }
    preview: null,   // WritePreview до підтвердження
    query: '',
    history: null,
    confirmRemove: false,
    blocked: '',     // текст, якщо команди недоступні
    // Першим відкривається дашборд теки; 'people' — «Льотний склад», 'files' — плитки файлів.
    mode: ['files', 'dash', 'people'].includes(initial?.mode) ? initial.mode : 'dash',
    restore: null,   // «Повернути з історії»: { copy, preview, request } до підтвердження
    bulk: null,      // масове внесення: { fieldId, section, checked: Set(row), values: { row: текст }, one }
    columnsOpen: false, // панель «Стовпці» відкритого аркуша розгорнуто (пам'ятається до закриття вкладки)
  };
  let busy = false;
  // Дашборд монтується один раз на теку; його вузол переживає перемальовування вкладки.
  const dashHost = el('div', { class: 'ws-dash-host' });
  // { folderId, view: проміс { refresh, setView, checkStale, dispose, leave, isDirty, editing, files }, current: те саме, коли змонтовано }
  let dashboard = null;
  // Вузли «Файлів», які дашборд оновлює після читання теки й рішень (без перемальовування редактора запису).
  let filesSlot = null;
  let columnsSlot = null;
  let nextFk = null;  // кнопка, на яку повернути фокус після рішення в панелі «Стовпці»

  const message = el('p', { class: 'ws-lib-message', role: 'status', 'aria-live': 'polite' });
  const say = (text, tone = '') => {
    message.textContent = text;
    message.dataset.tone = tone;
  };
  const body = el('div', { class: 'ws-tables-body' });
  // Діалоги дашборда теки, відкриті з панелі «Стовпці» («Видалити стовпець…»): вузол переживає оновлення панелі.
  const dialogHost = el('div', { class: 'ws-tables-dialogs' });
  // Рядок стану оновлень EasyFLY (2б): переживає перемальовування вкладки.
  const easyflyLine = el('p', { class: 'ws-tables-easyfly', role: 'status', hidden: true });
  root.replaceChildren(el('div', { class: 'ws-lib ws-tables' }, message, easyflyLine, body, dialogHost));

  async function run(action) {
    if (busy) {
      say(BUSY_TEXT);
      return;
    }
    busy = true;
    try {
      await action();
    } catch (error) {
      if (isPermissionError(error)) state.blocked = errorText(error);
      say(errorText(error), 'error');
    } finally {
      busy = false;
      render();
    }
  }

  // Тека й картка з плитки «Мого дашборда»: беруться один раз, при першому читанні тек.
  let pendingFolder = initial?.folderId ?? '';
  let pendingFocus = initial?.focus ?? '';

  async function loadFolders() {
    state.folders = await api.folders();
    if (pendingFolder && state.folders.some(folder => folder.id === pendingFolder)) state.folderId = pendingFolder;
    pendingFolder = '';
    if (!state.folders.some(folder => folder.id === state.folderId)) state.folderId = state.folders[0]?.id ?? '';
    await loadFiles();
  }

  async function loadFiles() {
    state.files = state.folderId ? sortRepoFiles(await api.scan(state.folderId)) : [];
  }

  function closeFile() {
    Object.assign(state, { file: null, book: null, sheet: '', view: null, doc: null, record: null, draft: {}, preview: null, history: null, query: '', bulk: null, restore: null });
  }

  async function openFile(file) {
    closeFile();
    state.file = file;
    if (file.format === 'docx') {
      state.doc = await api.readDocument(state.folderId, file.name);
      state.draft = {};
      return;
    }
    state.book = await api.inspect(state.folderId, file.name);
    const first = state.book.sheets.find(sheet => sheet.records > 0) ?? state.book.sheets[0];
    if (first) await openSheet(first.name);
  }

  async function openSheet(name) {
    if (state.sheet !== name) state.bulk = null;
    state.sheet = name;
    state.record = null;
    state.preview = null;
    state.restore = null;
    state.view = await api.read(state.folderId, state.file.name, name);
  }

  /** Відкриває запис із «Бази даних» дашборда у формі вкладки. */
  async function openRecordFromDashboard(target) {
    const file = state.files.find(item => item.name === target.fileName);
    if (!file) throw new Error(`Файл «${target.fileName}» більше не знайдено в теці. Натисніть «Оновити» на дашборді.`);
    await openFile(file);
    if (state.sheet !== target.sheet) await openSheet(target.sheet);
    const records = state.view?.layout.records ?? [];
    const record = (target.row != null ? records.find(item => item.row === target.row) : null)
      ?? records.find(item => item.key === target.key);
    if (record) pickRecord(record);
  }

  /** «+ Додати особу» з дашборда: форма нового запису після останнього запису розділу. */
  async function addRecordFromDashboard(target) {
    await openRecordFromDashboard(target);
    const template = sectionTemplates(state.view?.layout).get(target.section);
    if (template && state.view?.writable) pickRecord(newRecordDraft(template));
  }

  async function openFileFromDashboard(name) {
    const file = state.files.find(item => item.name === name);
    if (!file) throw new Error(`Файл «${name}» більше не знайдено в теці. Натисніть «Оновити» на дашборді.`);
    await openFile(file);
  }

  /** Вкладка дашборда для режиму вкладки: 'people' → «Льотний склад», решта — модулі. */
  const dashView = () => (state.mode === 'people' ? 'people' : 'stats');

  /** Дашборд теки змонтовано (і на «Файлах»: плитки й панель «Стовпці» беруть дані з його ядра). → запис або null. */
  function ensureDashboard() {
    const folder = state.folders.find(item => item.id === state.folderId);
    if (!folder) return null;
    if (dashboard?.folderId !== folder.id) {
      const folderId = folder.id;
      // Інша тека: попередній дашборд записує відкладений розклад і знімає свої слухачі.
      dashboard?.view?.then(view => view?.dispose());
      const entry = { folderId, current: null, view: null };
      dashboard = entry;
      entry.view = import('./easybase/easybase-dashboard.js').then(module => {
          const view = module.mountEasybaseDashboard(dashHost, {
            api,
            profile,
            folderId,
            emblem: emblemStore(profile, folderId),
            emblemImage: emblemImageStore(profile, folderId),
            folderLabel: folder.label,
            focus: pendingFocus,
            view: dashView(),
            onView: tab => { state.mode = tab === 'people' ? 'people' : tab === 'files' ? 'files' : 'dash'; render(); },
            selfUpdates: () => selfUpdateMarks(folderId),
            onOpenRecord: record => run(() => openRecordFromDashboard(record)),
            onOpenFile: name => run(() => openFileFromDashboard(name)),
            onAddRecord: target => run(() => addRecordFromDashboard(target)),
          });
          pendingFocus = '';
          entry.current = view;
          view.files?.subscribe(() => { if (dashboard === entry) dashboardChanged(); });
          view.refresh();
          return view;
        }).catch(error => {
          if (dashboard === entry) dashboard = null;
          dashHost.replaceChildren(el('p', { class: 'ws-lib-note', text: `Не вдалося відкрити дашборд: ${errorText(error)}` }));
        });
    }
    return dashboard;
  }

  function showDashboard() {
    const entry = ensureDashboard();
    if (!entry) return null;
    entry.view?.then(view => view?.setView(dashView()));
    return dashHost;
  }

  /** Ядро теки змінилося (прочитано теку, рішення про графу): оновити плитки «Файлів» чи панель «Стовпці». */
  function dashboardChanged() {
    if (state.blocked) return;
    if (state.file) refill(columnsSlot, columnsNode);
    else if (state.mode === 'files') refill(filesSlot, fileTiles);
  }

  /** Замінити вміст вузла, повернувши фокус на ту саму кнопку (`data-fk`). */
  function refill(node, build) {
    if (!node?.isConnected) return;
    const active = document.activeElement;
    const fk = nextFk ?? (node.contains(active) ? active.getAttribute?.('data-fk') : null);
    node.replaceChildren(...[build()].flat().filter(Boolean));
    if (!fk) return;
    const keys = [...node.querySelectorAll('[data-fk]')];
    const find = key => keys.find(item => item.getAttribute('data-fk') === key);
    (find(fk) ?? (nextFk ? find('cols-toggle') : null))?.focus();
  }

  /** Рішення з «Файлів» (роль графи, «Повернути», «Забути») — у документ теки через дашборд; сказати, що зроблено. */
  function decideFiles(action, fk) {
    const view = dashboard?.current;
    if (!view?.files) return;
    nextFk = fk;
    let result = null;
    try {
      result = action(view.files);
    } finally {
      nextFk = null;
    }
    if (result?.text) say(result.text, result.ok ? '' : 'error');
  }

  /**
   * Конструктор дашборда відкритий — спершу «Прийняти зміни?» (easyBASE, план P5): `go` — коли з нього
   * вийшли (одразу, якщо конструктора немає), `stay` — коли користувач лишився редагувати.
   */
  function afterDashboard(go, stay = null) {
    const view = dashboard?.current;
    if (!view?.editing?.()) { go(); return; }
    view.leave().then(left => (left ? go() : stay?.()));
  }
  /** Для оболонки й «← Розділи»: вийти з конструктора (true — вийшли або його не було) і чи є неприйняті зміни. */
  const leaveDashboard = () => new Promise(resolve => afterDashboard(() => resolve(true), () => resolve(false)));
  const dashboardDirty = () => Boolean(dashboard?.current?.isDirty?.());

  const MODES = [['dash', 'Дашборд'], ['people', 'Льотний склад'], ['files', 'Файли']];
  const tabId = mode => `ws-tables-tab-${mode}`;
  const PANEL_ID = 'ws-tables-panel';

  /** Вкладки теки: стрілки, Home і End переходять між ними (фокус «котиться», Tab веде в панель). */
  function modeSwitch() {
    if (!state.folderId) return null;
    const pick = mode => {
      const go = () => {
        state.mode = mode;
        render();
        body.querySelector(`#${tabId(mode)}`)?.focus();
      };
      if (mode === state.mode) go();
      else afterDashboard(go);
    };
    const tab = ([mode, text], index) => el('button', {
      type: 'button', role: 'tab', id: tabId(mode), class: 'eb-tab ws-tables-tab', text,
      'aria-selected': String(state.mode === mode), 'aria-controls': PANEL_ID, tabindex: state.mode === mode ? '0' : '-1',
      onclick: () => pick(mode),
      onkeydown: event => {
        const next = tabKeyTarget(event.key, index, MODES.length);
        if (next < 0) return;
        event.preventDefault();
        pick(MODES[next][0]);
      },
    });
    return el('div', { class: 'ws-tables-mode eb-tabs', role: 'tablist', 'aria-label': 'Вигляд теки' }, MODES.map(tab));
  }

  function pickRecord(record) {
    state.record = record;
    state.preview = null;
    // Вакантна посада: ключові графи (ПІБ) порожні — їх заповнюють, щоб призначити нову особу.
    state.draft = Object.fromEntries(formFields(state.view.layout)
      .filter(field => !field.key || record.vacant)
      .map(field => [field.id, field.key ? '' : record.values?.[field.id] ?? '']));
    render();
  }

  // ---- Відображення -------------------------------------------------------------------------

  function folderBar() {
    const select = el('select', {
      class: 'ws-input',
      'aria-label': 'Тека з таблицями',
      onchange: event => {
        const pick = event.target;
        const folderId = pick.value;
        const go = () => run(async () => {
          state.folderId = folderId;
          closeFile();
          await loadFiles();
        });
        if (!dashboard?.current?.editing?.()) { go(); return; }
        // Поки відкрите «Прийняти зміни?», у списку лишається поточна тека.
        pick.value = state.folderId;
        afterDashboard(() => { pick.value = folderId; go(); });
      },
    }, state.folders.map(folder => el('option', { value: folder.id, text: folder.label, selected: folder.id === state.folderId })));
    const current = state.folders.find(folder => folder.id === state.folderId);
    const remove = state.confirmRemove
      ? [
          el('span', { class: 'ws-lib-meta', text: 'Прибрати теку з EasyWAR? Файли в ній лишаться.' }),
          button('Прибрати', () => run(async () => {
            const removed = state.folderId;
            await api.removeFolder(removed);
            // Спершу закрити дашборд цієї теки (відкладений запис і слухачі), потім стерти її дані:
            // інакше запис розкладу після стирання повернув би tables.easybase.<id>.
            const closing = dashboard?.folderId === removed ? dashboard : null;
            if (closing) {
              dashboard = null;
              dashHost.replaceChildren();
            }
            await closeFolderDashboard(closing, removed);
            forgetFolder(removed);
            await forgetFolderData(profile, removed);
            state.confirmRemove = false;
            closeFile();
            await loadFolders();
            say('Теку прибрано з репозиторію. Файли на диску не змінено.');
          }), { class: 'ws-btn ws-danger' }),
          button('Скасувати', () => { state.confirmRemove = false; render(); }),
        ]
      : current ? [button('Прибрати теку', () => { state.confirmRemove = true; render(); })] : [];
    return el('div', { class: 'ws-lib-toolbar' },
      state.folders.length ? select : el('span', { class: 'ws-lib-meta', text: 'Тек ще немає.' }),
      button('Додати теку…', () => afterDashboard(() => run(async () => {
        const added = await api.addFolder();
        if (!added) return;
        state.folderId = added.id;
        closeFile();
        await loadFolders();
        say(`Теку «${added.label}» додано. Файли лишаються на місці, EasyWAR їх не копіює.`);
      })), { class: 'ws-btn ws-primary' }),
      remove,
      current ? el('span', { class: 'ws-lib-meta ws-files-path', text: current.path }) : null);
  }

  /**
   * Плитки файлів теки (easyBASE, прототип): стан E1/E2, рядок формату, «Використовують модулі: …», позначка
   * «додано, бо потрібен модулю «…»» і додані стовпці — з ядра дашборда теки, поки його прочитано.
   */
  function fileTiles() {
    if (!state.folderId) {
      return el('p', { class: 'ws-lib-note', text: 'Додайте теку, де лежать ваші таблиці (.xlsx, .xls, .docx). EasyWAR покаже їх тут і вноситиме дані у форми прямо у файли, з резервною копією перед кожним записом.' });
    }
    if (!state.files.length) return el('p', { class: 'ws-lib-note', text: 'У теці немає таблиць Excel чи документів Word.' });
    ensureDashboard();
    const view = dashboard?.current ?? null;
    const folder = state.folders.find(item => item.id === state.folderId);
    return filesBlock({
      files: state.files,
      info: view?.files?.info() ?? null,
      folderLabel: folder?.label ?? '',
      loading: !view || view.files.status().loading,
      actions: file => [
        canOpen(file) ? button('Відкрити', () => run(() => openFile(file)), { class: 'eb-btn eb-btn--sm', 'data-fk': `file-open:${file.name}`, 'aria-label': `Відкрити: ${file.name}` }) : null,
        editorButton(file, { class: 'eb-btn eb-btn--sm', 'data-fk': `file-editor:${file.name}` }),
      ],
      onForget: () => decideFiles(files => files.forget(), 'files-forget'),
    });
  }

  /** «Відкрити в EasyGreen / EasyDoc»: файл відкривається у вікні редактора «Офісу». */
  function editorButton(file, extra = {}) {
    const editor = editorFor(file);
    if (!editor) return null;
    return button(`Відкрити в ${editor}`, () => run(async () => {
      await api.openInEditor(state.folderId, file.name);
      say(openedInEditorText(file));
    }), extra);
  }

  /**
   * Панель «Стовпці» відкритого аркуша: роль і стан графи, «Підтвердити» / «Це не вона», «приховано» для
   * особистих, примітка про телефони, рішення без таблиць із «Забути». Редактор запису під нею — без змін.
   */
  function columnsNode() {
    ensureDashboard();
    const view = dashboard?.current ?? null;
    return columnsBlock({
      panel: view?.files?.columns(state.file.name, state.sheet) ?? null,
      loading: !view || view.files.status().loading,
      open: state.columnsOpen,
      sheet: state.sheet,
      onToggle: () => {
        state.columnsOpen = !state.columnsOpen;
        nextFk = 'cols-toggle';
        try { refill(columnsSlot, columnsNode); } finally { nextFk = null; }
      },
      onRole: (column, decision) => decideFiles(files => files.setRole(column, decision), decision === 'confirmed' ? `cols-no:${column.id}` : `cols-ok:${column.id}`),
      // «Видалити стовпець…»: попередження дашборда; після «Видалити» фокус — на «Повернути» цієї графи.
      onDelete: column => view?.files?.askDelete(column, {
        mount: dialogHost,
        run: (act, restorable) => decideFiles(() => act(), restorable ? `cols-restore:${column.id}` : 'cols-toggle'),
      }),
      onRestore: item => decideFiles(files => files.restore(item), 'cols-toggle'),
      onForget: () => decideFiles(files => files.forget(), 'cols-toggle'),
      onForgetAdded: ids => decideFiles(files => files.forgetAdded(ids), 'cols-toggle'),
    });
  }

  function sheetTabs() {
    return el('div', { class: 'ws-lib-toolbar', role: 'group', 'aria-label': 'Аркуші' },
      state.book.sheets.map(sheet => button(`${sheet.name} · ${sheet.kindLabel}${sheet.records ? ` · ${sheet.records}` : ''}`,
        () => run(() => openSheet(sheet.name)),
        { 'aria-pressed': String(sheet.name === state.sheet), class: sheet.name === state.sheet ? 'ws-btn ws-primary' : 'ws-btn' })));
  }

  function recordList() {
    const layout = state.view.layout;
    if (!layout.records.length) {
      return el('p', { class: 'ws-lib-note', text: layout.notes.join(' ') || 'На аркуші не знайдено записів форми.' });
    }
    const search = el('input', {
      class: 'ws-input', type: 'search', placeholder: 'Пошук за ПІБ або назвою', value: state.query,
      'aria-label': 'Пошук запису',
      oninput: event => {
        state.query = event.target.value;
        render();
        const next = body.querySelector('input[type="search"]');
        next?.focus();
        next?.setSelectionRange(state.query.length, state.query.length);
      },
    });
    const filtered = filterRecords(layout.records, state.query);
    const groups = groupRecords({ records: filtered });
    const templates = state.view.writable ? sectionTemplates(layout) : new Map();
    const addText = layout.kind === 'fuel' ? '+ Додати рядок' : '+ Додати особу';
    return el('div', { class: 'ws-tables-records' }, search,
      groups.map(group => el('section', {},
        el('h3', { class: 'ws-lib-title', text: group.title }),
        el('ul', { class: 'ws-lib-list' }, group.records.map(record => el('li', {}, recordButton(layout, record)))),
        templates.has(group.title)
          ? button(addText, () => pickRecord(newRecordDraft(templates.get(group.title))), {
            class: state.record?.isNew && state.record.row === templates.get(group.title).row ? 'ws-btn ws-primary ws-tables-add' : 'ws-btn ws-tables-add',
            title: `Нові рядки з'являться у файлі після «${templates.get(group.title).key}»`,
          })
          : null)));
  }

  /** Рядок списку: ПІБ і під ним звання · посада (вакантна посада — приглушено). */
  function recordButton(layout, record) {
    const summary = recordSummary(layout, record);
    const name = record.vacant ? `${record.key || 'Вакантна посада'} (вакант)` : flatText(record.key);
    const meta = [summary.rank, summary.position].filter(Boolean).join(' · ');
    const active = !state.record?.isNew && state.record?.row === record.row;
    return el('button', {
      type: 'button', class: `ws-btn ws-tables-person${active ? ' ws-primary' : ''}${record.vacant ? ' is-vacant' : ''}`,
      'aria-label': meta ? `${name}, ${meta}` : name, onclick: () => pickRecord(record),
    }, el('span', { class: 'ws-tables-person-name', text: name }), meta ? el('span', { class: 'ws-tables-person-meta', text: meta }) : null);
  }

  function recordForm() {
    const { view, record } = state;
    if (!record) return el('p', { class: 'ws-lib-note', text: 'Оберіть запис ліворуч.' });
    const fields = formFields(view.layout);
    const marks = markFieldIds(view.layout);
    const isMark = field => marks.has(field.id);
    const cell = field => (record.isNew ? field.columnLetter : `${field.columnLetter}${record.row + field.rowOffset}`);
    const input = (field, label) => {
      const assign = field.key && record.vacant && view.writable;
      const value = field.key && !assign ? record.values?.[field.id] ?? '' : state.draft[field.id] ?? '';
      return el('input', {
        class: `ws-input${isMark(field) ? ' is-mark' : ''}${field.kind === 'number' ? ' is-number' : ''}`,
        value, readOnly: (field.key && !assign) || !view.writable, disabled: !view.writable && !field.key,
        'aria-label': `${label} (${cell(field)})`, title: `${field.label} · клітинка ${cell(field)}`,
        placeholder: assign ? (view.layout.kind === 'fuel' ? 'обов\'язково' : 'ПІБ нової особи') : field.kind === 'date' ? 'дд.мм.рррр' : '',
        oninput: event => { state.draft[field.id] = event.target.value; state.preview = null; },
      });
    };
    const entryNode = entry => el('label', { class: `ws-tables-field${isMark(entry.field) ? ' is-mark' : ''}${entry.field.key ? ' is-key' : ''}` },
      el('span', {}, entry.label, el('small', { class: 'ws-tables-cell', text: cell(entry.field) })),
      input(entry.field, entry.label),
      entry.extras.map(extra => input(extra, `${entry.label}, 2-й рядок`)));
    const blockNode = (block, level) => {
      const title = block.title ? el(level ? 'h5' : 'h4', { class: 'ws-tables-block-title', text: block.title }) : null;
      if (block.type === 'matrix') {
        return el('div', { class: 'ws-tables-block is-matrix', role: 'group', 'aria-label': block.title }, title,
          el('div', { class: 'ws-tables-matrix-wrap' }, el('table', { class: 'ws-tables-matrix' },
            el('thead', {}, el('tr', {}, el('th', {}), block.cols.map(col => el('th', { scope: 'col', text: col })))),
            el('tbody', {}, block.rows.map(row => el('tr', {}, el('th', { scope: 'row', text: row }),
              block.cols.map(col => {
                const entry = block.cells[row]?.[col];
                return el('td', {}, entry ? input(entry.field, `${block.title} / ${row} / ${col}`) : null);
              })))))));
      }
      if (block.type === 'group') {
        return el('div', { class: `ws-tables-block is-group is-wide level-${Math.min(level, 2)}`, role: 'group', 'aria-label': block.title }, title,
          el('div', { class: 'ws-tables-subblocks' }, block.blocks.map(child => blockNode(child, level + 1))));
      }
      const wide = level === 0 && block.entries.length > 4;
      return el('div', { class: `ws-tables-block is-grid${wide ? ' is-wide' : ''}${block.entries.every(entry => isMark(entry.field)) ? ' is-marks' : ''}`, role: block.title ? 'group' : null, 'aria-label': block.title || null }, title,
        el('div', { class: 'ws-tables-grid' }, block.entries.map(entryNode)));
    };
    const inputs = el('div', { class: 'ws-tables-blocks' }, fieldBlocks(fields).map(block => blockNode(block, 0)));
    const summary = record.isNew ? null : recordSummary(view.layout, record);
    const facts = summary
      ? el('div', { class: 'ws-tables-summary' },
        el('span', { class: 'ws-tables-summary-meta', text: [summary.rank, summary.position, (record.section ?? []).join(' · ')].filter(Boolean).join(' · ') }),
        summary.facts.map(fact => el('span', { class: 'ws-tables-fact' }, el('small', { text: fact.label }), el('strong', { text: fact.value }))))
      : null;
    const changes = buildChanges(view.layout, record, state.draft);
    const actions = view.writable
      ? el('div', { class: 'ws-lib-actions' },
          button('Переглянути зміни', () => run(async () => {
            const next = buildChanges(view.layout, record, state.draft);
            if (!next.length) {
              say('Змін немає.');
              return;
            }
            state.preview = await api.preview(state.folderId, state.file.name, buildWriteRequest(view, record, next));
          }), { class: 'ws-btn ws-primary' }))
      : el('p', { class: 'ws-lib-notice', text: view.readOnlyReason || 'Файл відкрито лише для перегляду.' });
    const fuel = view.layout.kind === 'fuel';
    const recordTools = recordActions(view, record);
    const tools = recordTools.length
      ? el('div', { class: 'ws-lib-actions ws-tables-record-tools' }, recordTools.map(action => button(
          action === 'vacate' ? 'Звільнити посаду' : fuel ? 'Видалити рядок' : 'Видалити запис',
          () => run(async () => {
            const request = buildWriteRequest(view, record, [], action);
            state.preview = Object.assign(await api.preview(state.folderId, state.file.name, request), { action });
          }),
          { class: action === 'delete' ? 'ws-btn ws-danger' : 'ws-btn' })))
      : null;
    return el('div', { class: 'ws-tables-form' },
      el('h3', { class: 'ws-lib-title', text: record.isNew
        ? `${view.layout.kind === 'fuel' ? 'Новий рядок' : 'Нова особа'} · ${(record.section ?? []).join(' · ') || 'Без розділу'}`
        : record.vacant ? `Вакантна посада${record.values?.B ? ` · ${record.values.B}` : ''}` : flatText(record.key) }),
      facts,
      record.isNew
        ? el('p', { class: 'ws-lib-notice', text: `У файлі з'являться нові рядки одразу після «${record.key}», з тим самим оформленням (межі, об'єднання, висота). «№ з/п» проставиться сам, наступні номери розділу зсунуться. Ключові графи обов'язкові.` })
        : record.vacant && view.writable
          ? el('p', { class: 'ws-lib-notice', text: 'Щоб призначити нову особу, впишіть її ПІБ і решту граф, потім «Переглянути зміни» → «Записати у файл». Рядок посади у файлі лишається тим самим.' })
          : null,
      inputs, actions, tools, state.preview ? previewBlock(changes) : null);
  }

  function previewBlock(changes) {
    const lines = previewLines(state.preview);
    const action = state.preview.action ?? null;
    const title = action === 'delete' ? 'Видалення: було → стане' : action === 'vacate' ? 'Звільнення посади: було → стане' : action === 'batch' ? 'Масове внесення: було → стане' : 'Було → стане';
    return el('div', { class: 'ws-tables-preview', role: 'region', 'aria-label': title },
      el('strong', { text: title }),
      action === 'delete'
        ? el('p', { class: 'ws-lib-notice', text: 'Рядки запису буде видалено з файла, записи нижче піднімуться, «№ з/п» розділу зменшиться на 1. Повернути можна з «Кошика» в «Історії записів».' })
        : action === 'vacate'
          ? el('p', { class: 'ws-lib-notice', text: 'У графі ПІБ стане «вакант», особисті графи очистяться; посада й «№ з/п» лишаються.' })
          : null,
      el('ul', { class: 'ws-lib-list' }, lines.map(line => el('li', {},
        el('span', { text: `${line.reference} · ${line.label}: ` }),
        el('span', { class: 'ws-tables-before', text: line.before }),
        el('span', { text: ' → ' }),
        el('span', { class: 'ws-tables-after', text: line.after }),
        el('span', { class: 'ws-lib-meta', text: ` (${line.kind})` }),
        line.warning ? el('span', { class: 'ws-lib-notice', text: line.warning }) : null))),
      el('p', { class: 'ws-lib-meta', text: 'Перед записом EasyWAR збереже копію файла в теку історії поруч із ним. Якщо файл відкрито в Excel, запис не відбудеться.' }),
      el('div', { class: 'ws-lib-actions' },
        button('Записати у файл', () => run(async () => {
          if (action === 'batch') {
            const outcome = await api.write(state.folderId, state.file.name, state.preview.request);
            forgetFolderFile(state.folderId, state.file.name);
            await openSheet(state.sheet);
            state.bulk = { ...state.bulk, checked: new Set(), values: {}, one: '' };
            say(`Внесено масово, клітинок: ${outcome.cells.length}. Копія до запису: ${outcome.historyCopy}.`, 'ok');
            dashboard?.view.then(view => view?.refresh());
            return;
          }
          const outcome = await api.write(state.folderId, state.file.name, action
            ? buildWriteRequest(state.view, state.record, [], action)
            : buildWriteRequest(state.view, state.record, changes));
          forgetFolderFile(state.folderId, state.file.name);
          const { row } = state.record;
          const key = action ? null : state.record.isNew || state.record.vacant ? draftKey(state.view.layout, state.draft) || state.record.key : state.record.key;
          await openSheet(state.sheet);
          const records = state.view.layout.records;
          const fresh = action === 'delete' ? null : records.find(record => key && record.key === key) ?? records.find(record => record.row === row);
          if (fresh) pickRecord(fresh);
          say(action === 'delete'
            ? `Запис видалено з файла. Копія до запису: ${outcome.historyCopy}.`
            : `Записано клітинок: ${outcome.cells.length}. Копія до запису: ${outcome.historyCopy}.`, 'ok');
          dashboard?.view.then(view => view?.refresh());
        }), { class: 'ws-btn ws-primary' }),
        button('Скасувати', () => { state.preview = null; render(); })));
  }

  function fileTools() {
    if (!state.book?.writable) return null;
    const date = el('input', { class: 'ws-input', value: todayText(), 'aria-label': 'Дата копії', size: 10 });
    return el('div', { class: 'ws-lib-toolbar' },
      state.view?.writable
        ? button(state.bulk ? 'До записів' : 'Масове внесення', () => {
          state.bulk = state.bulk ? null : { fieldId: '', section: '', checked: new Set(), values: {}, one: '' };
          state.preview = null;
          render();
        }, { class: state.bulk ? 'ws-btn ws-primary' : 'ws-btn' })
        : null,
      el('span', { class: 'ws-lib-meta', text: 'Копія файла на дату:' }), date,
      button('Створити копію', () => run(async () => {
        if (!isDateText(date.value)) {
          say('Введіть дату у форматі дд.мм.рррр.', 'error');
          return;
        }
        const name = await api.copyForDate(state.folderId, state.file.name, date.value.trim());
        await loadFiles();
        say(`Створено «${name}» у тій самій теці.`, 'ok');
      })),
      button(state.history ? 'Сховати історію' : 'Історія записів', () => run(async () => {
        state.history = state.history ? null : await api.history(state.folderId, state.file.name);
      })));
  }

  // «Повернути з історії»: «було → стане» по аркушу форми, потім запис цілої копії у файл.
  const canRestore = () => Boolean(state.view?.writable && state.book?.writable);
  function restoreButton(copy, text) {
    if (!copy || !canRestore()) return null;
    return button(text, () => run(async () => {
      const request = buildRestoreRequest(state.view, copy);
      state.restore = { copy, request, preview: await api.preview(state.folderId, state.file.name, request) };
    }), { class: 'ws-btn ws-tables-restore' });
  }

  // «Кошик»: запис повертається на своє місце з копії до видалення; решта файла не змінюється.
  function undeleteButton(item) {
    if (!canRestore()) return null;
    return button('Повернути запис', () => run(async () => {
      const request = buildUndeleteRequest(state.view, item.copy, item.record);
      state.restore = { copy: item.copy, request, record: item.record, preview: await api.preview(state.folderId, state.file.name, request) };
    }), { class: 'ws-btn ws-tables-restore' });
  }

  function restorePreview() {
    const { copy, preview, request, record } = state.restore;
    const lines = previewLines(preview);
    return el('div', { class: 'ws-tables-preview', role: 'region', 'aria-label': record ? 'Повернення з кошика: було → стане' : 'Повернення з історії: було → стане' },
      el('strong', { text: record ? `Повернути «${record}» з кошика: було → стане` : `Повернути файл до копії ${copyLabel(copy)}: було → стане` }),
      el('p', { class: 'ws-lib-notice', text: record
        ? 'Запис стане на своє колишнє місце з тими самими значеннями, «№ з/п» нижчих записів зсунеться. Інші записи не зміняться. Поточний стан файла спершу ляже в історію.'
        : 'Уся книга стане такою, як ця копія (усі аркуші). Нижче — що зміниться на аркуші, який відкрито. Поточний стан файла спершу ляже в історію, тож і повернення можна відкотити.' }),
      el('ul', { class: 'ws-lib-list' }, lines.map(line => el('li', {},
        el('span', { text: `${line.reference} · ${line.label}: ` }),
        el('span', { class: 'ws-tables-before', text: line.before }),
        el('span', { text: ' → ' }),
        el('span', { class: 'ws-tables-after', text: line.after })))),
      el('div', { class: 'ws-lib-actions' },
        button(record ? 'Повернути запис' : 'Повернути файл', () => run(async () => {
          const outcome = await api.write(state.folderId, state.file.name, request);
          forgetFolderFile(state.folderId, state.file.name);
          state.restore = null;
          await openSheet(state.sheet);
          state.history = await api.history(state.folderId, state.file.name);
          say(record
            ? `«${record}» повернуто з кошика. Стан перед поверненням збережено: ${copyLabel(outcome.historyCopy)}.`
            : `Файл повернуто до копії ${copyLabel(copy)}. Стан перед поверненням збережено: ${copyLabel(outcome.historyCopy)}.`, 'ok');
          dashboard?.view.then(view => view?.refresh());
        }), { class: 'ws-btn ws-primary' }),
        button('Скасувати', () => { state.restore = null; render(); })));
  }

  function historyBlock() {
    if (!state.history) return null;
    const { copies, journal } = state.history;
    const known = new Set(copies.map(copy => copy.fileName));
    return el('div', { class: 'ws-tables-history' },
      state.restore ? restorePreview() : null,
      el('strong', { text: 'Журнал записів' }),
      journal.length
        ? el('ul', { class: 'ws-lib-list' }, journal.map(entry => el('li', { class: 'ws-lib-meta ws-tables-history-row' },
          el('span', { text: journalLine(entry) }),
          known.has(entry.historyCopy) ? restoreButton(entry.historyCopy, 'Повернути стан до цього запису') : null)))
        : el('p', { class: 'ws-lib-meta', text: 'Записів через EasyWAR ще не було.' }),
      trashBlock(copies),
      el('strong', { text: `Версії файла (${copies.length})` }),
      el('p', { class: 'ws-lib-meta', text: 'Кожна версія — стан файла перед записом; поруч — що за запис був після неї, хто й що змінив.' }),
      el('ul', { class: 'ws-lib-list' }, copies.slice(0, 15).map(copy => {
        const line = versionLine(copy);
        return el('li', { class: 'ws-lib-meta ws-tables-history-row' },
          el('span', {},
            el('span', { text: line.title }),
            ...line.changes.map(change => el('span', { class: 'ws-tables-version-change', text: change })),
            line.more ? el('span', { class: 'ws-tables-version-change', text: `ще клітинок: ${line.more}` }) : null),
          restoreButton(copy.fileName, 'Повернути'));
      })));
  }

  function trashBlock(copies) {
    const items = trashItems(copies, state.view);
    return el('div', { class: 'ws-tables-trash' },
      el('strong', { text: `Кошик (${items.length})` }),
      items.length
        ? el('ul', { class: 'ws-lib-list' }, items.map(item => el('li', { class: 'ws-lib-meta ws-tables-history-row' },
          el('span', { text: item.label }), undeleteButton(item))))
        : el('p', { class: 'ws-lib-meta', text: 'Видалених записів немає.' }),
      el('p', { class: 'ws-lib-meta', text: 'Видалений запис лежить у кошику, доки в історії файла є копія до видалення (останні 60 записів у файл).' }));
  }

  function documentView() {
    const { doc } = state;
    const date = el('input', { class: 'ws-input', value: todayText(), 'aria-label': 'Дата знімка', size: 10 });
    const table = el('table', { class: 'ws-tables-doc' }, doc.table.rows.map((row, r) => el('tr', {}, row.map((cell, c) => {
      const key = `${r}:${c}`;
      return el('td', {}, el('textarea', {
        class: 'ws-input', rows: 1, value: state.draft[key] ?? cell, 'aria-label': `Рядок ${r + 1}, клітинка ${c + 1}`,
        oninput: event => { state.draft[key] = event.target.value; },
      }));
    }))));
    return el('div', { class: 'ws-tables-docview' },
      el('p', { class: 'ws-lib-meta', text: doc.table.asOf ? `У документі: станом на ${doc.table.asOf}.` : 'Дату «станом на» в документі не знайдено.' }),
      el('div', { class: 'ws-lib-toolbar' },
        el('span', { class: 'ws-lib-meta', text: 'Знімок на дату:' }), date,
        button('Створити знімок', () => run(async () => {
          if (!isDateText(date.value)) {
            say('Введіть дату у форматі дд.мм.рррр.', 'error');
            return;
          }
          const edits = Object.entries(state.draft)
            .map(([key, text]) => {
              const [row, cell] = key.split(':').map(Number);
              return { row, cell, text };
            })
            .filter(edit => edit.text !== doc.table.rows[edit.row]?.[edit.cell]);
          const outcome = await api.documentSnapshot(state.folderId, state.file.name, date.value.trim(), edits);
          await loadFiles();
          say(`Створено «${outcome.fileName}». Шаблон не змінено.${outcome.dateReplaced ? '' : ' Дату в тексті документа не знайдено — змініть її вручну.'}`, 'ok');
        }), { class: 'ws-btn ws-primary' })),
      table);
  }

  function bulkPanel() {
    const { view } = state;
    const layout = view.layout;
    const bulk = state.bulk;
    const fields = bulkFields(layout);
    if (!fields.some(field => field.id === bulk.fieldId)) bulk.fieldId = fields[0]?.id ?? '';
    if (!fields.length) return el('p', { class: 'ws-lib-note', text: 'У цій формі немає граф, які можна вносити масово.' });
    const fieldSelect = el('select', {
      class: 'ws-input', 'aria-label': 'Графа для масового внесення',
      onchange: event => { bulk.fieldId = event.target.value; bulk.values = {}; state.preview = null; render(); },
    }, fields.map(field => el('option', { value: field.id, text: `${field.label} (${field.columnLetter})`, selected: field.id === bulk.fieldId })));
    const sectionSelect = el('select', {
      class: 'ws-input', 'aria-label': 'Розділ',
      onchange: event => { bulk.section = event.target.value; state.preview = null; render(); },
    }, [el('option', { value: '', text: 'Усі розділи', selected: !bulk.section }),
      ...groupRecords(layout).map(group => el('option', { value: group.title, text: group.title, selected: group.title === bulk.section }))]);
    const rows = bulkRows(layout, bulk.fieldId, bulk.section);
    const field = fields.find(item => item.id === bulk.fieldId);
    const inputs = new Map();
    const boxes = new Map();
    const one = el('input', {
      class: 'ws-input', value: bulk.one ?? '', 'aria-label': 'Одне значення для позначених',
      placeholder: field?.kind === 'date' ? 'дд.мм.рррр — одне для всіх позначених' : 'Одне значення для всіх позначених',
      oninput: event => { bulk.one = event.target.value; },
    });
    const table = el('table', { class: 'ws-tables-bulk' },
      el('thead', {}, el('tr', {}, ['', layout.kind === 'fuel' ? 'Запис' : 'ПІБ', 'Розділ', 'Зараз', 'Стане'].map(text => el('th', { text })))),
      el('tbody', {}, rows.map(({ record, section, current }) => {
        const box = el('input', {
          type: 'checkbox', checked: bulk.checked.has(record.row), 'aria-label': `Позначити ${record.key}`,
          onchange: event => { if (event.target.checked) bulk.checked.add(record.row); else bulk.checked.delete(record.row); state.preview = null; },
        });
        const input = el('input', {
          class: 'ws-input', value: bulk.values[record.row] ?? current, 'aria-label': `Нове значення: ${record.key}`,
          oninput: event => {
            bulk.values[record.row] = event.target.value;
            bulk.checked.add(record.row);
            box.checked = true;
            state.preview = null;
          },
        });
        boxes.set(record.row, box);
        inputs.set(record.row, input);
        return el('tr', {}, el('td', {}, box), el('td', { text: record.key }), el('td', { class: 'ws-lib-meta', text: section }),
          el('td', { text: current || '—' }), el('td', {}, input));
      })));
    return el('div', { class: 'ws-tables-bulk-panel' },
      el('h3', { class: 'ws-lib-title', text: 'Масове внесення' }),
      el('p', { class: 'ws-lib-notice', text: 'Оберіть графу й розділ, позначте осіб і впишіть значення (одне для всіх або своє кожному). Порожнє поле означає «не змінювати». Усе запишеться у файл одним записом з однією копією в історії.' }),
      el('div', { class: 'ws-lib-toolbar' }, fieldSelect, sectionSelect),
      el('div', { class: 'ws-lib-toolbar' }, one,
        button('Заповнити позначені', () => {
          for (const [row, box] of boxes) {
            if (!box.checked) continue;
            bulk.values[row] = bulk.one ?? '';
            inputs.get(row).value = bulk.one ?? '';
          }
          state.preview = null;
        }),
        button('Позначити всіх', () => { for (const [row, box] of boxes) { box.checked = true; bulk.checked.add(row); } }),
        button('Зняти позначки', () => { for (const [row, box] of boxes) { box.checked = false; bulk.checked.delete(row); } })),
      rows.length ? table : el('p', { class: 'ws-lib-note', text: 'У розділі немає записів з особами.' }),
      el('div', { class: 'ws-lib-actions' },
        button('Переглянути зміни', () => run(async () => {
          const entries = rows.filter(({ record }) => bulk.checked.has(record.row))
            .map(({ record, current }) => ({ record, value: bulk.values[record.row] ?? current }));
          const request = buildBatchRequest(view, bulk.fieldId, entries);
          if (!request.batch.length) {
            say('Змін немає: позначте осіб і впишіть нові значення.');
            return;
          }
          state.preview = Object.assign(await api.preview(state.folderId, state.file.name, request), { action: 'batch', request });
        }), { class: 'ws-btn ws-primary' }),
        button('Закрити', () => { state.bulk = null; state.preview = null; render(); })),
      state.preview?.action === 'batch' ? previewBlock([]) : null);
  }

  function render() {
    if (state.blocked) {
      body.replaceChildren(el('p', { class: 'ws-lib-note', text: `${state.blocked} Вкладка запрацює після оновлення застосунку з дозволами репозиторію таблиць.` }));
      return;
    }
    if (toolbar) toolbar.replaceChildren(folderBar());
    if (!state.file) {
      const dash = state.mode === 'dash' || state.mode === 'people' ? showDashboard() : null;
      const tabs = modeSwitch();
      // Панель вкладки: вузол дашборда або обгортка плиток.
      filesSlot = dash ? null : el('div', { class: 'ws-tables-files eb-stack' }, fileTiles());
      const panel = tabs ? dash ?? filesSlot : dash ?? fileTiles();
      if (tabs) {
        panel.id = PANEL_ID;
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', tabId(state.mode));
      }
      // easyBASE передає `toolbar` — вибір теки живе в його чорній шапці, а не над вкладками.
      body.replaceChildren(...[toolbar ? null : folderBar(), tabs, panel].filter(Boolean));
      return;
    }
    const header = el('div', { class: 'ws-lib-toolbar' },
      button('← До тек', () => { closeFile(); render(); }),
      el('strong', { class: 'ws-lib-title', text: state.file.name }),
      el('span', { class: `ws-tables-chip ws-tables-chip-${fileChip(state.file).tone}`, text: fileChip(state.file).label }),
      editorButton(state.file));
    if (state.doc) {
      body.replaceChildren(header, documentView());
      return;
    }
    const content = state.view && state.bulk
      ? bulkPanel()
      : state.view
      ? el('div', { class: 'ws-tables-split' }, recordList(), recordForm())
      : el('p', { class: 'ws-lib-note', text: 'У книзі немає аркушів.' });
    columnsSlot = state.view ? el('div', { class: 'ws-tables-columns-slot' }, columnsNode()) : null;
    body.replaceChildren(...[header, sheetTabs(), columnsSlot, fileTools(), historyBlock(), content].filter(Boolean));
  }

  // ── EasyFLY → колектив, частина 2б: «Таблиці» самі вносять свіжі дані пілотів у XLSX теки. ──
  // Лише поки вкладка відкрита й вікно видиме: при відкритті й далі кожні POLL_MS. Порядок:
  // запис файлів батчами з expectedDigest (копія в історії робить Rust) → рядки журналу →
  // позначка «внесено» в профіль. Збій одного файла не зупиняє інші й повториться наступного разу.
  // founder: остання відповідь казала, що я засновник колективу (null — ще не знаємо): лише тоді знімаємо клітинки.
  const easyfly = { timer: 0, running: false, founder: null };

  // Ключа ще немає чи він зіпсований — {}; збій читання профілю — виняток (опитування зупиняється,
  // щоб не скинути позначки «внесено» й не повторювати журнал).
  async function readJson(key) {
    const record = await profile.read(key);
    try {
      const value = JSON.parse(record?.value || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  }

  async function selfUpdateMarks(folderId) {
    if (!profile.available) return {};
    const applied = normalizeApplied((await readJson(APPLIED_KEY).catch(() => ({})))[folderId]);
    return Object.fromEntries(Object.keys(applied.people).map(person => [person, selfUpdateMark(applied, person)]));
  }

  function showEasyfly(status) {
    const textValue = statusText(status);
    easyflyLine.textContent = textValue;
    easyflyLine.hidden = !textValue;
    easyflyLine.dataset.tone = status?.code === 'needs-password' || status?.failed ? 'warn' : '';
  }

  // Вкладка видима: вузол у документі, панель вкладки не прихована, вікно не згорнуте.
  const tabVisible = () => root.isConnected && !root.closest('[hidden]') && !document.hidden;

  async function pollEasyfly() {
    const folderId = state.folderId;
    if (easyfly.running || !folderId || state.blocked || !profile.available || !tabVisible()) return;
    easyfly.running = true;
    let refreshed = false;
    try {
      // Зміни клітинок таблиць засновника (2в): знімок теки порівнюється з попереднім. Знімок несе
      // ревізію читача й підписи розмаху людей: зміна читання (нова ревізія, запис став на інші
      // рядки) лише запам'ятовується, нічого не шлеться (tableCellChanges, `rebased`).
      let books = null;
      let cellChanges = { changes: [], next: null };
      const baselines = await readJson(CELL_BASELINE_KEY);
      if (easyfly.founder !== false) {
        try {
          books = (await readFolderBooks(api, folderId, { sort: sortRepoFiles })).books;
          cellChanges = tableCellChanges(books, baselines[folderId]);
        } catch {
          books = null; // Теку не прочитано: цього разу без змін клітинок.
        }
      }
      const inbox = await api.shareInbox(true, cellsForInbox(cellChanges.changes));
      easyfly.founder = inbox?.code === 'ok' ? inbox.founder === true : inbox?.code === 'none' ? false : easyfly.founder;
      if (inbox?.code !== 'ok') {
        showEasyfly({ code: inbox?.code ?? 'none' });
        return;
      }
      let baseline = cellChanges.next
        ? mergeBaselineCells(cellChanges.next, unsentCells(cellChanges.changes, inbox.cellsTaken ?? 0))
        : baselines[folderId];
      const offline = (inbox.offline ?? []).length > 0;
      const all = await readJson(APPLIED_KEY);
      let applied = normalizeApplied(all[folderId]);
      const queue = await readJson(QUEUE_KEY);
      let journal = Array.isArray(queue[folderId]) ? queue[folderId] : [];
      let written = 0;
      let skipped = 0;
      let failed = 0;
      if (inbox.updates?.length) {
        books ??= (await readFolderBooks(api, folderId, { sort: sortRepoFiles })).books;
        const plan = planEasyflyWrites(inbox.updates, books, applied);
        journal = journal.concat(plan.journal);
        skipped = plan.journal.length;
        applied = mergeApplied(applied, plan.applied);
        const succeeded = [];
        for (const write of plan.writes) {
          try {
            await api.write(folderId, write.fileName, write.request);
            forgetFolderFile(folderId, write.fileName);
            succeeded.push(write.id);
            journal = journal.concat(write.journal);
            written += write.journal.filter(entry => entry.result === RESULT_WRITTEN).length;
            applied = mergeApplied(applied, write.applied);
            if (baseline) baseline = mergeBaselineCells(baseline, write.cells);
          } catch {
            failed += 1;
          }
        }
        applied = mergeApplied(applied, spansApplied(plan.spans, succeeded));
      }
      if (journal.length) {
        try {
          await api.journalAppend(folderId, journal.slice(0, QUEUE_LIMIT));
          journal = journal.slice(QUEUE_LIMIT);
        } catch {
          // Журнал відкрито в Excel чи інша причина: рядки лишаються в черзі профілю до наступного разу.
        }
      }
      // Переповнена черга (журнал довго недоступний): лишаємо найновіші рядки — це записи, що вже відбулися.
      queue[folderId] = journal.slice(-QUEUE_LIMIT * 2);
      if (!queue[folderId].length) delete queue[folderId];
      await profile.write(QUEUE_KEY, JSON.stringify(queue));
      all[folderId] = applied;
      await profile.write(APPLIED_KEY, JSON.stringify(all));
      if (baseline) {
        baselines[folderId] = baseline;
        await profile.write(CELL_BASELINE_KEY, JSON.stringify(baselines));
      }
      showEasyfly({
        code: 'ok', written, skipped, failed, offline, at: new Date(),
        forwarded: (inbox.forwarded ?? 0) + (inbox.cellsForwarded ?? 0), forwardFailed: inbox.forwardFailed === true,
      });
      if (written) {
        refreshed = true;
        dashboard?.view?.then(view => view?.refresh());
      }
    } catch (error) {
      showEasyfly(null);
      console.warn('EasyWAR: оновлення EasyFLY для таблиць не виконано:', errorText(error));
    } finally {
      easyfly.running = false;
      // Кожен такт: записали — дашборд перечитав теку; ні (і поза колективом теж) — лише перевіряє,
      // чи файли теки не змінили поза EasyWAR (table_repo_scan: «змінено» й розмір).
      if (!refreshed) dashboard?.view?.then(view => view?.checkStale());
    }
  }

  function startEasyfly() {
    clearInterval(easyfly.timer);
    pollEasyfly();
    easyfly.timer = setInterval(() => {
      if (!root.isConnected) clearInterval(easyfly.timer);
      else pollEasyfly();
    }, POLL_MS);
  }
  // Повернулися у вікно: оновлюємо одразу (Rust сам не звертається до сервера частіше разу на 2 хв).
  document.addEventListener('visibilitychange', () => { if (easyfly.timer && tabVisible()) pollEasyfly(); });

  render();
  return {
    activate: async () => { await run(loadFolders); startEasyfly(); },
    leave: leaveDashboard,
    isDirty: dashboardDirty,
  };
}

// Черга рядків журналу, які не вдалося дописати (журнал відкрито в Excel): { [id теки]: [рядок] }.
const QUEUE_KEY = 'tables.easyfly.journal-queue';
const QUEUE_LIMIT = 500;

// Знак підрозділу в шапці дашборда: { [id теки]: id знака } у даних профілю (`tables.emblems`).
const EMBLEMS_KEY = 'tables.emblems';
const emblemStore = (profile, folderId) => folderValueStore(profile, folderId, EMBLEMS_KEY);
// Власний знак бригади (картинка, зменшена до 256 px, data:-рядок): { [id теки]: рядок } (`tables.emblem-images`).
// Ключ даних профілю — лише малі літери (profile_data_set відхиляє великі), тож за старою назвою
// «tables.emblemImages» нічого ніколи не збереглося і читати її не треба.
const EMBLEM_IMAGES_KEY = 'tables.emblem-images';
const emblemImageStore = (profile, folderId) => folderValueStore(profile, folderId, EMBLEM_IMAGES_KEY);
function folderValueStore(profile, folderId, key) {
  if (!profile.available) return null;
  const readAll = async () => {
    try { return JSON.parse((await profile.read(key))?.value || '{}') || {}; } catch { return {}; }
  };
  return {
    load: async () => (await readAll())[folderId] || '',
    save: async id => {
      const all = await readAll();
      if (id) all[folderId] = id; else delete all[folderId];
      await profile.write(key, JSON.stringify(all));
    },
  };
}

/**
 * «Прибрати теку»: дашборд цієї теки (`{ folderId, view: проміс }` або null) записує відкладене й знімає
 * слухачі. Викликати до forgetFolderData. → чи був дашборд цієї теки.
 */
export async function closeFolderDashboard(dashboard, folderId) {
  if (!dashboard || dashboard.folderId !== folderId) return false;
  const view = await Promise.resolve(dashboard.view).catch(() => null);
  try {
    await view?.dispose?.();
  } catch {
    // Запис не вдався: дані теки однаково стираються далі.
  }
  return true;
}

/**
 * «Прибрати теку»: забути все, що профіль тримав для неї, — документ easyBASE
 * (`tables.easybase.<id теки>`) і запис теки в `tables.emblems` та `tables.emblem-images`.
 * Записує лише ті записи, де тека була; порожній запис прибирається. Помилки не зупиняють решту:
 * саму теку з переліку вже прибрано, а файли на диску не змінюються.
 */
export async function forgetFolderData(profile, folderId) {
  if (!profile?.available || !folderId) return;
  await forgetFolderDocument(profile, folderId);
  for (const key of [EMBLEMS_KEY, EMBLEM_IMAGES_KEY]) {
    try {
      const all = JSON.parse((await profile.read(key))?.value || '{}') || {};
      if (!Object.hasOwn(all, folderId)) continue;
      delete all[folderId];
      if (Object.keys(all).length) await profile.write(key, JSON.stringify(all));
      else await profile.remove(key);
    } catch {
      // Профіль закрито чи запис пошкоджено: тека вже прибрана, знак лишиться без власника.
    }
  }
}
