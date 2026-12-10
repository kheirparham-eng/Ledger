// Connects to an Electron window started with --remote-debugging-port=9222,
// checks the rendered DOM, captures a screenshot and reports console errors.
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const targets = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const page = targets.find((t) => t.type === 'page' && t.url.startsWith('file:'));
  if (!page) throw new Error('Electron page target not found: ' + JSON.stringify(targets.map((t) => t.url)));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let seq = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map((a) => a.value || a.description).join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Runtime.enable');
  await send('Page.enable');
  await new Promise((resolve) => setTimeout(resolve, 2500));
  const evaluated = await send('Runtime.evaluate', {
    expression: `({
      title: document.title,
      dir: document.documentElement.dir,
      navCount: document.querySelectorAll('.nav-item').length,
      activeNav: document.querySelector('.nav-item.active')?.textContent,
      stats: [...document.querySelectorAll('.stat-value')].map(e => e.textContent),
      text: document.querySelector('.page-content')?.innerText.slice(0, 350)
    })`,
    returnByValue: true,
  });
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const out = path.join(__dirname, '..', 'smoke-electron.png');
  fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  console.log(JSON.stringify({ page: evaluated.result.result.value, errors, screenshot: out }, null, 2));
  ws.close();
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
