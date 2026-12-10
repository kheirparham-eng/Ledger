import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { closeLedger, executeOperation, initLedger } from '../shared/db';
import type { Account, Category, DashboardData, DailySpending, ListResult, MonthlyBudget, NetWorthPoint, ReportData, SavingsGoal, Transaction, Transfer } from '../shared/types';
import { formatDate, formatMoney, normalizeMoneyDigits, parseTomanToRial, rialToTomanInput, sanitizeMoneyInput, todayIso } from '../src/lib/format';
import { toGregorian, toJalaali } from 'jalaali-js';

const WASM = path.resolve(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
let dir = '';
let caseNo = 0;

async function fresh() {
  closeLedger();
  caseNo += 1;
  dir = path.join(os.tmpdir(), 'ledger-tests', `${Date.now()}-${caseNo}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  await initLedger(path.join(dir, 'ledger.sqlite'), WASM);
}

const op = <T = any>(name: string, payload: any = {}): Promise<T> => executeOperation(name, payload);

async function account(name: string, initialToman = 0, type: Account['type'] = 'bank') {
  return op<Account>('accounts.create', { name, type, initial_balance: initialToman * 10 });
}
async function category(name: string, type: 'income' | 'expense') {
  return op<Category>('categories.create', { name, type, color: '#2a9d8f' });
}
async function tx(type: 'income' | 'expense', toman: number, accountId: number, categoryId: number, date = '2025-01-15') {
  return op<Transaction>('transactions.create', { type, amount: toman * 10, account_id: accountId, category_id: categoryId, date });
}

beforeEach(fresh);

describe('money and currency', () => {
  it('converts Toman input to integer Rial without floating point', () => {
    assert.equal(parseTomanToRial('1,234,567'), 12_345_670);
    assert.equal(parseTomanToRial('۱۲۳۴۵۶۷'), 12_345_670);
    assert.equal(parseTomanToRial('150.5'), 1505);
    assert.equal(parseTomanToRial('٩٩٩'), 9990);
    assert.equal(parseTomanToRial('0', true), 0);
    assert.throws(() => parseTomanToRial('10.55'), /مبلغ/);
    assert.throws(() => parseTomanToRial('-5'), /مبلغ/);
  });

  it('stores Rial integer and formats back to Toman', () => {
    assert.equal(formatMoney(12_345_670, { display_unit: 'toman', show_separators: true }), '۱,۲۳۴,۵۶۷ تومان');
    assert.equal(formatMoney(12_345_670, { display_unit: 'rial', show_separators: false }), '۱۲۳۴۵۶۷۰ ریال');
    assert.equal(rialToTomanInput(12_345_670), '1234567');
    assert.equal(rialToTomanInput(1_000_010), '100001');
    assert.equal(parseTomanToRial(rialToTomanInput(8_999_999_999_999_995)), 8_999_999_999_999_995);
  });

  it('rounds to the nearest Toman instead of truncating', () => {
    const t = { display_unit: 'toman' as const, show_separators: true };
    assert.equal(formatMoney(99_499_995, t), '۹,۹۵۰,۰۰۰ تومان');
    assert.equal(formatMoney(12_500_005, t), '۱,۲۵۰,۰۰۱ تومان');
    assert.equal(formatMoney(12_500_004, t), '۱,۲۵۰,۰۰۰ تومان');
    assert.equal(formatMoney(4, t), '۰ تومان');
    assert.equal(formatMoney(5, t), '۱ تومان');
    assert.equal(formatMoney(-12_500_005, t), '-۱,۲۵۰,۰۰۱ تومان');
    assert.equal(formatMoney(-4, t), '۰ تومان');
  });

  it('cleans money field input and keeps a single digit script', () => {
    assert.equal(sanitizeMoneyInput('abc۱۲۵x000'), '۱۲۵000');
    assert.equal(sanitizeMoneyInput('12.34'), '12.3');
    assert.equal(sanitizeMoneyInput('1,234.5'), '1,234.5');
    assert.equal(sanitizeMoneyInput('12.5,6'), '12.5');
    assert.equal(normalizeMoneyDigits('abc۱۲۵x000'), '۱۲۵۰۰۰');
    assert.equal(normalizeMoneyDigits('1250000.5'), '۱۲۵۰۰۰۰.۵');
    assert.equal(normalizeMoneyDigits('12.34'), '۱۲.۳');
    assert.equal(normalizeMoneyDigits(''), '');
    // a cleaned value must always be accepted by the parser
    assert.equal(parseTomanToRial(normalizeMoneyDigits('۱۲۳۴۵۶۷')), 12_345_670);
  });
});

describe('Persian dates', () => {
  it('round-trips Jalali <-> Gregorian', () => {
    const cases: Array<[number, number, number]> = [[1404, 1, 1], [1403, 12, 30], [1400, 7, 15], [1399, 12, 30], [1450, 6, 31]];
    for (const [jy, jm, jd] of cases) {
      const g = toGregorian(jy, jm, jd);
      const back = toJalaali(g.gy, g.gm, g.gd);
      assert.deepEqual(back, { jy, jm, jd });
    }
  });

  it('displays Jalali dates in the interface', () => {
    assert.equal(formatDate('2025-03-21'), '۱۴۰۴/۰۱/۰۱');
    assert.equal(formatDate('2025-03-20'), '۱۴۰۳/۱۲/۳۰');
  });

  it('uses the local calendar date instead of the UTC one', () => {
    // `toISOString().slice(0, 10)` would return yesterday's date between local
    // midnight and the UTC offset (e.g. 00:00–03:30 in Iran).
    assert.equal(todayIso(), new Date().toLocaleDateString('en-CA'));
    assert.match(todayIso(), /^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('schema and accounts', () => {
  it('seeds default categories once and creates accounts', async () => {
    const cats = await op<Category[]>('categories.list');
    assert.ok(cats.filter((c) => c.type === 'expense').length >= 9);
    assert.ok(cats.filter((c) => c.type === 'income').length >= 5);
    const a = await account('بانک', 100_000);
    assert.equal(a.balance, 1_000_000);
    assert.equal(a.type, 'bank');
    await assert.rejects(() => account('بانک', 0), /وجود دارد/);
  });

  it('hides archived accounts from mutations but keeps balances', async () => {
    const a = await account('پسانداز', 50_000, 'savings');
    await op('accounts.archive', { id: a.id, archived: true });
    const list = await op<Account[]>('accounts.list');
    assert.equal(list[0].archived, true);
    assert.equal(list[0].balance, 500_000);
    const inc = await op<Category[]>('categories.list', { type: 'income' });
    await assert.rejects(() => tx('income', 100, a.id, inc[0].id), /بایگانی/);
  });

  it('deletes an account even when it has transactions and transfers', async () => {
    const a = await account('جاری', 10_000);
    const b = await account('دوم', 20_000);
    const cats = await op<Category[]>('categories.list');
    const inc = cats.find((c) => c.type === 'income')!;
    const exp = cats.find((c) => c.type === 'expense')!;
    await tx('income', 500, a.id, inc.id);
    await tx('expense', 200, a.id, exp.id);
    await op('transfers.create', { amount: 5_000 * 10, from_account_id: a.id, to_account_id: b.id, date: '2025-02-01' });

    // The counts shown in the confirmation dialog must be accurate.
    const before = await op<Account[]>('accounts.list');
    const target = before.find((x) => x.id === a.id)!;
    assert.equal(target.transaction_count, 2);
    assert.equal(target.transfer_count, 1);
    assert.equal(before.find((x) => x.id === b.id)!.transfer_count, 1);
    assert.equal(before.find((x) => x.id === a.id)!.balance, 53_000);

    const res = await op<{ id: number; transactions: number; transfers: number }>('accounts.delete', { id: a.id });
    assert.equal(res.id, a.id);
    assert.equal(res.transactions, 2);
    assert.equal(res.transfers, 1);

    const after = await op<Account[]>('accounts.list');
    assert.ok(!after.some((x) => x.id === a.id));
    // The transfer went with the account, so b returns to its opening balance
    // and no report keeps counting money that no longer exists.
    const survivor = after.find((x) => x.id === b.id)!;
    assert.equal(survivor.balance, 200_000);
    assert.equal(survivor.transfer_count, 0);
    const dash = await op<DashboardData>('dashboard.summary');
    assert.equal(dash.totalBalance, 200_000);

    // An unused account still deletes, with nothing removed alongside it.
    const empty = await account('خالی', 0);
    const res2 = await op<{ id: number; transactions: number; transfers: number }>('accounts.delete', { id: empty.id });
    assert.equal(res2.transactions, 0);
    assert.equal(res2.transfers, 0);
    assert.equal((await op<Account[]>('accounts.list')).length, 1);
  });
});

describe('transactions and balances', () => {
  it('calculates income, expense, net flow and balances from records', async () => {
    const a = await account('اصلی', 100_000);
    const cats = await op<Category[]>('categories.list');
    const income = cats.find((c) => c.type === 'income')!;
    const expense = cats.find((c) => c.type === 'expense')!;
    await tx('income', 20_000, a.id, income.id, '2025-01-05');
    await tx('expense', 7_500, a.id, expense.id, '2025-01-10');
    const list = await op<Account[]>('accounts.list');
    assert.equal(list[0].balance, 1_125_000);
    const dash = await op<DashboardData>('dashboard.summary');
    assert.equal(dash.totalIncome, 200_000);
    assert.equal(dash.totalExpense, 75_000);
    assert.equal(dash.netFlow, 125_000);
    assert.equal(dash.totalBalance, 1_125_000);
    assert.equal(dash.recent.length, 2);
    assert.equal(dash.expenseByCategory[0].amount, 75_000);
  });

  it('recomputes balances correctly after editing and deleting a transaction', async () => {
    const a = await account('اصلی', 100_000);
    const cats = await op<Category[]>('categories.list');
    const income = cats.find((c) => c.type === 'income')!;
    const expense = cats.find((c) => c.type === 'expense')!;
    const t1 = await tx('expense', 10_000, a.id, expense.id);
    await tx('income', 5_000, a.id, income.id);
    assert.equal((await op<Account[]>('accounts.list'))[0].balance, 950_000);
    await op('transactions.update', { id: t1.id, type: 'expense', amount: 4_000 * 10, account_id: a.id, category_id: expense.id, date: '2025-02-02' });
    assert.equal((await op<Account[]>('accounts.list'))[0].balance, 1_010_000);
    await op('transactions.delete', { id: t1.id });
    assert.equal((await op<Account[]>('accounts.list'))[0].balance, 1_050_000);
  });

  it('rejects expenses larger than available balance', async () => {
    const a = await account('کوچک', 10_000);
    const expense = (await op<Category[]>('categories.list', { type: 'expense' }))[0];
    await assert.rejects(() => tx('expense', 10_001, a.id, expense.id), /موجودی/);
  });

  it('rejects invalid amounts, types and mismatched categories', async () => {
    const a = await account('اصلی', 0);
    const cats = await op<Category[]>('categories.list');
    const income = cats.find((c) => c.type === 'income')!;
    const expense = cats.find((c) => c.type === 'expense')!;
    await assert.rejects(() => tx('expense', -5, a.id, expense.id), /مبلغ/);
    await assert.rejects(() => op('transactions.create', { type: 'income', amount: 10, account_id: a.id, category_id: expense.id, date: '2025-01-01' }), /دسته/);
    await assert.rejects(() => op('transactions.create', { type: 'saving', amount: 10, account_id: a.id, category_id: income.id, date: '2025-01-01' }), /نامعتبر/);
  });

  it('filters and sorts transactions by date, account, type and search', async () => {
    const a = await account('اصلی', 0);
    const b = await account('دیگر', 0);
    const income = (await op<Category[]>('categories.list', { type: 'income' }))[0];
    await tx('income', 100, a.id, income.id, '2025-01-05');
    await tx('income', 200, b.id, income.id, '2025-03-05');
    const ranged = await op<ListResult<Transaction>>('transactions.list', { from: '2025-02-01', to: '2025-04-01' });
    assert.equal(ranged.total, 1);
    assert.equal(ranged.rows[0].amount, 2_000);
    const byAccount = await op<ListResult<Transaction>>('transactions.list', { account_id: a.id });
    assert.equal(byAccount.total, 1);
    const byType = await op<ListResult<Transaction>>('transactions.list', { type: 'expense' });
    assert.equal(byType.total, 0);
    const sorted = await op<ListResult<Transaction>>('transactions.list', { sort: 'amount_desc' });
    assert.equal(sorted.rows[0].amount, 2_000);
  });
});

describe('transfers', () => {
  it('moves money without affecting income and expense totals', async () => {
    const a = await account('مبدأ', 100_000);
    const b = await account('مقصد', 0);
    const tr = await op<Transfer>('transfers.create', { amount: 30_000 * 10, from_account_id: a.id, to_account_id: b.id, date: '2025-02-01' });
    assert.equal(tr.amount, 300_000);
    const accounts = await op<Account[]>('accounts.list');
    assert.equal(accounts.find((x) => x.id === a.id)!.balance, 700_000);
    assert.equal(accounts.find((x) => x.id === b.id)!.balance, 300_000);
    const dash = await op<DashboardData>('dashboard.summary');
    assert.equal(dash.totalIncome, 0);
    assert.equal(dash.totalExpense, 0);
    assert.equal(dash.totalBalance, 1_000_000);

    await op('transfers.update', { id: tr.id, amount: 10_000 * 10, from_account_id: a.id, to_account_id: b.id, date: '2025-02-02' });
    let after = await op<Account[]>('accounts.list');
    assert.equal(after.find((x) => x.id === a.id)!.balance, 900_000);
    assert.equal(after.find((x) => x.id === b.id)!.balance, 100_000);

    await op('transfers.delete', { id: tr.id });
    after = await op<Account[]>('accounts.list');
    assert.equal(after.find((x) => x.id === a.id)!.balance, 1_000_000);
    assert.equal(after.find((x) => x.id === b.id)!.balance, 0);
  });

  it('rejects same-account and overdraft transfers', async () => {
    const a = await account('الف', 100_000);
    const b = await account('ب', 0);
    await assert.rejects(() => op('transfers.create', { amount: 100, from_account_id: a.id, to_account_id: a.id, date: '2025-01-01' }), /متفاوت/);
    await assert.rejects(() => op('transfers.create', { amount: 100_001 * 10, from_account_id: a.id, to_account_id: b.id, date: '2025-01-01' }), /موجودی/);
  });

  it('rejects an edit that would overdraw the source account', async () => {
    const a = await account('مبدأ', 100_000);
    const b = await account('مقصد', 0);
    const tr = await op<Transfer>('transfers.create', { amount: 50_000 * 10, from_account_id: a.id, to_account_id: b.id, date: '2025-02-01' });
    // 100_000 تومان available. Raising the transfer to 150_000 must fail even
    // though the transfer being edited is excluded from the balance — adding
    // its previous amount back would let the source account go to -50_000.
    await assert.rejects(
      () => op('transfers.update', { id: tr.id, amount: 150_000 * 10, from_account_id: a.id, to_account_id: b.id, date: '2025-02-01' }),
      /موجودی/);
    const after = await op<Account[]>('accounts.list');
    assert.equal(after.find((x) => x.id === a.id)!.balance, 500_000);
    assert.equal(after.find((x) => x.id === b.id)!.balance, 500_000);
    // and the allowed direction still works
    await op('transfers.update', { id: tr.id, amount: 100_000 * 10, from_account_id: a.id, to_account_id: b.id, date: '2025-02-01' });
    const final = await op<Account[]>('accounts.list');
    assert.equal(final.find((x) => x.id === a.id)!.balance, 0);
    assert.equal(final.find((x) => x.id === b.id)!.balance, 1_000_000);
  });
});

describe('categories', () => {
  it('requires reassignment before deleting a used category', async () => {
    const a = await account('اصلی', 100_000);
    const cats = await op<Category[]>('categories.list', { type: 'expense' });
    const used = cats[0];
    const replacement = cats[1];
    await tx('expense', 1_000, a.id, used.id);
    await assert.rejects(() => op('categories.delete', { id: used.id }), (e: any) => e.code === 'CATEGORY_IN_USE');
    const result = await op<{ reassigned: number }>('categories.delete', { id: used.id, reassign_to: replacement.id });
    assert.equal(result.reassigned, 1);
    const t = (await op<ListResult<Transaction>>('transactions.list')).rows[0];
    assert.equal(t.category_id, replacement.id);
    assert.equal((await op<Category[]>('categories.list', { type: 'expense' })).some((c) => c.id === used.id), false);
  });

  it('does not allow changing the type of an in-use category', async () => {
    const a = await account('اصلی', 100_000);
    const expense = (await op<Category[]>('categories.list', { type: 'expense' }))[0];
    await tx('expense', 100, a.id, expense.id);
    await assert.rejects(() => op('categories.update', { id: expense.id, name: expense.name, type: 'income' }), /نوع/);
  });
});

describe('reports and settings', () => {
  it('builds monthly reports and account balance overview', async () => {
    const a = await account('اصلی', 50_000);
    const cats = await op<Category[]>('categories.list');
    await tx('income', 100_000, a.id, cats.find((c) => c.type === 'income')!.id, '2025-01-10');
    await tx('expense', 30_000, a.id, cats.find((c) => c.type === 'expense')!.id, '2025-01-12');
    await tx('income', 80_000, a.id, cats.find((c) => c.type === 'income')!.id, '2025-02-10');
    const report = await op<ReportData>('reports.summary');
    assert.equal(report.totals.income, 1_800_000);
    assert.equal(report.totals.expense, 300_000);
    assert.equal(report.totals.savings, 1_500_000);
    assert.equal(report.monthly.length, 2);
    assert.equal(report.accountBalances[0].balance, 2_000_000);
    const filtered = await op<ReportData>('reports.summary', { from: '2025-02-01', to: '2025-02-28' });
    assert.equal(filtered.totals.income, 800_000);
  });

  it('persists settings changes', async () => {
    await op('settings.update', { display_unit: 'rial', theme: 'dark', show_separators: false });
    const s = await op('settings.get');
    assert.equal(s.display_unit, 'rial');
    assert.equal(s.theme, 'dark');
    assert.equal(s.show_separators, false);
  });

  it('buckets monthly reports by Persian month, not Gregorian', async () => {
    const a = await account('اصلی', 0);
    const inc = (await op<Category[]>('categories.list', { type: 'income' }))[0];
    // 2025-03-20 = 29 Esfand 1403, 2025-03-22 = 2 Farvardin 1404:
    // one Gregorian month, two Persian months (Nowruz boundary).
    await tx('income', 10_000, a.id, inc.id, '2025-03-20');
    await tx('income', 20_000, a.id, inc.id, '2025-03-22');
    const report = await op<ReportData>('reports.summary');
    const keys = report.monthly.map((m) => m.month);
    assert.equal(report.monthly.length, 2, `got ${keys.join(', ')}`);
    assert.ok(keys.includes('1403-12'), `got ${keys.join(', ')}`);
    assert.ok(keys.includes('1404-01'), `got ${keys.join(', ')}`);
    const dash = await op<DashboardData>('dashboard.summary');
    assert.equal(dash.monthly.length, 2);
    assert.ok(dash.monthly.every((m) => m.month === '1403-12' || m.month === '1404-01'));
  });
});

describe('input validation and IPC safety', () => {
  it('rejects unknown operations and malformed payloads', async () => {
    await assert.rejects(() => op('DROP TABLE accounts'), /عملیات نامعتبر/);
    await assert.rejects(() => op('accounts.create', { name: '', type: 'bank', initial_balance: 0 }), /نام حساب/);
    await assert.rejects(() => op('accounts.create', { name: 'x', type: 'crypto', initial_balance: 0 }), /نوع حساب/);
    await assert.rejects(() => op('transactions.create', { type: 'expense', amount: 99999999999999999, account_id: 1, category_id: 1, date: '2025-01-01' }), /مبلغ/);
    await assert.rejects(() => op('transactions.create', { type: 'expense', amount: 100, account_id: 1, category_id: 1, date: '2025-13-01' }), /تاریخ/);
    await assert.rejects(() => op('data.restore', { path: 'C:\\does-not-exist.sqlite' }), /یافت نشد/);
  });
});

describe('backup and export', () => {
  it('backs up, restores and keeps a safety copy', async () => {
    const a = await account('اصلی', 100_000);
    const inc = (await op<Category[]>('categories.list', { type: 'income' }))[0];
    await tx('income', 10_000, a.id, inc.id);
    const backup = await op<{ path: string }>('data.backup');
    assert.ok(fs.existsSync(backup.path));
    await tx('income', 50_000, a.id, inc.id);
    assert.equal((await op<DashboardData>('dashboard.summary')).totalIncome, 600_000);
    await op('data.restore', { path: backup.path });
    assert.equal((await op<DashboardData>('dashboard.summary')).totalIncome, 100_000);
    const safety = fs.readdirSync(path.join(dir, 'backups')).filter((f) => f.includes('before-restore'));
    assert.equal(safety.length, 1);
  });

  it('exports CSV with Jalali dates and Toman amounts', async () => {
    const a = await account('اصلی', 100_000);
    const inc = (await op<Category[]>('categories.list', { type: 'income' }))[0];
    await tx('income', 12_345, a.id, inc.id, '2025-03-21');
    const result = await op<{ path: string }>('data.exportCsv', { kind: 'transactions' });
    const content = fs.readFileSync(result.path, 'utf8');
    assert.ok(content.includes('۱۴۰۴/۰۱/۰۱'));
    assert.ok(content.includes('"12345"'));
    assert.ok(content.includes('تومان'));
  });

  it('exports every row and neutralises spreadsheet formulas', async () => {
    const a = await account('اصلی', 1_000_000);
    const exp = (await op<Category[]>('categories.list', { type: 'expense' }))[0];
    // more than one screenful (the list page shows 20) so a `LIMIT`-based
    // export would silently drop rows
    for (let i = 0; i < 26; i++) await tx('expense', 100, a.id, exp.id, '2025-01-10');
    await op('transactions.create', { type: 'expense', amount: 100, account_id: a.id, category_id: exp.id, date: '2025-01-11', note: '=SUM(A1:A9)' });
    const result = await op<{ path: string }>('data.exportCsv', { kind: 'transactions' });
    const content = fs.readFileSync(result.path, 'utf8');
    const lines = content.split('\n').filter((l) => l.trim());
    assert.equal(lines.length, 28); // header + 27 rows
    // a note starting with "=" must not reach Excel as a live formula
    assert.ok(content.includes("'=SUM(A1:A9)"), 'formula should be prefixed');
    assert.ok(!content.includes('"=SUM'), 'formula must not be quoted raw');
  });
});

describe('monthly budgets', () => {
  it('creates, lists, updates and deletes a budget', async () => {
    const a = await account('اصلی', 1_000_000);
    const cats = await op<Category[]>('categories.list', { type: 'expense' });
    const food = cats.find((c) => c.name === 'خوراک')!;

    // Create a budget for Farvardin 1405 (2026-03-21 to 2026-04-19 Gregorian)
    const budget = await op<MonthlyBudget>('budgets.create', {
      category_id: food.id, month: '1405-01', amount: 2_000_000,
    });
    assert.equal(budget.category_id, food.id);
    assert.equal(budget.month, '1405-01');
    assert.equal(budget.amount, 2_000_000);

    // List budgets for that month
    const list = await op<MonthlyBudget[]>('budgets.list', { month: '1405-01' });
    assert.equal(list.length, 1);
    assert.equal(list[0].id, budget.id);
    assert.equal(list[0].spent, 0);

    // Add an expense in that category and month — spent should update
    await tx('expense', 500_000, a.id, food.id, '2026-04-01');
    const updated = await op<MonthlyBudget[]>('budgets.list', { month: '1405-01' });
    assert.equal(updated[0].spent, 5_000_000);

    // Update the budget
    await op('budgets.update', { id: budget.id, category_id: food.id, month: '1405-01', amount: 3_000_000 });
    const updated2 = await op<MonthlyBudget[]>('budgets.list', { month: '1405-01' });
    assert.equal(updated2[0].amount, 3_000_000);

    // Delete the budget
    await op('budgets.delete', { id: budget.id });
    const after = await op<MonthlyBudget[]>('budgets.list', { month: '1405-01' });
    assert.equal(after.length, 0);
  });

  it('rejects duplicate budget for same category and month', async () => {
    const cats = await op<Category[]>('categories.list', { type: 'expense' });
    const food = cats.find((c) => c.name === 'خوراک')!;
    await op('budgets.create', { category_id: food.id, month: '1405-02', amount: 1_000_000 });
    await assert.rejects(
      () => op('budgets.create', { category_id: food.id, month: '1405-02', amount: 2_000_000 }),
      /قبلاً/,
    );
  });

  it('rejects invalid month format and non-expense category', async () => {
    const cats = await op<Category[]>('categories.list', { type: 'income' });
    const salary = cats.find((c) => c.name === 'حقوق')!;
    await assert.rejects(
      () => op('budgets.create', { category_id: salary.id, month: '1405-01', amount: 1_000_000 }),
      /مطابقت/,
    );
    await assert.rejects(
      () => op('budgets.create', { category_id: 1, month: 'not-a-month', amount: 1_000_000 }),
      /نامعتبر/,
    );
  });
});

describe('savings goals', () => {
  it('creates, lists, updates and deletes a savings goal', async () => {
    const a = await account(' پسانداز', 5_000_000, 'savings');
    const cats = await op<Category[]>('categories.list', { type: 'expense' });
    const food = cats.find((c) => c.name === 'خوراک')!;
    await tx('expense', 1_000_000, a.id, food.id);

    // Create a savings goal
    const goal = await op<SavingsGoal>('goals.create', {
      name: 'خرید ماشین',
      target_amount: 50_000_000,
      current_amount: 10_000_000,
      account_id: a.id,
      target_date: '2026-12-31',
    });
    assert.equal(goal.name, 'خرید ماشین');
    assert.equal(goal.target_amount, 50_000_000);
    assert.equal(goal.current_amount, 10_000_000);
    assert.equal(goal.account_id, a.id);
    assert.equal(goal.target_date, '2026-12-31');

    // List goals
    const list = await op<SavingsGoal[]>('goals.list');
    assert.equal(list.length, 1);
    assert.equal(list[0].id, goal.id);

    // Update the goal
    await op('goals.update', {
      id: goal.id, name: 'خرید ماشین جدید',
      target_amount: 60_000_000, current_amount: 15_000_000,
      account_id: a.id, target_date: '2027-01-31',
    });
    const updated = await op<SavingsGoal[]>('goals.list');
    assert.equal(updated[0].name, 'خرید ماشین جدید');
    assert.equal(updated[0].target_amount, 60_000_000);
    assert.equal(updated[0].current_amount, 15_000_000);

    // Delete the goal
    await op('goals.delete', { id: goal.id });
    const after = await op<SavingsGoal[]>('goals.list');
    assert.equal(after.length, 0);
  });

  it('rejects current amount exceeding target', async () => {
    await assert.rejects(
      () => op('goals.create', {
        name: 'هدف نامعتبر',
        target_amount: 1_000_000,
        current_amount: 2_000_000,
      }),
      /بیش از/,
    );
  });
});

describe('net worth trend', () => {
  it('computes running total balance across all accounts', async () => {
    const a = await account('اصلی', 100_000);
    const b = await account('دوم', 50_000);
    const cats = await op<Category[]>('categories.list');
    const inc = cats.find((c) => c.type === 'income')!;
    const exp = cats.find((c) => c.type === 'expense')!;

    // Initial: 100_000 Tomans = 1_000_000 Rial, 50_000 Tomans = 500_000 Rial → 1_500_000 total
    const trend = await op<NetWorthPoint[]>('networth.trend');
    assert.ok(trend.length > 0);
    const first = trend[trend.length - 1];
    assert.equal(first.balance, 1_500_000);

    // Add income of 20_000 Tomans = 200_000 Rials → total 1_700_000
    await tx('income', 20_000, a.id, inc.id, '2025-01-15');
    const trend2 = await op<NetWorthPoint[]>('networth.trend');
    const latest = trend2[trend2.length - 1];
    assert.equal(latest.balance, 1_700_000);

    // Add expense of 5_000 Tomans = 50_000 Rials → total 1_650_000
    await tx('expense', 5_000, a.id, exp.id, '2025-01-20');
    const trend3 = await op<NetWorthPoint[]>('networth.trend');
    assert.equal(trend3[trend3.length - 1].balance, 1_650_000);
  });

  it('filters net worth by date range', async () => {
    const a = await account('اصلی', 100_000);
    const cats = await op<Category[]>('categories.list');
    const inc = cats.find((c) => c.type === 'income')!;
    await tx('income', 10_000, a.id, inc.id, '2025-06-01');

    const full = await op<NetWorthPoint[]>('networth.trend');
    const limited = await op<NetWorthPoint[]>('networth.trend', { from: '2025-07-01', to: '2025-12-31' });
    // After July, the income from June shouldn't add to the running balance at the start
    assert.ok(limited.length > 0);
    assert.ok(limited.every((p) => p.date >= '2025-07-01' && p.date <= '2025-12-31'));
  });
});

describe('daily spending', () => {
  it('returns daily expenses grouped by date', async () => {
    const a = await account('اصلی', 100_000);
    const cats = await op<Category[]>('categories.list', { type: 'expense' });
    const food = cats.find((c) => c.name === 'خوراک')!;
    const transport = cats.find((c) => c.name === 'حمل‌ونقل')!;

    await tx('expense', 10_000, a.id, food.id, '2025-03-10');
    await tx('expense', 5_000, a.id, transport.id, '2025-03-10');
    await tx('expense', 20_000, a.id, food.id, '2025-03-11');

    const daily = await op<DailySpending[]>('spending.daily');
    assert.equal(daily.length, 2);
    const mar10 = daily.find((d) => d.date === '2025-03-10')!;
    // tx() multiplies Tomans by 10 → 10_000 Tomans = 100_000 Rials, 5_000 Tomans = 50_000 Rials
    assert.equal(mar10.amount, 150_000);
    const mar11 = daily.find((d) => d.date === '2025-03-11')!;
    assert.equal(mar11.amount, 200_000);
  });

  it('filters daily spending by date range', async () => {
    const a = await account('اصلی', 100_000);
    const cats = await op<Category[]>('categories.list', { type: 'expense' });
    const food = cats.find((c) => c.name === 'خوراک')!;
    await tx('expense', 10_000, a.id, food.id, '2025-01-10');
    await tx('expense', 20_000, a.id, food.id, '2025-02-10');

    const limited = await op<DailySpending[]>('spending.daily', { from: '2025-02-01', to: '2025-02-28' });
    assert.equal(limited.length, 1);
    assert.equal(limited[0].date, '2025-02-10');
    assert.equal(limited[0].amount, 200_000);
  });
});
