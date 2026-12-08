// easyBASE у «Робочому середовищі» → «Дані»: репозиторій таблиць користувача і дашборд теки
// (код — ../tables.js, той самий, що раніше жив у вкладці «Таблиці» оболонки). Теки лишаються на
// диску, EasyWAR зберігає лише шляхи до них. Працює лише в настільному застосунку (команди
// table_repo_* / excel_form_* / doc_table_*), тому відкривається в iframe головного вікна, а не у
// вікні редактора. Посилання з «Мого дашборда» (&tab=tables&mode=dash&folder=…) відкриває потрібний режим.
import { findInvoke } from '../workspace-host.js';
import { tablesDeepLink } from '../tables-mine-core.js';
import { mountTables } from '../tables.js';
import './easybase.css';
import './easybase-modules.css';

const MARK = new URL('../../brand-art/easybase-mark.webp', import.meta.url).href;

/**
 * Чорна шапка easyBASE: «← Розділи», вибір теки (заповнює tables.js через `toolbar`), праворуч емблема й Easy/BASE.
 * `beforeClose()` — проміс: чи можна закривати (конструктор дашборда спершу питає «Прийняти зміни?»).
 */
function brandBar(beforeClose = async () => true) {
  const bar = document.createElement('header');
  bar.className = 'eb-bar';
  const inner = document.createElement('div');
  inner.className = 'eb-bar-inner';
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'ws-btn eb-back';
  back.textContent = '← Розділи';
  back.addEventListener('click', async () => {
    try {
      if (!(await beforeClose())) return;
      window.parent?.EW_WORKSPACE?.requestClose?.();
    } catch (error) { console.error(error); }
  });
  const toolbar = document.createElement('div');
  toolbar.className = 'eb-toolbar';
  const brand = document.createElement('div');
  brand.className = 'eb-brand';
  const mark = document.createElement('img');
  mark.className = 'eb-mark';
  mark.src = MARK;
  mark.alt = '';
  mark.width = 40;
  mark.height = 40;
  const name = document.createElement('span');
  name.className = 'eb-name';
  const base = document.createElement('b');
  base.textContent = 'BASE';
  name.append('Easy', base);
  brand.append(name, mark);
  inner.append(back, toolbar, brand);
  bar.append(inner);
  return { bar, toolbar };
}

export const contract = 1;

export async function mount(container) {
  document.body.classList.add('ws-easybase-page');
  const root = document.createElement('section');
  root.className = 'ws-home-main ws-library ws-tables-panel ws-easybase';
  let mounted = null;
  const { bar, toolbar } = brandBar(() => (mounted ? mounted.leave() : Promise.resolve(true)));
  container.replaceChildren(bar, root);
  const invoke = findInvoke(window);
  if (!invoke) {
    const note = document.createElement('p');
    note.className = 'ws-lib-note';
    note.textContent = 'easyBASE доступний лише в застосунку EasyWAR: таблиці лежать у теках на цьому комп’ютері.';
    root.append(note);
    return {};
  }
  mounted = mountTables(root, { invoke, initial: tablesDeepLink(location.search), toolbar });
  await mounted.activate();
  // Оболонка питає перед закриттям, якщо в конструкторі дашборда є неприйняті зміни (план easyBASE, Q8),
  // тим самим діалогом «Прийняти зміни?», що й «← Розділи»: beforeClose — проміс leave() (true — закривати).
  return { unmount: () => container.replaceChildren(), isDirty: () => mounted.isDirty(), beforeClose: () => mounted.leave() };
}
