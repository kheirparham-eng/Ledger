import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { jalaaliMonthLength, toGregorian } from 'jalaali-js';
import { formatDate, isoToJalali, jalaliToIso, normalizeMoneyDigits, PERSIAN_MONTHS, toPersianDigits, todayIso, WEEKDAYS } from '../lib/format';
import { Icon } from './Icon';

export function Field({ label, hint, error, required, children }: {
  label: string; hint?: string; error?: string; required?: boolean; children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}{required && <span className="required">*</span>}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function TextInput({ value, onChange, placeholder, maxLength, type = 'text', autoFocus }: {
  value: string; onChange: (value: string) => void; placeholder?: string; maxLength?: number; type?: string; autoFocus?: boolean;
}) {
  return (
    <input className="input" type={type} value={value} placeholder={placeholder} maxLength={maxLength}
      onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} />
  );
}

export function TextArea({ value, onChange, placeholder, rows = 3 }: {
  value: string; onChange: (value: string) => void; placeholder?: string; rows?: number;
}) {
  return <textarea className="input textarea" value={value} rows={rows} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

export function Select<T extends string | number>({ value, onChange, options, placeholder }: {
  value: T | ''; onChange: (value: T | '') => void;
  options: Array<{ value: T; label: string }>; placeholder?: string;
}) {
  return (
    <div className="select-wrap">
      <select className="input select" value={value}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === '') { onChange('' as T | ''); return; }
          // `select` always yields a string; hand back the option's own value so
          // number-typed ids stay numbers (otherwise `7 === '7'` fails upstream).
          const match = options.find((o) => String(o.value) === raw);
          onChange(match ? match.value : (raw as unknown as T));
        }}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <Icon name="chevronDown" size={16} className="select-chevron" />
    </div>
  );
}

/** Numeric amount entry: always left-to-right, digits only. */
export function MoneyInput({ value, onChange, placeholder = '۰' }: {
  value: string; onChange: (value: string) => void; placeholder?: string;
}) {
  return (
    <div className="money-input">
      <input
        className="input money-field"
        dir="ltr"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={normalizeMoneyDigits(value)}
        placeholder={placeholder}
        onChange={(e) => onChange(normalizeMoneyDigits(e.target.value))}
      />
      <span className="money-unit">تومان</span>
    </div>
  );
}

/** Persian (Jalali) date picker. Stores dates as ISO (YYYY-MM-DD) internally. */
export function DatePicker({ value, onChange, label, placeholder = 'انتخاب تاریخ', min, max }: {
  value: string; onChange: (iso: string) => void; label?: string; placeholder?: string; min?: string; max?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const initial = useMemo(() => {
    const j = value ? isoToJalali(value) : isoToJalali(todayIso());
    return { jy: j.jy, jm: j.jm };
  }, [value]);
  const [view, setView] = useState(initial);

  useEffect(() => { if (value) setView(isoToJalali(value)); }, [value]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const days = jalaaliMonthLength(view.jy, view.jm);
  const g = toGregorian(view.jy, view.jm, 1);
  const firstWeekday = (new Date(g.gy, g.gm - 1, g.gd).getDay() + 1) % 7;
  const cells: Array<number | null> = [...Array(firstWeekday).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const today = todayIso();

  const move = (delta: number) => {
    let jm = view.jm + delta;
    let jy = view.jy;
    if (jm < 1) { jm = 12; jy -= 1; }
    if (jm > 12) { jm = 1; jy += 1; }
    setView({ jy, jm });
  };

  return (
    <div className="date-picker" ref={ref}>
      <button type="button" className={`input date-trigger ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)}
        aria-label={label || 'تاریخ'}>
        <span className={value ? '' : 'placeholder'}>{value ? formatDate(value) : placeholder}</span>
        <Icon name="calendar" size={17} />
      </button>
      {open && (
        <div className="calendar-popover" dir="rtl">
          <div className="calendar-head">
            <button type="button" className="cal-nav" onClick={() => move(1)} aria-label="ماه بعد"><Icon name="chevronLeft" size={17} /></button>
            <div className="cal-title">{PERSIAN_MONTHS[view.jm - 1]} {toPersianDigits(view.jy)}</div>
            <button type="button" className="cal-nav" onClick={() => move(-1)} aria-label="ماه قبل"><Icon name="chevronRight" size={17} /></button>
          </div>
          <div className="calendar-grid calendar-weekdays">
            {WEEKDAYS.map((w) => <span key={w}>{w.slice(0, 1)}</span>)}
          </div>
          <div className="calendar-grid">
            {cells.map((day, i) => {
              if (day === null) return <span key={`e${i}`} />;
              const iso = jalaliToIso(view.jy, view.jm, day);
              const disabled = (min && iso < min) || (max && iso > max);
              return (
                <button type="button" key={iso} disabled={Boolean(disabled)}
                  className={`cal-day ${iso === value ? 'selected' : ''} ${iso === today ? 'today' : ''}`}
                  onClick={() => { onChange(iso); setOpen(false); }}>
                  {toPersianDigits(day)}
                </button>
              );
            })}
          </div>
          <div className="calendar-foot">
            <button type="button" className="link-button" onClick={() => { onChange(today); setOpen(false); }}>امروز</button>
            {value && <button type="button" className="link-button muted" onClick={() => { onChange(''); setOpen(false); }}>پاک کردن</button>}
          </div>
        </div>
      )}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" className={`toggle ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}
      role="switch" aria-checked={checked} aria-label={label}>
      <span className="toggle-knob" />
    </button>
  );
}
