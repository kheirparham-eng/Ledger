/**
 * Ledger database layer.
 *
 * Uses sql.js (the official SQLite engine compiled to WebAssembly) so the app
 * needs no native modules and works completely offline. The on-disk file is a
 * standard SQLite database. All monetary values are stored as INTEGER Rial and
 * all arithmetic is performed with BigInt, never floating point.
 */
import initSqlJs, { type Database } from 'sql.js';
import { toJalaali } from 'jalaali-js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  Account,
  AccountInput,
  AccountType,
  AppSettings,
  Category,
  CategoryInput,
  DashboardData,
  DateRange,
  ListTransactionsPayload,
  MonthPoint,
  MonthlyBudget,
  MonthlyBudgetInput,
  NetWorthPoint,
  OperationName,
  ReportData,
  DailySpending,
  SavingsGoal,
  SavingsGoalInput,
  Transaction,
  TransactionInput,
  Transfer,
  TransferInput,
  TxType,
} from './types';

const APP_VERSION = '1.2.1';
const MAX_RIAL = 9_000_000_000_000_000; // safely below Number.MAX_SAFE_INTEGER
const DB_HEADER = 'SQLite format 3\u0000';

export class DbError extends Error {
  code: string;
  constructor(message: string, code = 'ERROR') {
    super(message);
    this.code = code;
    this.name = 'DbError';
  }
}

function fail(message: string, code = 'VALIDATION'): never {
  throw new DbError(message, code);
}

let SQL: Awaited<ReturnType<typeof initSqlJs>> | null = null;
let db: Database | null = null;
let dbFilePath = '';

/* ------------------------------------------------------------------ */
/* validation                                                          */
/* ------------------------------------------------------------------ */

function asString(value: unknown, name: string, max = 300): string {
  if (typeof value !== 'string') fail(`«${name}» باید متن باشد.`);
  const s = value.trim();
  if (s.length > max) fail(`«${name}» خیلی طولانی است.`);
  return s;
}

function requiredString(value: unknown, name: string, max = 300): string {
  const s = asString(value ?? '', name, max);
  if (!s) fail(`«${name}» الزامی است.`);
  return s;
}

function asId(value: unknown, name: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) fail(`«${name}» نامعتبر است.`);
  return n;
}

/** Amounts arrive from the renderer as integer Rial. */
function asAmount(value: unknown, name: string, allowZero = false): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < (allowZero ? 0 : 1) || n > MAX_RIAL) {
    fail(allowZero ? `«${name}» باید عددی معتبر باشد.` : `«${name}» باید بزرگتر از صفر باشد.`);
  }
  return n;
}

function asDate(value: unknown, name = 'تاریخ'): string {
  const s = asString(value ?? '', name, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) fail(`«${name}» نامعتبر است.`);
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    fail(`«${name}» نامعتبر است.`);
  }
  return s;
}

function optionalDate(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return asDate(value, name);
}

function asType(value: unknown, name: string): TxType {
  if (value !== 'income' && value !== 'expense') fail(`«${name}» نامعتبر است.`);
  return value;
}

function asAccountType(value: unknown): AccountType {
  if (value !== 'bank' && value !== 'cash' && value !== 'savings') fail('نوع حساب نامعتبر است.');
  return value;
}

function asColor(value: unknown): string {
  if (value === undefined || value === null || value === '') return '#64748b';
  const s = asString(value, 'رنگ', 20);
  if (!/^#[0-9a-fA-F]{6}$/.test(s)) fail('رنگ نامعتبر است.');
  return s;
}

function asRange(payload: DateRange): { from?: string; to?: string } {
  return { from: optionalDate(payload.from, 'تاریخ شروع'), to: optionalDate(payload.to, 'تاریخ پایان') };
}

function asMonth(value: unknown, name: string): string {
  const s = asString(value ?? '', name);
  if (!/^\d{4}-\d{2}$/.test(s)) fail(`«${name}» نامعتبر است.`);
  const [, m] = s.split('-').map(Number);
  if (m < 1 || m > 12) fail(`«${name}» نامعتبر است.`);
  return s;
}

/* ------------------------------------------------------------------ */
/* low level helpers                                                   */
/* ------------------------------------------------------------------ */

function ensureDb(): Database {
  if (!db) fail('پایگاه داده آماده نیست.', 'NOT_READY');
  return db;
}

function all(sql: string, params: unknown[] = []): Record<string, any>[] {
  const result = ensureDb().exec(sql, params as any);
  if (!result.length) return [];
  const { columns, values } = result[0];
  return values.map((row) => {
    const obj: Record<string, any> = {};
    columns.forEach((c, i) => (obj[c] = row[i]));
    return obj;
  });
}

function one(sql: string, params: unknown[] = []): Record<string, any> | null {
  return all(sql, params)[0] ?? null;
}

function run(sql: string, params: unknown[] = []) {
  ensureDb().run(sql, params as any);
}

/** Writes the database bytes to disk: temp file first, then rename. */
function writeDatabaseFile(filePath: string, bytes: Uint8Array): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  try {
    fs.writeFileSync(tmp, Buffer.from(bytes));
    fs.renameSync(tmp, filePath);
  } catch {
    // Some Windows configurations refuse an atomic rename over an open file.
    fs.writeFileSync(filePath, Buffer.from(bytes));
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

function persist() {
  writeDatabaseFile(dbFilePath, ensureDb().export());
}

function transactional<T>(fn: () => T): T {
  run('BEGIN TRANSACTION');
  let result: T;
  try {
    result = fn();
    run('COMMIT');
  } catch (error) {
    // Only roll back if the transaction is still open — a failure that happened
    // after COMMIT must not be reported as a rollback-able error.
    try { run('ROLLBACK'); } catch { /* already committed or nothing to undo */ }
    throw error;
  }
  try {
    persist();
  } catch {
    // The change is already committed. Report it honestly instead of letting the
    // caller assume nothing was saved and retry (which would duplicate records).
    fail('تغییرات ثبت شد اما نوشتن پایگاه داده روی دیسک ناموفق بود. فضای دیسک را بررسی کنید و این عملیات را دوباره انجام ندهید.', 'PERSIST_FAILED');
  }
  return result;
}
/** Quotes a CSV cell and neutralises spreadsheet formula injection
 *  (leading `=`, `+`, `-`, `@`, TAB or CR). Plain numbers are left alone so they
 *  stay numeric in Excel/Sheets; everything else gets a leading apostrophe. */
function esc(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/* ------------------------------------------------------------------ */
/* initialization & migrations                                         */
/* ------------------------------------------------------------------ */

const DEFAULT_CATEGORIES: Array<{ name: string; type: TxType; color: string }> = [
  { name: 'خوراک', type: 'expense', color: '#e07a5f' },
  { name: 'حمل‌ونقل', type: 'expense', color: '#3d8bfd' },
  { name: 'خرید', type: 'expense', color: '#9b5de5' },
  { name: 'مسکن', type: 'expense', color: '#2a9d8f' },
  { name: 'درمان', type: 'expense', color: '#ef476f' },
  { name: 'تفریح', type: 'expense', color: '#f4a261' },
  { name: 'آموزش', type: 'expense', color: '#457b9d' },
  { name: 'قبوض', type: 'expense', color: '#d4a017' },
  { name: 'سایر', type: 'expense', color: '#8d99ae' },
  { name: 'حقوق', type: 'income', color: '#2a9d8f' },
  { name: 'درآمد جانبی', type: 'income', color: '#3d8bfd' },
  { name: 'هدیه', type: 'income', color: '#f4a261' },
  { name: 'سرمایه‌گذاری', type: 'income', color: '#9b5de5' },
  { name: 'سایر', type: 'income', color: '#8d99ae' },
];

export async function initLedger(filePath: string, wasmPath?: string): Promise<void> {
  if (db) return;
  SQL = await initSqlJs({
    locateFile: () => wasmPath || path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
  });
  dbFilePath = filePath;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (fs.existsSync(filePath)) {
    const bytes = fs.readFileSync(filePath);
    if (bytes.length && bytes.subarray(0, 16).toString() !== DB_HEADER) {
      fail('فایل پایگاه داده معتبر نیست.', 'CORRUPT_DB');
    }
    db = bytes.length ? new SQL.Database(bytes) : new SQL.Database();
  } else {
    db = new SQL.Database();
  }

  run('PRAGMA foreign_keys = ON');
  const versionRow = one('PRAGMA user_version');
  const version = Number(versionRow?.user_version ?? 0);

  if (version < 1) {
    run(`CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('bank','cash','savings')),
      initial_balance INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0
    )`);
    run(`CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('income','expense')),
      color TEXT NOT NULL DEFAULT '#64748b',
      is_default INTEGER NOT NULL DEFAULT 0
    )`);
    run(`CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK (type IN ('income','expense')),
      amount INTEGER NOT NULL CHECK (amount > 0),
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
      date TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);
    run(`CREATE TABLE IF NOT EXISTS transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      amount INTEGER NOT NULL CHECK (amount > 0),
      from_account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      to_account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      date TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK (from_account_id <> to_account_id)
    )`);
    run(`CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`);
    run('CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date)');
    run('CREATE INDEX IF NOT EXISTS idx_tx_account ON transactions(account_id)');
    run('CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category_id)');
    run('CREATE INDEX IF NOT EXISTS idx_transfer_date ON transfers(date)');
    for (const c of DEFAULT_CATEGORIES) {
      run('INSERT INTO categories (name, type, color, is_default) VALUES (?,?,?,1)', [c.name, c.type, c.color]);
    }
    run('PRAGMA user_version = 1');
    persist();
  }

  // Version 2: monthly budgets and savings goals.
  if (version < 2) {
    run(`CREATE TABLE IF NOT EXISTS monthly_budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      month TEXT NOT NULL CHECK (month GLOB '????-??'),
      amount INTEGER NOT NULL CHECK (amount > 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(category_id, month)
    )`);
    run(`CREATE TABLE IF NOT EXISTS savings_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      target_amount INTEGER NOT NULL CHECK (target_amount > 0),
      current_amount INTEGER NOT NULL DEFAULT 0 CHECK (current_amount >= 0),
      account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      target_date TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0
    )`);
    run('CREATE INDEX IF NOT EXISTS idx_budget_month ON monthly_budgets(month)');
    run('CREATE INDEX IF NOT EXISTS idx_budget_category ON monthly_budgets(category_id)');
    run('CREATE INDEX IF NOT EXISTS idx_goal_archived ON savings_goals(archived)');
    run('PRAGMA user_version = 2');
    persist();
  }
  // Future schema versions are migrated here, one step at a time, without
  // touching existing user data.
}

export function closeLedger(): void {
  if (db) {
    try { persist(); } finally { db.close(); db = null; }
  }
}

/** Local calendar date as YYYY-MM-DD.
 *  `toISOString()` is UTC, which would date new records "yesterday" between
 *  midnight and the UTC offset (00:00–03:30 for Iran). */
function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/* ------------------------------------------------------------------ */
/* settings                                                            */
/* ------------------------------------------------------------------ */

const DEFAULT_SETTINGS: AppSettings = {
  display_unit: 'toman',
  theme: 'light',
  show_separators: true,
  first_run_complete: false,
  app_version: APP_VERSION,
};

export function getSettings(): AppSettings {
  const result = { ...DEFAULT_SETTINGS };
  for (const row of all('SELECT key, value FROM settings')) {
    try { (result as any)[row.key] = JSON.parse(row.value); } catch { /* ignore bad values */ }
  }
  return result;
}

function setSetting(key: string, value: unknown) {
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, JSON.stringify(value)]);
}

/* ------------------------------------------------------------------ */
/* balances                                                            */
/* ------------------------------------------------------------------ */

function computeBalances(excludeTxId?: number, excludeTransferId?: number): Map<number, bigint> {
  const balances = new Map<number, bigint>();
  for (const a of all('SELECT id, initial_balance FROM accounts')) {
    balances.set(Number(a.id), BigInt(a.initial_balance));
  }
  for (const t of all('SELECT id, account_id, type, amount FROM transactions')) {
    if (excludeTxId && Number(t.id) === excludeTxId) continue;
    const current = balances.get(Number(t.account_id)) ?? 0n;
    const amount = BigInt(t.amount);
    balances.set(Number(t.account_id), t.type === 'income' ? current + amount : current - amount);
  }
  for (const t of all('SELECT id, from_account_id, to_account_id, amount FROM transfers')) {
    if (excludeTransferId && Number(t.id) === excludeTransferId) continue;
    const amount = BigInt(t.amount);
    const from = balances.get(Number(t.from_account_id)) ?? 0n;
    const to = balances.get(Number(t.to_account_id)) ?? 0n;
    balances.set(Number(t.from_account_id), from - amount);
    balances.set(Number(t.to_account_id), to + amount);
  }
  return balances;
}

function num(value: bigint): number {
  if (value > BigInt(MAX_RIAL) || value < -BigInt(MAX_RIAL)) fail('مبلغ خارج از محدوده مجاز است.');
  return Number(value);
}

function mapAccount(row: Record<string, any>, balances: Map<number, bigint>): Account {
  return {
    id: Number(row.id),
    name: row.name,
    type: row.type,
    initial_balance: Number(row.initial_balance),
    description: row.description ?? '',
    created_at: row.created_at,
    archived: Boolean(row.archived),
    balance: num(balances.get(Number(row.id)) ?? 0n),
    ...(row.transaction_count === undefined ? {} : { transaction_count: Number(row.transaction_count) }),
    ...(row.transfer_count === undefined ? {} : { transfer_count: Number(row.transfer_count) }),
  };
}

function mapCategory(row: Record<string, any>): Category {
  const count = row.usage_count;
  return {
    id: Number(row.id),
    name: row.name,
    type: row.type,
    color: row.color,
    is_default: Boolean(row.is_default),
    ...(count === undefined ? {} : { usage_count: Number(count) }),
  };
}

function mapMonthlyBudget(row: Record<string, any>): MonthlyBudget {
  return {
    id: Number(row.id),
    category_id: Number(row.category_id),
    month: row.month,
    amount: Number(row.amount),
    created_at: row.created_at,
    updated_at: row.updated_at,
    ...(row.category_name === undefined ? {} : { category_name: row.category_name }),
    ...(row.category_color === undefined ? {} : { category_color: row.category_color }),
    ...(row.spent === undefined ? {} : { spent: Number(row.spent) }),
  };
}

function mapSavingsGoal(row: Record<string, any>): SavingsGoal {
  return {
    id: Number(row.id),
    name: row.name,
    target_amount: Number(row.target_amount),
    current_amount: Number(row.current_amount),
    ...(row.account_id === undefined ? {} : { account_id: Number(row.account_id) }),
    ...(row.target_date === undefined ? {} : { target_date: row.target_date }),
    created_at: row.created_at,
    updated_at: row.updated_at,
    archived: Boolean(row.archived),
    ...(row.account_name === undefined ? {} : { account_name: row.account_name }),
  };
}

function mapTransaction(row: Record<string, any>): Transaction {
  return {
    id: Number(row.id),
    type: row.type,
    amount: Number(row.amount),
    account_id: Number(row.account_id),
    category_id: Number(row.category_id),
    date: row.date,
    note: row.note ?? '',
    created_at: row.created_at,
    updated_at: row.updated_at,
    account_name: row.account_name,
    account_type: row.account_type,
    category_name: row.category_name,
    category_color: row.category_color,
  };
}

function mapTransfer(row: Record<string, any>): Transfer {
  return {
    id: Number(row.id),
    amount: Number(row.amount),
    from_account_id: Number(row.from_account_id),
    to_account_id: Number(row.to_account_id),
    date: row.date,
    note: row.note ?? '',
    created_at: row.created_at,
    updated_at: row.updated_at,
    from_account_name: row.from_name,
    to_account_name: row.to_name,
  };
}

const TX_SELECT = `SELECT t.*, a.name AS account_name, a.type AS account_type,
  c.name AS category_name, c.color AS category_color
  FROM transactions t
  LEFT JOIN accounts a ON a.id = t.account_id
  LEFT JOIN categories c ON c.id = t.category_id`;

const TRANSFER_SELECT = `SELECT r.*, a.name AS from_name, b.name AS to_name
  FROM transfers r
  LEFT JOIN accounts a ON a.id = r.from_account_id
  LEFT JOIN accounts b ON b.id = r.to_account_id`;

function requireAccount(id: number, allowArchived = false): Record<string, any> {
  const row = one('SELECT * FROM accounts WHERE id = ?', [id]);
  if (!row) fail('حساب یافت نشد.', 'NOT_FOUND');
  if (!allowArchived && Number(row.archived) === 1) fail('این حساب بایگانی شده است.', 'ARCHIVED');
  return row;
}

function requireCategory(id: number, type?: TxType): Record<string, any> {
  const row = one('SELECT * FROM categories WHERE id = ?', [id]);
  if (!row) fail('دسته‌بندی یافت نشد.', 'NOT_FOUND');
  if (type && row.type !== type) fail('نوع دسته‌بندی با تراکنش مطابقت ندارد.');
  return row;
}

/* ------------------------------------------------------------------ */
/* accounts                                                            */
/* ------------------------------------------------------------------ */

function listAccounts(): Account[] {
  const balances = computeBalances();
  // Counts let the UI warn about what a delete would remove before it happens.
  const sql = `SELECT a.*,
      (SELECT COUNT(*) FROM transactions t WHERE t.account_id = a.id) AS transaction_count,
      (SELECT COUNT(*) FROM transfers r WHERE r.from_account_id = a.id OR r.to_account_id = a.id) AS transfer_count
    FROM accounts a ORDER BY a.archived ASC, a.id ASC`;
  return all(sql).map((r) => mapAccount(r, balances));
}

function createAccount(p: AccountInput): Account {
  return transactional(() => {
    const name = requiredString(p.name, 'نام حساب', 80);
    const type = asAccountType(p.type);
    const initial = p.initial_balance === undefined || p.initial_balance === null ? 0 : asAmount(p.initial_balance, 'موجودی اولیه', true);
    const description = asString(p.description ?? '', 'توضیحات', 500);
    const createdAt = optionalDate(p.created_at, 'تاریخ ایجاد') ?? todayIso();
    if (one('SELECT id FROM accounts WHERE name = ? AND type = ?', [name, type])) {
      fail('حسابی با این نام و نوع وجود دارد.', 'DUPLICATE');
    }
    run('INSERT INTO accounts (name, type, initial_balance, description, created_at, archived) VALUES (?,?,?,?,?,0)',
      [name, type, initial, description, createdAt]);
    const id = Number(one('SELECT last_insert_rowid() AS id')?.id);
    return listAccounts().find((a) => a.id === id)!;
  });
}

function updateAccount(p: AccountInput): Account {
  return transactional(() => {
    const id = asId(p.id, 'حساب');
    requireAccount(id, true);
    const name = requiredString(p.name, 'نام حساب', 80);
    const type = asAccountType(p.type);
    const initial = asAmount(p.initial_balance ?? 0, 'موجودی اولیه', true);
    const description = asString(p.description ?? '', 'توضیحات', 500);
    const createdAt = optionalDate(p.created_at, 'تاریخ ایجاد') ?? todayIso();
    if (one('SELECT id FROM accounts WHERE name = ? AND type = ? AND id <> ?', [name, type, id])) {
      fail('حسابی با این نام و نوع وجود دارد.', 'DUPLICATE');
    }
    run('UPDATE accounts SET name = ?, type = ?, initial_balance = ?, description = ?, created_at = ? WHERE id = ?',
      [name, type, initial, description, createdAt, id]);
    return listAccounts().find((a) => a.id === id)!;
  });
}

function archiveAccount(idValue: unknown, archived: unknown): Account {
  return transactional(() => {
    const id = asId(idValue, 'حساب');
    requireAccount(id, true);
    // Strict boolean check: a truthy string like "false" must not archive.
    const flag = archived === true || archived === 1;
    run('UPDATE accounts SET archived = ? WHERE id = ?', [flag ? 1 : 0, id]);
    return listAccounts().find((a) => a.id === id)!;
  });
}

/**
 * Deletes an account even when it has been used. Its transactions and the
 * transfers it takes part in are removed first: the schema declares
 * ON DELETE RESTRICT and neither record can outlive its account. Everything
 * happens inside one transaction, so a failure leaves the data untouched.
 */
function deleteAccount(idValue: unknown): { id: number; transactions: number; transfers: number } {
  return transactional(() => {
    const id = asId(idValue, 'حساب');
    requireAccount(id, true);
    const transactions = Number(one('SELECT COUNT(*) AS c FROM transactions WHERE account_id = ?', [id])?.c ?? 0);
    const transfers = Number(one('SELECT COUNT(*) AS c FROM transfers WHERE from_account_id = ? OR to_account_id = ?', [id, id])?.c ?? 0);
    run('DELETE FROM transactions WHERE account_id = ?', [id]);
    run('DELETE FROM transfers WHERE from_account_id = ? OR to_account_id = ?', [id, id]);
    run('DELETE FROM accounts WHERE id = ?', [id]);
    return { id, transactions, transfers };
  });
}

/* ------------------------------------------------------------------ */
/* categories                                                          */
/* ------------------------------------------------------------------ */

function listCategories(type?: TxType): Category[] {
  let sql = `SELECT c.*, (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id) AS usage_count
             FROM categories c`;
  const params: unknown[] = [];
  if (type) { sql += ' WHERE c.type = ?'; params.push(type); }
  sql += ' ORDER BY c.type ASC, c.is_default DESC, c.id ASC';
  return all(sql, params).map(mapCategory);
}

function createCategory(p: CategoryInput): Category {
  return transactional(() => {
    const name = requiredString(p.name, 'نام دسته‌بندی', 60);
    const type = asType(p.type, 'نوع دسته‌بندی');
    const color = asColor(p.color);
    if (one('SELECT id FROM categories WHERE name = ? AND type = ?', [name, type])) {
      fail('دسته‌بندی دیگری با همین نام وجود دارد.', 'DUPLICATE');
    }
    run('INSERT INTO categories (name, type, color, is_default) VALUES (?,?,?,0)', [name, type, color]);
    const id = Number(one('SELECT last_insert_rowid() AS id')?.id);
    return mapCategory(one('SELECT * FROM categories WHERE id = ?', [id])!);
  });
}

function updateCategory(p: CategoryInput): Category {
  return transactional(() => {
    const id = asId(p.id, 'دسته‌بندی');
    requireCategory(id);
    const name = requiredString(p.name, 'نام دسته‌بندی', 60);
    const type = asType(p.type, 'نوع دسته‌بندی');
    const color = asColor(p.color);
    const used = Number(one('SELECT COUNT(*) AS c FROM transactions WHERE category_id = ?', [id])?.c ?? 0);
    if (used > 0) {
      const old = requireCategory(id);
      if (old.type !== type) fail('نوع دسته‌بندی استفاده‌شده قابل تغییر نیست. ابتدا تراکنش‌های آن را منتقل کنید.');
    }
    if (one('SELECT id FROM categories WHERE name = ? AND type = ? AND id <> ?', [name, type, id])) {
      fail('دسته‌بندی دیگری با همین نام وجود دارد.', 'DUPLICATE');
    }
    run('UPDATE categories SET name = ?, type = ?, color = ? WHERE id = ?', [name, type, color, id]);
    return mapCategory(one('SELECT * FROM categories WHERE id = ?', [id])!);
  });
}

function deleteCategory(idValue: unknown, reassignTo?: unknown): { id: number; reassigned: number } {
  return transactional(() => {
    const id = asId(idValue, 'دسته‌بندی');
    const category = requireCategory(id);
    const used = Number(one('SELECT COUNT(*) AS c FROM transactions WHERE category_id = ?', [id])?.c ?? 0);
    if (used > 0) {
      if (reassignTo === undefined || reassignTo === null || reassignTo === '') {
        fail('این دسته‌بندی در تراکنش‌ها استفاده شده است. لطفاً دسته‌بندی جایگزینی انتخاب کنید.', 'CATEGORY_IN_USE');
      }
      const target = asId(reassignTo, 'دسته‌بندی جایگزین');
      const targetRow = requireCategory(target);
      if (target === id || targetRow.type !== category.type) fail('دسته‌بندی جایگزین نامعتبر است.');
      run('UPDATE transactions SET category_id = ?, updated_at = ? WHERE category_id = ?', [target, new Date().toISOString(), id]);
      run('DELETE FROM categories WHERE id = ?', [id]);
      return { id, reassigned: used };
    }
    run('DELETE FROM categories WHERE id = ?', [id]);
    return { id, reassigned: 0 };
  });
}

/* ------------------------------------------------------------------ */
/* monthly budgets                                                     */
/* ------------------------------------------------------------------ */

function listMonthlyBudgets(month?: string): MonthlyBudget[] {
  // Compute actual spending per category per month from transactions.
  const spentByMonthCat = new Map<string, Map<number, bigint>>();
  for (const t of all('SELECT id, account_id, type, amount, date, category_id FROM transactions WHERE type = ?', ['expense'])) {
    const key = monthKey(t.date);
    if (!spentByMonthCat.has(key)) spentByMonthCat.set(key, new Map());
    const catMap = spentByMonthCat.get(key)!;
    const catId = Number(t.category_id);
    catMap.set(catId, (catMap.get(catId) ?? 0n) + BigInt(t.amount));
  }

  let sql = `SELECT b.*, c.name AS category_name, c.color AS category_color
    FROM monthly_budgets b
    JOIN categories c ON c.id = b.category_id`;
  const params: unknown[] = [];
  if (month) { sql += ' WHERE b.month = ?'; params.push(month); }
  sql += ' ORDER BY b.month DESC, b.id DESC';

  return all(sql, params).map((r) => {
    const spentMap = spentByMonthCat.get(r.month);
    const spent = spentMap?.get(Number(r.category_id));
    return {
      ...mapMonthlyBudget(r),
      spent: spent === undefined ? 0 : num(spent),
    };
  });
}

function createMonthlyBudget(p: MonthlyBudgetInput): MonthlyBudget {
  return transactional(() => {
    const categoryId = asId(p.category_id, 'دسته‌بندی');
    const month = asMonth(p.month, 'ماه');
    const amount = asAmount(p.amount, 'مبلغ');
    requireCategory(categoryId, 'expense');
    if (one('SELECT id FROM monthly_budgets WHERE category_id = ? AND month = ?', [categoryId, month])) {
      fail('برای این دسته‌بندی در این ماه قبلاً بودجه تعریف شده است.', 'DUPLICATE');
    }
    const now = new Date().toISOString();
    run(`INSERT INTO monthly_budgets (category_id, month, amount, created_at, updated_at)
         VALUES (?,?,?,?,?)`, [categoryId, month, amount, now, now]);
    const id = Number(one('SELECT last_insert_rowid() AS id')?.id);
    return listMonthlyBudgets(month).find((b) => b.id === id)!;
  });
}

function updateMonthlyBudget(p: MonthlyBudgetInput): MonthlyBudget {
  return transactional(() => {
    const id = asId(p.id, 'بودجه');
    const row = one('SELECT * FROM monthly_budgets WHERE id = ?', [id]);
    if (!row) fail('بودجه یافت نشد.', 'NOT_FOUND');
    const categoryId = asId(p.category_id, 'دسته‌بندی');
    const month = asMonth(p.month, 'ماه');
    const amount = asAmount(p.amount, 'مبلغ');
    requireCategory(categoryId, 'expense');
    if (one('SELECT id FROM monthly_budgets WHERE category_id = ? AND month = ? AND id <> ?', [categoryId, month, id])) {
      fail('برای این دسته‌بندی در این ماه قبلاً بودجه تعریف شده است.', 'DUPLICATE');
    }
    const now = new Date().toISOString();
    run(`UPDATE monthly_budgets SET category_id = ?, month = ?, amount = ?, updated_at = ? WHERE id = ?`,
      [categoryId, month, amount, now, id]);
    return listMonthlyBudgets(month).find((b) => b.id === id)!;
  });
}

function deleteMonthlyBudget(idValue: unknown): { id: number } {
  return transactional(() => {
    const id = asId(idValue, 'بودجه');
    if (!one('SELECT id FROM monthly_budgets WHERE id = ?', [id])) fail('بودجه یافت نشد.', 'NOT_FOUND');
    run('DELETE FROM monthly_budgets WHERE id = ?', [id]);
    return { id };
  });
}

/* ------------------------------------------------------------------ */
/* savings goals                                                       */
/* ------------------------------------------------------------------ */

function listSavingsGoals(includeArchived = false): SavingsGoal[] {
  let sql = `SELECT g.*, a.name AS account_name
    FROM savings_goals g
    LEFT JOIN accounts a ON a.id = g.account_id`;
  const params: unknown[] = [];
  if (!includeArchived) { sql += ' WHERE g.archived = 0'; }
  sql += ' ORDER BY g.archived ASC, g.id DESC';
  return all(sql, params).map(mapSavingsGoal);
}

function createSavingsGoal(p: SavingsGoalInput): SavingsGoal {
  return transactional(() => {
    const name = requiredString(p.name, 'نام هدف پس‌انداز', 100);
    const target = asAmount(p.target_amount, 'مبلغ هدف');
    const current = p.current_amount === undefined || p.current_amount === null ? 0 : asAmount(p.current_amount, 'مبلغ فعلی', true);
    if (current > target) fail('مبلغ فعلی نمی‌تواند بیش از هدف باشد.');
    const accountId = p.account_id === undefined || p.account_id === null ? undefined : asId(p.account_id, 'حساب');
    if (accountId !== undefined) requireAccount(accountId, true);
    const targetDate = optionalDate(p.target_date, 'تاریخ هدف');
    const now = new Date().toISOString();
    run(`INSERT INTO savings_goals (name, target_amount, current_amount, account_id, target_date, created_at, updated_at, archived)
         VALUES (?,?,?,?,?,?,?,0)`, [name, target, current, accountId ?? null, targetDate ?? null, now, now]);
    const id = Number(one('SELECT last_insert_rowid() AS id')?.id);
    return listSavingsGoals(true).find((g) => g.id === id)!;
  });
}

function updateSavingsGoal(p: SavingsGoalInput): SavingsGoal {
  return transactional(() => {
    const id = asId(p.id, 'هدف');
    const row = one('SELECT * FROM savings_goals WHERE id = ?', [id]);
    if (!row) fail('هدف یافت نشد.', 'NOT_FOUND');
    const name = requiredString(p.name, 'نام هدف پس‌انداز', 100);
    const target = asAmount(p.target_amount, 'مبلغ هدف');
    const current = p.current_amount === undefined || p.current_amount === null ? Number(row.current_amount) : asAmount(p.current_amount, 'مبلغ فعلی', true);
    if (current > target) fail('مبلغ فعلی نمی‌تواند بیش از هدف باشد.');
    const accountId = p.account_id === undefined || p.account_id === null ? undefined : asId(p.account_id, 'حساب');
    if (accountId !== undefined) requireAccount(accountId, true);
    const targetDate = optionalDate(p.target_date, 'تاریخ هدف');
    const now = new Date().toISOString();
    run(`UPDATE savings_goals SET name = ?, target_amount = ?, current_amount = ?, account_id = ?, target_date = ?, updated_at = ? WHERE id = ?`,
      [name, target, current, accountId ?? null, targetDate ?? null, now, id]);
    return listSavingsGoals(true).find((g) => g.id === id)!;
  });
}

function deleteSavingsGoal(idValue: unknown): { id: number } {
  return transactional(() => {
    const id = asId(idValue, 'هدف');
    if (!one('SELECT id FROM savings_goals WHERE id = ?', [id])) fail('هدف یافت نشد.', 'NOT_FOUND');
    run('DELETE FROM savings_goals WHERE id = ?', [id]);
    return { id };
  });
}

/* ------------------------------------------------------------------ */
/* transactions                                                        */
/* ------------------------------------------------------------------ */

function listTransactions(p: ListTransactionsPayload = {}): { rows: Transaction[]; total: number } {
  const where: string[] = [];
  const params: unknown[] = [];
  const range = asRange(p);
  if (range.from) { where.push('t.date >= ?'); params.push(range.from); }
  if (range.to) { where.push('t.date <= ?'); params.push(range.to); }
  if (p.type && p.type !== 'all') { where.push('t.type = ?'); params.push(asType(p.type, 'نوع تراکنش')); }
  if (p.account_id !== undefined && p.account_id !== 'all') {
    where.push('t.account_id = ?'); params.push(asId(p.account_id, 'حساب'));
  }
  if (p.category_id !== undefined && p.category_id !== 'all') {
    where.push('t.category_id = ?'); params.push(asId(p.category_id, 'دسته‌بندی'));
  }
  if (p.search && String(p.search).trim()) {
    const q = `%${String(p.search).trim()}%`;
    where.push('(t.note LIKE ? OR a.name LIKE ? OR c.name LIKE ? OR CAST(t.amount AS TEXT) LIKE ?)');
    params.push(q, q, q, q);
  }
  const clause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const total = Number(one(`SELECT COUNT(*) AS c FROM transactions t
    LEFT JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id${clause}`, params)?.c ?? 0);

  const sortMap: Record<string, string> = {
    date_desc: 't.date DESC, t.id DESC',
    date_asc: 't.date ASC, t.id ASC',
    amount_desc: 't.amount DESC, t.id DESC',
    amount_asc: 't.amount ASC, t.id ASC',
  };
  const sort = sortMap[p.sort ?? 'date_desc'] ?? sortMap.date_desc;
  const limit = p.limit === undefined ? 1000 : Math.min(Math.max(Math.trunc(Number(p.limit)) || 0, 1), 5000);
  const offset = Math.max(Math.trunc(Number(p.offset)) || 0, 0);
  const rows = all(`${TX_SELECT}${clause} ORDER BY ${sort} LIMIT ? OFFSET ?`, [...params, limit, offset]);
  return { rows: rows.map(mapTransaction), total };
}

function getTransaction(idValue: unknown): Transaction | null {
  const id = asId(idValue, 'تراکنش');
  const row = one(`${TX_SELECT} WHERE t.id = ?`, [id]);
  return row ? mapTransaction(row) : null;
}

function createTransaction(p: TransactionInput): Transaction {
  return transactional(() => {
    const type = asType(p.type, 'نوع تراکنش');
    const amount = asAmount(p.amount, 'مبلغ');
    const accountId = asId(p.account_id, 'حساب');
    const categoryId = asId(p.category_id, 'دسته‌بندی');
    const date = asDate(p.date);
    const note = asString(p.note ?? '', 'توضیحات', 500);
    requireAccount(accountId);
    requireCategory(categoryId, type);
    if (type === 'expense') {
      const available = computeBalances().get(accountId) ?? 0n;
      if (available - BigInt(amount) < 0n) fail('موجودی حساب کافی نیست.', 'INSUFFICIENT_FUNDS');
    }
    const now = new Date().toISOString();
    run(`INSERT INTO transactions (type, amount, account_id, category_id, date, note, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?)`, [type, amount, accountId, categoryId, date, note, now, now]);
    const id = Number(one('SELECT last_insert_rowid() AS id')?.id);
    return getTransaction(id)!;
  });
}

function updateTransaction(p: TransactionInput): Transaction {
  return transactional(() => {
    const id = asId(p.id, 'تراکنش');
    if (!getTransaction(id)) fail('تراکنش یافت نشد.', 'NOT_FOUND');
    const type = asType(p.type, 'نوع تراکنش');
    const amount = asAmount(p.amount, 'مبلغ');
    const accountId = asId(p.account_id, 'حساب');
    const categoryId = asId(p.category_id, 'دسته‌بندی');
    const date = asDate(p.date);
    const note = asString(p.note ?? '', 'توضیحات', 500);
    requireAccount(accountId, true);
    requireCategory(categoryId, type);
    if (type === 'expense') {
      const available = computeBalances(undefined, undefined).get(accountId) ?? 0n;
      const current = one('SELECT type, amount, account_id FROM transactions WHERE id = ?', [id]);
      let adjusted = available;
      if (current && Number(current.account_id) === accountId) {
        adjusted = current.type === 'income' ? available - BigInt(current.amount) : available + BigInt(current.amount);
      }
      if (adjusted - BigInt(amount) < 0n) fail('موجودی حساب کافی نیست.', 'INSUFFICIENT_FUNDS');
    }
    run(`UPDATE transactions SET type = ?, amount = ?, account_id = ?, category_id = ?, date = ?, note = ?, updated_at = ? WHERE id = ?`,
      [type, amount, accountId, categoryId, date, note, new Date().toISOString(), id]);
    return getTransaction(id)!;
  });
}

function deleteTransaction(idValue: unknown): { id: number } {
  return transactional(() => {
    const id = asId(idValue, 'تراکنش');
    if (!getTransaction(id)) fail('تراکنش یافت نشد.', 'NOT_FOUND');
    run('DELETE FROM transactions WHERE id = ?', [id]);
    return { id };
  });
}

/* ------------------------------------------------------------------ */
/* transfers                                                           */
/* ------------------------------------------------------------------ */

function listTransfers(p: DateRange & { limit?: number; offset?: number } = {}): { rows: Transfer[]; total: number } {
  const range = asRange(p);
  const where: string[] = [];
  const params: unknown[] = [];
  if (range.from) { where.push('r.date >= ?'); params.push(range.from); }
  if (range.to) { where.push('r.date <= ?'); params.push(range.to); }
  const clause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const total = Number(one(`SELECT COUNT(*) AS c FROM transfers r${clause}`, params)?.c ?? 0);
  const limit = p.limit === undefined ? 1000 : Math.min(Math.max(Math.trunc(Number(p.limit)) || 0, 1), 5000);
  const offset = Math.max(Math.trunc(Number(p.offset)) || 0, 0);
  const rows = all(`${TRANSFER_SELECT}${clause} ORDER BY r.date DESC, r.id DESC LIMIT ? OFFSET ?`, [...params, limit, offset]);
  return { rows: rows.map(mapTransfer), total };
}

function getTransfer(idValue: unknown): Transfer | null {
  const id = asId(idValue, 'انتقال');
  const row = one(`${TRANSFER_SELECT} WHERE r.id = ?`, [id]);
  return row ? mapTransfer(row) : null;
}

function validateTransfer(p: TransferInput, excludeId?: number) {
  const amount = asAmount(p.amount, 'مبلغ');
  const from = asId(p.from_account_id, 'حساب مبدأ');
  const to = asId(p.to_account_id, 'حساب مقصد');
  const date = asDate(p.date);
  const note = asString(p.note ?? '', 'توضیحات', 500);
  if (from === to) fail('حساب مبدأ و مقصد باید متفاوت باشند.');
  requireAccount(from, Boolean(excludeId));
  requireAccount(to, Boolean(excludeId));
  // `computeBalances(undefined, excludeId)` already omits the transfer being
  // edited, so its result IS the balance the account will have once this
  // transfer is applied. Adding the old amount back here would let an update
  // overdraw the source account by exactly the previous amount.
  const balances = computeBalances(undefined, excludeId);
  const available = balances.get(from) ?? 0n;
  if (available - BigInt(amount) < 0n) fail('موجودی حساب مبدأ کافی نیست.', 'INSUFFICIENT_FUNDS');
  return { amount, from, to, date, note };
}

function createTransfer(p: TransferInput): Transfer {
  return transactional(() => {
    const v = validateTransfer(p);
    const now = new Date().toISOString();
    run(`INSERT INTO transfers (amount, from_account_id, to_account_id, date, note, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?)`, [v.amount, v.from, v.to, v.date, v.note, now, now]);
    const id = Number(one('SELECT last_insert_rowid() AS id')?.id);
    return getTransfer(id)!;
  });
}

function updateTransfer(p: TransferInput): Transfer {
  return transactional(() => {
    const id = asId(p.id, 'انتقال');
    if (!getTransfer(id)) fail('انتقال یافت نشد.', 'NOT_FOUND');
    const v = validateTransfer(p, id);
    run(`UPDATE transfers SET amount = ?, from_account_id = ?, to_account_id = ?, date = ?, note = ?, updated_at = ? WHERE id = ?`,
      [v.amount, v.from, v.to, v.date, v.note, new Date().toISOString(), id]);
    return getTransfer(id)!;
  });
}

function deleteTransfer(idValue: unknown): { id: number } {
  return transactional(() => {
    const id = asId(idValue, 'انتقال');
    if (!getTransfer(id)) fail('انتقال یافت نشد.', 'NOT_FOUND');
    run('DELETE FROM transfers WHERE id = ?', [id]);
    return { id };
  });
}

/* ------------------------------------------------------------------ */
/* dashboard & reports                                                 */
/* ------------------------------------------------------------------ */

/** Buckets a date by its Jalali (Shamsi) month.
 *  A Gregorian month straddles two Persian months, so bucketing by
 *  `date.slice(0, 7)` mixed and mislabelled the data in every monthly chart. */
function monthKey(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const j = toJalaali(y, m, d);
  return `${j.jy}-${String(j.jm).padStart(2, '0')}`;
}

function buildMonthly(rows: Record<string, any>[]): MonthPoint[] {
  const map = new Map<string, MonthPoint>();
  for (const r of rows) {
    const key = monthKey(r.date);
    if (!map.has(key)) map.set(key, { month: key, income: 0, expense: 0, net: 0 });
    const point = map.get(key)!;
    const amount = Number(r.amount);
    if (r.type === 'income') point.income += amount; else point.expense += amount;
  }
  for (const point of map.values()) point.net = point.income - point.expense;
  return [...map.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-12);
}

function categorySlices(rows: Record<string, any>[], total: number): Array<{ id: number; name: string; color: string; amount: number; percent: number }> {
  const map = new Map<number, { id: number; name: string; color: string; amount: number }>();
  for (const r of rows) {
    const id = Number(r.category_id);
    if (!map.has(id)) map.set(id, { id, name: r.category_name || 'دسته‌بندی حذف‌شده', color: r.category_color || '#8d99ae', amount: 0 });
    map.get(id)!.amount += Number(r.amount);
  }
  return [...map.values()]
    .sort((a, b) => b.amount - a.amount)
    .map((s) => ({ ...s, percent: total > 0 ? Math.round((s.amount / total) * 1000) / 10 : 0 }));
}

function summary(rangeInput: DateRange): DashboardData {
  const range = asRange(rangeInput);
  const where: string[] = [];
  const params: unknown[] = [];
  if (range.from) { where.push('date >= ?'); params.push(range.from); }
  if (range.to) { where.push('date <= ?'); params.push(range.to); }
  const clause = where.length ? ` WHERE ${where.join(' AND ')}` : '';

  const accounts = listAccounts();
  const totalBalance = accounts.reduce((sum, a) => sum + BigInt(a.balance ?? 0), 0n);
  const rows = all(`SELECT type, amount, date, category_id FROM transactions${clause}`, params);
  let income = 0n;
  let expense = 0n;
  for (const r of rows) {
    if (r.type === 'income') income += BigInt(r.amount); else expense += BigInt(r.amount);
  }
  const expenseClause = where.length ? `WHERE ${where.map((w) => `t.${w}`).join(' AND ')} AND` : 'WHERE';
  const expenseRows = all(`SELECT t.category_id, t.amount, c.name AS category_name, c.color AS category_color
    FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
    ${expenseClause} t.type = 'expense'`, params);

  const recent = listTransactions({ limit: 6, from: range.from, to: range.to }).rows;
  const monthly = buildMonthly(rows);
  const last = monthly[monthly.length - 1] ?? null;
  return {
    totalBalance: num(totalBalance),
    totalIncome: num(income),
    totalExpense: num(expense),
    netFlow: num(income - expense),
    accountCount: accounts.length,
    transactionCount: Number(one('SELECT COUNT(*) AS c FROM transactions')?.c ?? 0),
    recent,
    monthly,
    expenseByCategory: categorySlices(expenseRows, Number(expense)),
    latestMonth: last ? { income: last.income, expense: last.expense, net: last.net, label: last.month } : null,
  };
}

function reports(rangeInput: DateRange): ReportData {
  const range = asRange(rangeInput);
  const where: string[] = [];
  const params: unknown[] = [];
  if (range.from) { where.push('t.date >= ?'); params.push(range.from); }
  if (range.to) { where.push('t.date <= ?'); params.push(range.to); }
  const clause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = all(`SELECT t.type, t.amount, t.date, t.category_id, c.name AS category_name, c.color AS category_color
    FROM transactions t LEFT JOIN categories c ON c.id = t.category_id${clause}`, params);
  let income = 0n;
  let expense = 0n;
  for (const r of rows) {
    if (r.type === 'income') income += BigInt(r.amount); else expense += BigInt(r.amount);
  }
  const accounts = listAccounts();
  return {
    monthly: buildMonthly(rows),
    expenseByCategory: categorySlices(rows.filter((r) => r.type === 'expense'), Number(expense)),
    incomeByCategory: categorySlices(rows.filter((r) => r.type === 'income'), Number(income)),
    accountBalances: accounts.map((a) => ({ id: a.id, name: a.name, type: a.type, balance: a.balance ?? 0 })),
    totals: {
      income: num(income),
      expense: num(expense),
      savings: num(income - expense),
      net: num(income - expense),
    },
  };
}

/* ------------------------------------------------------------------ */
/* net worth trend                                                     */
/* ------------------------------------------------------------------ */

function networthTrend(rangeInput: DateRange): NetWorthPoint[] {
  const range = asRange(rangeInput);
  const where: string[] = [];
  const params: unknown[] = [];
  if (range.from) { where.push('date >= ?'); params.push(range.from); }
  if (range.to) { where.push('date <= ?'); params.push(range.to); }
  const clause = where.length ? ` WHERE ${where.join(' AND ')}` : '';

  // Start from each account's initial balance on its creation date.
  const events: Array<{ date: string; delta: bigint }> = [];
  for (const a of all('SELECT id, initial_balance, created_at FROM accounts')) {
    events.push({ date: a.created_at, delta: BigInt(a.initial_balance) });
  }
  for (const t of all(`SELECT date, amount, type FROM transactions${clause}`, params)) {
    const delta = t.type === 'income' ? BigInt(t.amount) : -BigInt(t.amount);
    events.push({ date: t.date, delta });
  }
  // Transfers net to zero across all accounts, so they don't change total net worth.

  // Aggregate by date.
  const byDate = new Map<string, bigint>();
  for (const e of events) {
    byDate.set(e.date, (byDate.get(e.date) ?? 0n) + e.delta);
  }

  // Build running balance day by day across the full range.
  const points: NetWorthPoint[] = [];
  let running = 0n;
  // Initialize running from all events before range.from.
  if (range.from) {
    for (const [d, delta] of byDate) {
      if (d < range.from) running += delta;
    }
  } else {
    // No range: start from zero, apply all events in order.
    running = 0n;
  }

  const sortedDates = [...byDate.keys()].sort();
  const dateSet = new Set(sortedDates);
  // If no range, walk all event dates. If range, walk every calendar day in range.
  const walkDates: string[] = [];
  if (range.from && range.to) {
    let d = new Date(range.from);
    const end = new Date(range.to);
    while (d <= end) {
      walkDates.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
      d = new Date(d.getTime() + 86400000);
    }
  } else {
    walkDates.push(...sortedDates);
  }

  for (const d of walkDates) {
    if (dateSet.has(d)) running += byDate.get(d)!;
    points.push({ date: d, balance: num(running) });
  }

  return points;
}

/* ------------------------------------------------------------------ */
/* daily spending                                                       */
/* ------------------------------------------------------------------ */

function spendingDaily(rangeInput: DateRange): DailySpending[] {
  const range = asRange(rangeInput);
  const whereParts: string[] = ["type = 'expense'"];
  const params: unknown[] = [];
  if (range.from) { whereParts.push('date >= ?'); params.push(range.from); }
  if (range.to) { whereParts.push('date <= ?'); params.push(range.to); }
  const clause = ` WHERE ${whereParts.join(' AND ')}`;
  const rows = all(`SELECT date, SUM(amount) AS amount FROM transactions${clause} GROUP BY date ORDER BY date`, params);
  return rows.map((r) => ({ date: r.date, amount: Number(r.amount) }));
}

/* ------------------------------------------------------------------ */
/* backup / restore / csv                                              */
/* ------------------------------------------------------------------ */

/** Local timestamp for generated file names. UTC would be a day behind, and a
 *  date-only name silently overwrites a second backup taken the same day. */
function fileStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function backup(targetPath?: string): string {
  ensureDb();
  const target = targetPath || path.join(path.dirname(dbFilePath), 'backups', `ledger-backup-${fileStamp()}.sqlite`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  persist();
  fs.copyFileSync(dbFilePath, target);
  return target;
}

/** Tables and columns a valid Ledger backup must contain. Checking only that
 *  tables with the right *names* exist would accept any SQLite file and then
 *  break every write (e.g. a backup missing the `note` column). */
const REQUIRED_COLUMNS: Record<string, string[]> = {
  accounts: ['id', 'name', 'type', 'initial_balance', 'description', 'created_at', 'archived'],
  categories: ['id', 'name', 'type', 'color', 'is_default'],
  transactions: ['id', 'type', 'amount', 'account_id', 'category_id', 'date', 'note', 'created_at', 'updated_at'],
  transfers: ['id', 'amount', 'from_account_id', 'to_account_id', 'date', 'note', 'created_at', 'updated_at'],
  settings: ['key', 'value'],
};

function validateBackup(candidate: Database): void {
  const integrity = candidate.exec('PRAGMA integrity_check');
  if (!integrity.length || integrity[0].values[0]?.[0] !== 'ok') fail('فایل پشتیبان آسیب دیده است.', 'CORRUPT_DB');
  const version = Number(candidate.exec('PRAGMA user_version')[0]?.values[0]?.[0] ?? 0);
  if (version < 1) fail('ساختار فایل پشتیبان نامعتبر است.', 'CORRUPT_DB');
  for (const [table, required] of Object.entries(REQUIRED_COLUMNS)) {
    const found = candidate.exec(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${table}'`);
    if (!found.length) fail('ساختار فایل پشتیبان نامعتبر است.', 'CORRUPT_DB');
    const info = candidate.exec(`PRAGMA table_info(${table})`);
    const columns = new Set((info[0]?.values ?? []).map((row) => String(row[1])));
    for (const column of required) {
      if (!columns.has(column)) fail('ساختار فایل پشتیبان نامعتبر است.', 'CORRUPT_DB');
    }
  }
  const violations = candidate.exec('PRAGMA foreign_key_check');
  if (violations.some((r) => r.values.length > 0)) fail('فایل پشتیبان دارای رکوردهای نامعتبر است.', 'CORRUPT_DB');
}

function restore(sourcePath: string): { ok: true } {
  const source = requiredString(sourcePath, 'مسیر فایل پشتیبان', 1000);
  if (!fs.existsSync(source)) fail('فایل پشتیبان یافت نشد.', 'NOT_FOUND');
  const bytes = fs.readFileSync(source);
  if (bytes.subarray(0, 16).toString() !== DB_HEADER) fail('فایل پشتیبان معتبر نیست.', 'CORRUPT_DB');
  if (!SQL) fail('پایگاه داده آماده نیست.', 'NOT_READY');
  const candidate = new SQL.Database(bytes);
  try {
    validateBackup(candidate);
    candidate.exec('PRAGMA foreign_keys = ON');
    // Safety copy of the database we are about to replace.
    backup(path.join(path.dirname(dbFilePath), 'backups', `ledger-before-restore-${Date.now()}.sqlite`));
    // Commit the new database to disk BEFORE swapping it in: if anything below
    // throws, the currently open database stays open and fully usable.
    writeDatabaseFile(dbFilePath, candidate.export());
    db!.close();
    db = candidate;
    return { ok: true };
  } catch (error) {
    // Never leave the module pointing at a closed or half-installed database.
    if (db === candidate) db = null;
    try { candidate.close(); } catch { /* ignore */ }
    throw error;
  }
}

/** Every transaction/transfer, paged — a single `LIMIT` would silently truncate
 *  what the UI presents as a complete export. */
function collectTransactions(): Transaction[] {
  const pageSize = 5000;
  const rows: Transaction[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = listTransactions({ limit: pageSize, offset }).rows;
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

function collectTransfers(): Transfer[] {
  const pageSize = 5000;
  const rows: Transfer[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = listTransfers({ limit: pageSize, offset }).rows;
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

function exportCsv(kind: 'transactions' | 'transfers' | 'accounts', targetPath?: string): string {
  const target = targetPath || path.join(path.dirname(dbFilePath), 'exports', `ledger-${kind}-${fileStamp()}.csv`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  let content = '\uFEFF';
  if (kind === 'transactions') {
    content += ['تاریخ (شمسی)', 'نوع', 'مبلغ (تومان)', 'حساب', 'دسته‌بندی', 'توضیحات'].map(esc).join(',') + '\n';
    for (const t of collectTransactions()) {
      content += [toJalaaliString(t.date), t.type === 'income' ? 'درآمد' : 'هزینه', toTomanText(t.amount),
        t.account_name ?? '', t.category_name ?? '', t.note].map(esc).join(',') + '\n';
    }
  } else if (kind === 'transfers') {
    content += ['تاریخ (شمسی)', 'مبلغ (تومان)', 'از حساب', 'به حساب', 'توضیحات'].map(esc).join(',') + '\n';
    for (const t of collectTransfers()) {
      content += [toJalaaliString(t.date), toTomanText(t.amount), t.from_account_name ?? '', t.to_account_name ?? '', t.note].map(esc).join(',') + '\n';
    }
  } else {
    content += ['نام حساب', 'نوع', 'موجودی اولیه (تومان)', 'موجودی فعلی (تومان)', 'تاریخ ایجاد', 'وضعیت', 'توضیحات'].map(esc).join(',') + '\n';
    const typeLabel: Record<AccountType, string> = { bank: 'بانکی', cash: 'نقدی', savings: 'پس‌انداز' };
    for (const a of listAccounts()) {
      content += [a.name, typeLabel[a.type], toTomanText(a.initial_balance), toTomanText(a.balance ?? 0),
        toJalaaliString(a.created_at), a.archived ? 'بایگانی' : 'فعال', a.description].map(esc).join(',') + '\n';
    }
  }
  fs.writeFileSync(target, content, 'utf8');
  return target;
}

/** Exact Rial -> Toman text. Works on the absolute value because BigInt `/` and
 *  `%` truncate toward zero, which would otherwise yield `-9999.-5`. */
function toTomanText(rial: number): string {
  const value = BigInt(rial);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / 10n;
  const remainder = abs % 10n;
  const text = remainder === 0n ? whole.toString() : `${whole}.${remainder}`;
  return negative ? `-${text}` : text;
}

function toJalaaliString(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const j = toJalaali(y, m, d);
  const text = `${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}`;
  return text.replace(/[0-9]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
}

/* ------------------------------------------------------------------ */
/* operation dispatcher                                                */
/* ------------------------------------------------------------------ */

const ALLOWED: Set<string> = new Set<OperationName>([
  'health', 'settings.get', 'settings.update',
  'accounts.list', 'accounts.create', 'accounts.update', 'accounts.archive', 'accounts.delete',
  'categories.list', 'categories.create', 'categories.update', 'categories.delete',
  'transactions.list', 'transactions.get', 'transactions.create', 'transactions.update', 'transactions.delete',
  'transfers.list', 'transfers.get', 'transfers.create', 'transfers.update', 'transfers.delete',
  'dashboard.summary', 'reports.summary',
  'networth.trend', 'spending.daily',
  'budgets.list', 'budgets.create', 'budgets.update', 'budgets.delete',
  'goals.list', 'goals.create', 'goals.update', 'goals.delete',
  'data.backup', 'data.selectBackup', 'data.restore', 'data.exportCsv',
]);

type SettingsUpdate = Partial<Pick<AppSettings, 'display_unit' | 'theme' | 'show_separators' | 'first_run_complete'>>;

export function executeOperation(name: string, payload: any = {}): Promise<any> {
  if (!ALLOWED.has(name)) return Promise.reject(new DbError('عملیات نامعتبر است.', 'BAD_OPERATION'));
  try {
    let result: any;
    switch (name) {
      case 'health':
        result = { ok: true, version: APP_VERSION, dbPath: dbFilePath };
        break;
      case 'settings.get':
        result = getSettings();
        break;
      case 'settings.update': {
        const p = (payload ?? {}) as SettingsUpdate;
        let changed = false;
        transactional(() => {
          if (p.display_unit !== undefined) {
            if (p.display_unit !== 'toman' && p.display_unit !== 'rial') fail('واحد پول نامعتبر است.');
            setSetting('display_unit', p.display_unit); changed = true;
          }
          if (p.theme !== undefined) {
            if (p.theme !== 'light' && p.theme !== 'dark') fail('پوسته نامعتبر است.');
            setSetting('theme', p.theme); changed = true;
          }
          if (p.show_separators !== undefined) {
            if (typeof p.show_separators !== 'boolean') fail('تنظیم jداکننده نامعتبر است.');
            setSetting('show_separators', p.show_separators); changed = true;
          }
          if (p.first_run_complete !== undefined) {
            setSetting('first_run_complete', Boolean(p.first_run_complete)); changed = true;
          }
        });
        result = { ok: true, changed };
        break;
      }
      case 'accounts.list': result = listAccounts(); break;
      case 'accounts.create': result = createAccount(payload); break;
      case 'accounts.update': result = updateAccount(payload); break;
      case 'accounts.archive': result = archiveAccount(payload.id, payload.archived); break;
      case 'accounts.delete': result = deleteAccount(payload.id); break;
      case 'categories.list': result = listCategories(payload.type); break;
      case 'categories.create': result = createCategory(payload); break;
      case 'categories.update': result = updateCategory(payload); break;
      case 'categories.delete': result = deleteCategory(payload.id, payload.reassign_to); break;
      case 'transactions.list': result = listTransactions(payload ?? {}); break;
      case 'transactions.get': result = getTransaction(payload.id); break;
      case 'transactions.create': result = createTransaction(payload); break;
      case 'transactions.update': result = updateTransaction(payload); break;
      case 'transactions.delete': result = deleteTransaction(payload.id); break;
      case 'transfers.list': result = listTransfers(payload ?? {}); break;
      case 'transfers.get': result = getTransfer(payload.id); break;
      case 'transfers.create': result = createTransfer(payload); break;
      case 'transfers.update': result = updateTransfer(payload); break;
      case 'transfers.delete': result = deleteTransfer(payload.id); break;
      case 'dashboard.summary': result = summary(payload ?? {}); break;
      case 'reports.summary': result = reports(payload ?? {}); break;
      case 'networth.trend': result = networthTrend(payload ?? {}); break;
      case 'spending.daily': result = spendingDaily(payload ?? {}); break;
      case 'budgets.list': result = listMonthlyBudgets(payload?.month); break;
      case 'budgets.create': result = createMonthlyBudget(payload); break;
      case 'budgets.update': result = updateMonthlyBudget(payload); break;
      case 'budgets.delete': result = deleteMonthlyBudget(payload.id); break;
      case 'goals.list': result = listSavingsGoals(payload?.include_archived); break;
      case 'goals.create': result = createSavingsGoal(payload); break;
      case 'goals.update': result = updateSavingsGoal(payload); break;
      case 'goals.delete': result = deleteSavingsGoal(payload.id); break;
      case 'data.backup': result = { path: backup(payload?.path) }; break;
      case 'data.selectBackup': {
        const selected = requiredString(payload?.path, 'مسیر فایل پشتیبان', 1000);
        if (!fs.existsSync(selected)) fail('فایل پشتیبان یافت نشد.', 'NOT_FOUND');
        result = { path: selected };
        break;
      }
      case 'data.restore': result = restore(payload.path); break;
      case 'data.exportCsv': {
        const kind = payload?.kind;
        if (kind !== 'transactions' && kind !== 'transfers' && kind !== 'accounts') fail('نوع خروجی نامعتبر است.');
        result = { path: exportCsv(kind, payload?.path) };
        break;
      }
      default:
        fail('عملیات نامعتبر است.', 'BAD_OPERATION');
    }
    return Promise.resolve(result);
  } catch (error) {
    return Promise.reject(error);
  }
}

export function getDbFilePath(): string {
  return dbFilePath;
}
