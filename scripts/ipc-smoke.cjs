// Verifies the secure preload bridge and database operations inside the real
// Electron runtime. Start Electron with --remote-debugging-port=9222 first.
async function main() {
  const targets = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const page = targets.find((t) => t.type === 'page' && t.url.startsWith('file:'));
  if (!page) throw new Error('Electron page target not found');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Runtime.enable');
  const expression = `(async () => {
    const api = window.ledgerAPI;
    if (!api || !api.isElectron) return { bridge: false };
    const accountsBefore = await api.invoke('accounts.list');
    const name = 'IPC-test-' + Date.now();
    const account = await api.invoke('accounts.create', { name, type: 'bank', initial_balance: 100000 });
    const cats = await api.invoke('categories.list', { type: 'income' });
    const tx = await api.invoke('transactions.create', {
      type: 'income', amount: 50000, account_id: account.id,
      category_id: cats[0].id, date: '2026-01-15'
    });
    const dash = await api.invoke('dashboard.summary', {});
    await api.invoke('transactions.delete', { id: tx.id });
    await api.invoke('accounts.delete', { id: account.id });
    return {
      bridge: true,
      accountsBefore: accountsBefore.length,
      balanceRial: account.balance,
      txRial: tx.amount,
      totalBalanceRial: dash.totalBalance,
      totalIncomeRial: dash.totalIncome,
      cleanedUp: (await api.invoke('accounts.list')).length === accountsBefore.length
    };
  })()`;
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  console.log(JSON.stringify(result.result?.result?.value ?? result, null, 2));
  if (result.result?.exceptionDetails) console.error(result.result.exceptionDetails.text);
  ws.close();
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
