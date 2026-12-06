// easyBASE у «Робочому середовищі» → «Дані»: репозиторій таблиць користувача і дашборд теки
// (код — ../tables.js, той самий, що раніше жив у вкладці «Таблиці» оболонки). Теки лишаються на
// диску, EasyWAR зберігає лише шляхи до них. Працює лише в настільному застосунку (команди
// table_repo_* / excel_form_* / doc_table_*), тому відкривається в iframe головного вікна, а не у
// вікні редактора. Посилання з «Мого дашборда» (&tab=tables&mode=dash&folder=…) відкриває потрібний режим.
import { findInvoke } from '../workspace-host.js';
import { tablesDeepLink } from '../tables-mine-core.js';
import { mountTables } from '../tables.js';
import './easybase.css';

const MARK = new URL('../../brand-art/easybase-mark.webp', import.meta.url).href;

/** Шапка easyBASE (макет власника 06.12.2026): емблема, «Easy» + «BASE» і підпис. */
function brandBar() {
  const bar = document.createElement('header');
  bar.className = 'eb-bar';
  const inner = document.createElement('div');
  inner.className = 'eb-bar-inner';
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
  const sub = document.createElement('span');
  sub.className = 'eb-sub';
  sub.textContent = 'Таблиці й дашборд';
  inner.append(mark, name, sub);
  bar.append(inner);
  return bar;
}

export const contract = 1;

export async function mount(container) {
  document.body.classList.add('ws-easybase-page');
  const root = document.createElement('section');
  root.className = 'ws-home-main ws-library ws-tables-panel ws-easybase';
  container.replaceChildren(brandBar(), root);
  const invoke = findInvoke(window);
  if (!invoke) {
    const note = document.createElement('p');
    note.className = 'ws-lib-note';
    note.textContent = 'easyBASE доступний лише в застосунку EasyWAR: таблиці лежать у теках на цьому комп’ютері.';
    root.append(note);
    return {};
  }
  const mounted = mountTables(root, { invoke, initial: tablesDeepLink(location.search) });
  await mounted.activate();
  return { unmount: () => container.replaceChildren() };
}
