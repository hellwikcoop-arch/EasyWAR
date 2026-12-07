// «Колективи (LAN)»: той самий екран і ті самі колективи, що й у «Колективи (WAN)», але лише
// локальна мережа — без сервера EasyWAR і без сервера файлового середовища (рішення власника
// 07.12.2026). Серверні команди для цієї картки закриває ще й Rust (`ensure_collectives_wan`).
import { mount as mountCollectives } from '../collectives/app.js';

export const contract = 1;

export function mount(container, host) {
  return mountCollectives(container, host, { mode: 'lan' });
}
