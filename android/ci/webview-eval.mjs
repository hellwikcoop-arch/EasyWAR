// Виконує вираз у сторінці WebView EasyFLY через DevTools-протокол і друкує результат.
// Лише для CI (debug-APK). Запуск: node android/ci/webview-eval.mjs <порт> '<вираз JS>'
const [port, expression] = process.argv.slice(2);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find(t => t.type === 'page');
if (!page) { console.log('немає сторінки'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('WebSocket не відкрився')); });
ws.onmessage = ({ data }) => {
  const msg = JSON.parse(data);
  if (msg.id !== 1) return;
  const r = msg.result?.result;
  console.log(msg.error ? `помилка: ${msg.error.message}` : msg.result?.exceptionDetails ? `виняток: ${msg.result.exceptionDetails.exception?.description}` : String(r?.value));
  ws.close();
  process.exit(msg.error || msg.result?.exceptionDetails ? 1 : 0);
};
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
