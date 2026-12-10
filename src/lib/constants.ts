import type { AccountType, TxType } from '../../shared/types';

export const ACCOUNT_TYPES: Array<{ value: AccountType; label: string; icon: string; hint: string }> = [
  { value: 'bank', label: 'حساب بانکی', icon: 'bank', hint: 'حساب جاری یا پس‌انداز بانکی' },
  { value: 'cash', label: 'نقدی', icon: 'cash', hint: 'پول نقد در اختیار' },
  { value: 'savings', label: 'پس‌انداز', icon: 'savings', hint: 'ذخیره و سرمایه‌گذاری' },
];

export const TYPE_LABEL: Record<TxType, string> = { income: 'درآمد', expense: 'هزینه' };
export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = { bank: 'بانکی', cash: 'نقدی', savings: 'پس‌انداز' };

export const NAV_ITEMS = [
  { id: 'dashboard', label: 'داشبورد', icon: 'grid' },
  { id: 'transactions', label: 'تراکنش‌ها', icon: 'exchange' },
  { id: 'accounts', label: 'حساب‌ها', icon: 'wallet' },
  { id: 'categories', label: 'دسته‌بندی‌ها', icon: 'tag' },
  { id: 'reports', label: 'گزارش‌ها', icon: 'chart' },
  { id: 'settings', label: 'تنظیمات', icon: 'settings' },
] as const;

export type PageId = (typeof NAV_ITEMS)[number]['id'];

export const CHART_COLORS = ['#0e9f8a', '#3d8bfd', '#f4a261', '#9b5de5', '#ef476f', '#d4a017', '#457b9d', '#e07a5f', '#8d99ae'];
