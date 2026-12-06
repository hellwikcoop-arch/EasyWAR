// Зонд WebView EasyFLY через DevTools-протокол (лише debug-APK: WebView у ньому налагоджуваний).
// Перезавантажує сторінку з увімкненими журналами і збирає винятки, консоль, стан документа
// і доступність сховищ. Пише JSON у файл з аргументу. Використовується android/ci/smoke.sh.
// Запуск: node android/ci/webview-probe.mjs <порт> <вихідний.json>
import { writeFileSync } from 'node:fs';

const [port = '9222', out = 'probe.json'] = process.argv.slice(2);
const result = { ok: false, exceptions: [], console: [], log: [], state: null, error: null };

function save() { writeFileSync(out, JSON.stringify(result, null, 2)); }

try {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const page = targets.find(t => t.type === 'page');
  if (!page) throw new Error(`немає сторінки серед цілей: ${JSON.stringify(targets).slice(0, 300)}`);
  result.url = page.url;
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, { resolve, reject });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
      return;
    }
    const p = msg.params || {};
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = p.exceptionDetails || {};
      result.exceptions.push(`${d.exception?.description || d.text} @${d.lineNumber}:${d.columnNumber}`.slice(0, 600));
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      result.console.push(`${p.type}: ${(p.args || []).map(a => a.value ?? a.description ?? '').join(' ')}`.slice(0, 400));
    } else if (msg.method === 'Log.entryAdded') {
      result.log.push(`${p.entry?.level}: ${p.entry?.text} ${p.entry?.url || ''}`.slice(0, 400));
    }
  };
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('WebSocket не відкрився')); });
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Page.reload', { ignoreCache: true });
  await new Promise(r => setTimeout(r, 15000));
  const expr = `(async () => {
    const s = { ready: document.readyState, secure: window.isSecureContext, origin: location.origin,
      bodyLength: document.body ? document.body.innerHTML.length : -1,
      text: document.body ? document.body.innerText.slice(0, 300) : '', ua: navigator.userAgent,
      subtle: !!(window.crypto && crypto.subtle), idb: typeof indexedDB };
    try { localStorage.setItem('__probe', '1'); localStorage.removeItem('__probe'); s.localStorage = 'ok'; }
    catch (e) { s.localStorage = String(e); }
    s.idbOpen = await new Promise(res => {
      try {
        const r = indexedDB.open('__probe', 1);
        const t = setTimeout(() => res('немає відповіді за 5 с'), 5000);
        r.onsuccess = () => { clearTimeout(t); r.result.close(); res('ok'); };
        r.onerror = () => { clearTimeout(t); res('error: ' + r.error); };
        r.onblocked = () => { clearTimeout(t); res('blocked'); };
      } catch (e) { res('throw: ' + e); }
    });
    return JSON.stringify(s);
  })()`;
  const ev = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  result.state = JSON.parse(ev.result.value);
  result.ok = true;
  ws.close();
} catch (err) {
  result.error = String(err?.stack || err);
}
save();
console.log(JSON.stringify(result, null, 2));
process.exit(0);
