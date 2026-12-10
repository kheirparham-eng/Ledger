import { toGregorian, toJalaali } from 'jalaali-js';
import type { AppSettings } from '../../shared/types';

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
export const MAX_RIAL = 9_000_000_000_000_000;

export const PERSIAN_MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

export const WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه'];

export function toPersianDigits(value: string | number | bigint): string {
  return String(value).replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]);
}

export function toLatinDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
}

export function groupDigits(value: string, separators = true): string {
  if (!separators) return value;
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Converts a Toman text input (Persian or Latin digits) into integer Rial. */
export function parseTomanToRial(input: string, allowZero = false): number {
  const cleaned = toLatinDigits(String(input ?? '')).replace(/[٬,\s]/g, '');
  if (!/^\d+(\.\d{0,1})?$/.test(cleaned)) throw new Error('مبلغ را به درستی وارد کنید (تومان).');
  const [whole, fraction = ''] = cleaned.split('.');
  const rial = BigInt(whole) * 10n + BigInt(fraction || '0');
  if (rial < 0n || (!allowZero && rial === 0n)) throw new Error('مبلغ باید بزرگتر از صفر باشد.');
  if (rial > BigInt(MAX_RIAL)) throw new Error('مبلغ خارج از محدوده مجاز است.');
  return Number(rial);
}

export function displayUnit(settings?: Partial<AppSettings> | null): 'toman' | 'rial' {
  return settings?.display_unit === 'rial' ? 'rial' : 'toman';
}

export function currencyLabel(settings?: Partial<AppSettings> | null): string {
  return displayUnit(settings) === 'rial' ? 'ریال' : 'تومان';
}

/** Integer money formatting. Never uses floating point. */
export function formatAmount(rial: number, settings?: Partial<AppSettings> | null): string {
  const unit = displayUnit(settings);
  const raw = unit === 'rial' ? BigInt(rial) : BigInt(rial) / 10n;
  const grouped = groupDigits(raw.toString(), settings?.show_separators !== false);
  return toPersianDigits(grouped);
}

export function formatMoney(rial: number, settings?: Partial<AppSettings> | null): string {
  return `${formatAmount(rial, settings)} ${currencyLabel(settings)}`;
}

/** Exact Rial -> Toman text for input fields and CSV (integer arithmetic only). */
export function rialToTomanInput(rial: number): string {
  const value = BigInt(rial);
  const whole = value / 10n;
  const remainder = value % 10n;
  return remainder === 0n ? whole.toString() : `${whole}.${remainder}`;
}

export function signedMoney(rial: number, settings?: Partial<AppSettings> | null): string {
  return `${rial >= 0 ? '+' : '−'}${formatMoney(Math.abs(rial), settings)}`;
}

/** Gregorian YYYY-MM-DD -> Jalali YYYY/MM/DD */
export function formatDate(iso?: string, persianDigits = true): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '—';
  const j = toJalaali(y, m, d);
  const text = `${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}`;
  return persianDigits ? toPersianDigits(text) : text;
}

export function formatDateLong(iso?: string): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  const j = toJalaali(y, m, d);
  return `${toPersianDigits(d)} ${PERSIAN_MONTHS[j.jm - 1]} ${toPersianDigits(j.jy)}`;
}

/** YYYY-MM (Gregorian) -> Persian month and year */
export function formatMonth(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const j = toJalaali(y, m, 1);
  return `${PERSIAN_MONTHS[j.jm - 1]} ${toPersianDigits(j.jy)}`;
}

export function shortMonth(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const j = toJalaali(y, m, 1);
  return PERSIAN_MONTHS[j.jm - 1].slice(0, 4);
}

export function jalaliToIso(jy: number, jm: number, jd: number): string {
  const g = toGregorian(jy, jm, jd);
  return `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`;
}

export function isoToJalali(iso: string): { jy: number; jm: number; jd: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return toJalaali(y, m, d);
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function percent(value: number): string {
  return `${toPersianDigits(Math.round(value))}٪`;
}

/** Short axis labels for charts. Uses division only for presentation. */
export function compactMoney(rial: number, settings?: Partial<AppSettings> | null): string {
  const unit = displayUnit(settings);
  const value = Number(BigInt(rial) / 10n) / (unit === 'rial' ? 0.1 : 1);
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${toPersianDigits(Math.round(value / 1_000_000_000))} میلیارد`;
  if (abs >= 1_000_000) return `${toPersianDigits(Math.round(value / 1_000_000))} میلیون`;
  if (abs >= 1_000) return `${toPersianDigits(Math.round(value / 1_000))} هزار`;
  return toPersianDigits(Math.round(value));
}
