// Shared types used by the renderer, the Electron main process and the dev API bridge.

export type AccountType = 'bank' | 'cash' | 'savings';
export type TxType = 'income' | 'expense';
export type DisplayUnit = 'toman' | 'rial';
export type ThemeName = 'light' | 'dark';

export interface Account {
  id: number;
  name: string;
  type: AccountType;
  initial_balance: number; // integer Rial
  description: string;
  created_at: string; // YYYY-MM-DD
  archived: boolean;
  balance?: number; // integer Rial, calculated
  transaction_count?: number; // records that would be removed by a delete
  transfer_count?: number; // transfers that would be removed by a delete
}

export interface Category {
  id: number;
  name: string;
  type: TxType;
  color: string;
  is_default: boolean;
  usage_count?: number;
}

export interface Transaction {
  id: number;
  type: TxType;
  amount: number; // integer Rial
  account_id: number;
  category_id: number;
  date: string; // YYYY-MM-DD (Gregorian, unambiguous storage format)
  note: string;
  created_at: string;
  updated_at: string;
  account_name?: string;
  account_type?: AccountType;
  category_name?: string;
  category_color?: string;
}

export interface Transfer {
  id: number;
  amount: number; // integer Rial
  from_account_id: number;
  to_account_id: number;
  date: string;
  note: string;
  created_at: string;
  updated_at: string;
  from_account_name?: string;
  to_account_name?: string;
}

export interface AppSettings {
  display_unit: DisplayUnit;
  theme: ThemeName;
  show_separators: boolean;
  first_run_complete: boolean;
  app_version: string;
}

export interface DateRange {
  from?: string;
  to?: string;
}

export interface MonthPoint {
  month: string; // YYYY-MM
  income: number;
  expense: number;
  net: number;
}

export interface CategorySlice {
  id: number;
  name: string;
  color: string;
  amount: number;
  percent: number;
}

/* ------------------------------------------------------------------ */
/* net worth trend                                                     */
/* ------------------------------------------------------------------ */

export interface NetWorthPoint {
  date: string; // YYYY-MM-DD
  balance: number; // integer Rial, total across all accounts
}

/* ------------------------------------------------------------------ */
/* daily spending                                                       */
/* ------------------------------------------------------------------ */

export interface DailySpending {
  date: string; // YYYY-MM-DD
  amount: number; // integer Rial, expenses only
}

export interface DashboardData {
  totalBalance: number;
  totalIncome: number;
  totalExpense: number;
  netFlow: number;
  accountCount: number;
  transactionCount: number;
  recent: Transaction[];
  monthly: MonthPoint[];
  expenseByCategory: CategorySlice[];
  latestMonth: { income: number; expense: number; net: number; label: string } | null;
}

export interface ReportData {
  monthly: MonthPoint[];
  expenseByCategory: CategorySlice[];
  incomeByCategory: CategorySlice[];
  accountBalances: Array<{ id: number; name: string; type: AccountType; balance: number }>;
  totals: { income: number; expense: number; savings: number; net: number };
}

export interface AccountInput {
  id?: number;
  name: string;
  type: AccountType;
  initial_balance: number; // Rial
  description?: string;
  created_at?: string;
  archived?: boolean;
}

export interface CategoryInput {
  id?: number;
  name: string;
  type: TxType;
  color?: string;
}

export interface TransactionInput {
  id?: number;
  type: TxType;
  amount: number; // Rial, positive
  account_id: number;
  category_id: number;
  date: string;
  note?: string;
}

export interface TransferInput {
  id?: number;
  amount: number; // Rial, positive
  from_account_id: number;
  to_account_id: number;
  date: string;
  note?: string;
}

export interface ListTransactionsPayload extends DateRange {
  type?: TxType | 'all';
  account_id?: number | 'all';
  category_id?: number | 'all';
  search?: string;
  sort?: 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';
  limit?: number;
  offset?: number;
}

/* ------------------------------------------------------------------ */
/* monthly budgets                                                     */
/* ------------------------------------------------------------------ */

export interface MonthlyBudget {
  id: number;
  category_id: number;
  month: string; // YYYY-MM (Jalali)
  amount: number; // integer Rial, the planned spending limit
  created_at: string;
  updated_at: string;
  category_name?: string;
  category_color?: string;
  spent?: number; // integer Rial, actual spending in that month (computed)
}

export interface MonthlyBudgetInput {
  id?: number;
  category_id: number;
  month: string; // YYYY-MM (Jalali)
  amount: number; // Rial, positive
}

/* ------------------------------------------------------------------ */
/* savings goals                                                       */
/* ------------------------------------------------------------------ */

export interface SavingsGoal {
  id: number;
  name: string;
  target_amount: number; // integer Rial
  current_amount: number; // integer Rial
  account_id?: number;
  target_date?: string; // YYYY-MM-DD
  created_at: string;
  updated_at: string;
  archived: boolean;
  account_name?: string;
}

export interface SavingsGoalInput {
  id?: number;
  name: string;
  target_amount: number; // Rial, positive
  current_amount?: number; // Rial, default 0
  account_id?: number;
  target_date?: string;
  archived?: boolean;
}

export interface ListResult<T> {
  rows: T[];
  total: number;
}

export type OperationName =
  | 'health'
  | 'settings.get'
  | 'settings.update'
  | 'accounts.list'
  | 'accounts.create'
  | 'accounts.update'
  | 'accounts.archive'
  | 'accounts.delete'
  | 'categories.list'
  | 'categories.create'
  | 'categories.update'
  | 'categories.delete'
  | 'transactions.list'
  | 'transactions.get'
  | 'transactions.create'
  | 'transactions.update'
  | 'transactions.delete'
  | 'transfers.list'
  | 'transfers.get'
  | 'transfers.create'
  | 'transfers.update'
  | 'transfers.delete'
  | 'dashboard.summary'
  | 'reports.summary'
  | 'networth.trend'
  | 'spending.daily'
  | 'budgets.list'
  | 'budgets.create'
  | 'budgets.update'
  | 'budgets.delete'
  | 'goals.list'
  | 'goals.create'
  | 'goals.update'
  | 'goals.delete'
  | 'data.backup'
  | 'data.selectBackup'
  | 'data.restore'
  | 'data.exportCsv';

export interface ApiErrorShape {
  message: string;
  code?: string;
}
