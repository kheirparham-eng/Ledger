import { useEffect, useMemo, useState } from 'react';
import type { ReportData } from '../../shared/types';
import { useApp } from '../lib/app-context';
import { api, errorMessage } from '../lib/api';
import { ACCOUNT_TYPE_LABEL } from '../lib/constants';
import { currencyLabel, formatAmount, isoToJalali, jalaliToIso, toPersianDigits, todayIso } from '../lib/format';
import { DatePicker } from '../components/Fields';
import { Icon } from '../components/Icon';
import { DonutChart, IncomeExpenseChart, TrendChart } from '../components/Charts';

function monthsBack(count: number): string {
  const j = isoToJalali(todayIso());
  let jy = j.jy, jm = j.jm - count;
  while (jm <= 0) { jm += 12; jy -= 1; }
  return jalaliToIso(jy, jm, 1);
}

export function ReportsPage() {
  const { settings, dataVersion, toast } = useApp();
  const [data, setData] = useState<ReportData | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [preset, setPreset] = useState('year');
  const [loading, setLoading] = useState(true);

  const presets = useMemo(() => ({
    all: { from: '', to: '' },
    year: { from: jalaliToIso(isoToJalali(todayIso()).jy, 1, 1), to: todayIso() },
    half: { from: monthsBack(5), to: todayIso() },
    month: { from: monthsBack(0), to: todayIso() },
  }), []);

  useEffect(() => {
    if (preset !== 'custom') { setFrom(presets[preset as keyof typeof presets].from); setTo(presets[preset as keyof typeof presets].to); }
  }, [preset, presets]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<ReportData>('reports.summary', { from, to })
      .then((r) => { if (alive) setData(r); })
      .catch((e) => toast(errorMessage(e), 'error'))
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [from, to, dataVersion, toast]);

  const unit = currencyLabel(settings);
  const stats = data ? [
    { label: 'درآمد کل', value: data.totals.income, icon: 'arrowDown', tone: 'income' },
    { label: 'هزینه کل', value: data.totals.expense, icon: 'arrowUp', tone: 'expense' },
    { label: 'پس‌انداز', value: data.totals.savings, icon: 'savings', tone: 'balance' },
    { label: 'تعداد ماه‌های دارای تراکنش', value: null, icon: 'calendar', tone: 'neutral', count: data.monthly.length },
  ] : [];

  return (
    <div className="page-stack">
      <div className="filter-bar">
        <div className="preset-group">
          {([['all', 'همه زمان‌ها'], ['year', 'امسال'], ['half', '۶ ماه اخیر'], ['month', 'این ماه']] as const).map(([key, label]) => (
            <button key={key} className={`chip ${preset === key ? 'active' : ''}`}
              onClick={() => setPreset(key)}>{label}</button>
          ))}
        </div>
        <div className="range-inputs">
          <span className="range-label">از:</span><DatePicker value={from} onChange={(v) => { setFrom(v); setPreset('custom'); }} placeholder="تاریخ شروع" />
          <span className="range-label">تا:</span><DatePicker value={to} onChange={(v) => { setTo(v); setPreset('custom'); }} placeholder="تاریخ پایان" />
        </div>
      </div>

      {loading && !data ? <div className="loading-state"><span className="spinner" />در حال تهیه گزارش…</div>
        : !data ? <div className="empty-card">گزارشی موجود نیست.</div> : (
          <>
            <div className="stat-grid">
              {stats.map((s) => (
                <div className={`stat-card stat-${s.tone}`} key={s.label}>
                  <div className="stat-top"><span className="stat-label">{s.label}</span><span className="stat-icon"><Icon name={s.icon} size={19} /></span></div>
                  <div className="stat-value">{s.value === null ? toPersianDigits(s.count ?? 0) : formatAmount(s.value, settings)}
                    {s.value !== null && <small>{unit}</small>}</div>
                  <div className="stat-hint">بر اساس تراکنش‌های ثبت‌شده</div>
                </div>
              ))}
            </div>

            <div className="report-grid">
              <section className="card chart-card wide">
                <div className="card-head"><div><h2>درآمد و هزینه به تفکیک ماه</h2><p>مقایسه دو سری در بازه انتخاب‌شده</p></div></div>
                <IncomeExpenseChart data={data.monthly} settings={settings} />
              </section>
              <section className="card chart-card wide">
                <div className="card-head"><div><h2>روند جریان مالی خالص</h2><p>درآمد منهای هزینه در هر ماه</p></div></div>
                <TrendChart data={data.monthly} settings={settings} />
              </section>
              <section className="card chart-card">
                <div className="card-head"><div><h2>ترکیب هزینه‌ها</h2><p>بر اساس دسته‌بندی</p></div></div>
                <DonutChart slices={data.expenseByCategory} total={data.totals.expense} settings={settings} />
              </section>
              <section className="card chart-card">
                <div className="card-head"><div><h2>ترکیب درآمدها</h2><p>بر اساس دسته‌بندی</p></div></div>
                <DonutChart slices={data.incomeByCategory} total={data.totals.income} settings={settings} />
              </section>
              <section className="card table-card wide">
                <div className="card-head padded"><div><h2>موجودی حساب‌ها</h2><p>وضعیت فعلی هر حساب</p></div></div>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead><tr><th>حساب</th><th>نوع</th><th className="num">موجودی ({unit})</th></tr></thead>
                    <tbody>
                      {data.accountBalances.map((a) => (
                        <tr key={a.id}>
                          <td><strong>{a.name}</strong></td>
                          <td><span className="muted">{ACCOUNT_TYPE_LABEL[a.type]}</span></td>
                          <td className={`num amount ${a.balance < 0 ? 'negative' : 'positive'}`}>{formatAmount(a.balance, settings)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </>
        )}
    </div>
  );
}
