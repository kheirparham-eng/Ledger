import { useEffect, useMemo, useState } from 'react';
import type { DashboardData, NetWorthPoint, SavingsGoal } from '../../shared/types';
import { useApp } from '../lib/app-context';
import { api, errorMessage } from '../lib/api';
import { currencyLabel, formatAmount, formatMonth, isoToJalali, jalaliToIso, toPersianDigits, todayIso } from '../lib/format';
import { DatePicker } from '../components/Fields';
import { Icon } from '../components/Icon';
import { DonutChart, IncomeExpenseChart, NetWorthChart } from '../components/Charts';
import { TransactionList } from '../components/TransactionList';

function monthsBack(count: number): string {
  const j = isoToJalali(todayIso());
  let jy = j.jy, jm = j.jm - count;
  while (jm <= 0) { jm += 12; jy -= 1; }
  return jalaliToIso(jy, jm, 1);
}

export function DashboardPage() {
  const { settings, dataVersion, openModal, navigate, toast } = useApp();
  const [data, setData] = useState<DashboardData | null>(null);
  const [networth, setNetworth] = useState<NetWorthPoint[]>([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [preset, setPreset] = useState('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<DashboardData>('dashboard.summary', { from, to })
      .then((result) => { if (alive) setData(result); })
      .catch((e) => toast(errorMessage(e), 'error'))
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [from, to, dataVersion, toast]);

  useEffect(() => {
    let alive = true;
    api<SavingsGoal[]>('goals.list')
      .then((g) => { if (alive) setGoals(g); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [dataVersion, toast]);

  useEffect(() => {
    let alive = true;
    api<NetWorthPoint[]>('networth.trend', { from, to })
      .then((n) => { if (alive) setNetworth(n); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [from, to, dataVersion, toast]);

  const presets = useMemo(() => ({
    all: { from: '', to: '' },
    year: { from: jalaliToIso(isoToJalali(todayIso()).jy, 1, 1), to: todayIso() },
    half: { from: monthsBack(5), to: todayIso() },
    month: { from: monthsBack(0), to: todayIso() },
  }), []);

  const applyPreset = (key: keyof typeof presets) => {
    setPreset(key); setFrom(presets[key].from); setTo(presets[key].to);
  };

  if (loading && !data) return <div className="loading-state"><span className="spinner" />در حال بارگذاری اطلاعات…</div>;
  if (!data) return <div className="empty-card">اطلاعاتی برای نمایش وجود ندارد.</div>;

  const unit = currencyLabel(settings);
  const stats = [
    { label: 'موجودی کل حساب‌ها', value: data.totalBalance, icon: 'wallet', tone: 'balance', hint: `${toPersianDigits(data.accountCount)} حساب` },
    { label: 'کل درآمد', value: data.totalIncome, icon: 'arrowDown', tone: 'income', hint: 'در بازه انتخاب‌شده' },
    { label: 'کل هزینه', value: data.totalExpense, icon: 'arrowUp', tone: 'expense', hint: 'در بازه انتخاب‌شده' },
    { label: 'جریان خالص', value: data.netFlow, icon: 'scale', tone: data.netFlow >= 0 ? 'income' : 'expense', hint: 'درآمد منهای هزینه' },
  ];

  return (
    <div className="dashboard">
      <div className="filter-bar">
        <div className="preset-group">
          {([
            ['all', 'همه زمان‌ها'], ['year', 'امسال'], ['half', '۶ ماه اخیر'], ['month', 'این ماه'],
          ] as const).map(([key, label]) => (
            <button key={key} className={`chip ${preset === key ? 'active' : ''}`} onClick={() => applyPreset(key)}>{label}</button>
          ))}
        </div>
        <div className="range-inputs">
          <span className="range-label">از:</span><DatePicker value={from} onChange={(v) => { setFrom(v); setPreset('custom'); }} placeholder="تاریخ شروع" />
          <span className="range-label">تا:</span><DatePicker value={to} onChange={(v) => { setTo(v); setPreset('custom'); }} placeholder="تاریخ پایان" />
        </div>
      </div>

      {data.accountCount === 0 && (
        <div className="welcome-panel">
          <div className="welcome-icon"><Icon name="spark" size={26} /></div>
          <div className="welcome-text">
            <h2>به لِجر خوش آمدید</h2>
            <p>برای شروع، یک حساب ایجاد کنید و سپس اولین تراکنش یا انتقال خود را ثبت نمایید. تمام محاسبه‌ها بر اساس اطلاعات واقعی شما انجام می‌شود.</p>
          </div>
          <div className="welcome-actions">
            <button className="btn btn-primary" onClick={() => openModal({ kind: 'account' })}><Icon name="plus" size={17} />ایجاد اولین حساب</button>
            <button className="btn btn-secondary" onClick={() => openModal({ kind: 'transaction' })}>ثبت تراکنش</button>
          </div>
        </div>
      )}

      <div className="stat-grid">
        {stats.map((s) => (
          <div className={`stat-card stat-${s.tone}`} key={s.label}>
            <div className="stat-top">
              <span className="stat-label">{s.label}</span>
              <span className="stat-icon"><Icon name={s.icon} size={19} /></span>
            </div>
            <div className="stat-value">{formatAmount(s.value, settings)}<small>{unit}</small></div>
            <div className="stat-hint">{s.hint}</div>
          </div>
        ))}
      </div>

      <div className="dashboard-grid">
        <section className="card chart-card wide">
          <div className="card-head">
            <div><h2>روند خالص سرمایه</h2><p>تغییر موجودی کل حساب‌ها در طول زمان</p></div>
          </div>
          <NetWorthChart data={networth} settings={settings} />
        </section>

        <section className="card chart-card">
          <div className="card-head">
            <div><h2>درآمد در برابر هزینه</h2><p>روند ماهانه در بازه انتخاب‌شده</p></div>
            <div className="mini-legend"><span className="legend-income">درآمد</span><span className="legend-expense">هزینه</span></div>
          </div>
          <IncomeExpenseChart data={data.monthly} settings={settings} />
        </section>

        <section className="card chart-card">
          <div className="card-head"><div><h2>هزینه به تفکیک دسته</h2><p>سهم هر دسته از کل هزینه</p></div></div>
          <DonutChart slices={data.expenseByCategory} total={data.totalExpense} settings={settings} />
        </section>

        <section className="card recent-card">
          <div className="card-head">
            <div><h2>آخرین تراکنش‌ها</h2><p>آخرین موارد ثبت‌شده</p></div>
            <button className="link-button" onClick={() => navigate('transactions')}>مشاهده همه <Icon name="chevronLeft" size={15} /></button>
          </div>
          {data.recent.length ? <TransactionList rows={data.recent} settings={settings} compact />
            : <div className="empty-inline">هنوز تراکنشی ثبت نشده است.</div>}
        </section>

        <section className="card summary-card">
          <div className="card-head"><div><h2>خلاصه ماهانه</h2><p>آخرین ماه دارای تراکنش</p></div></div>
          {data.latestMonth ? (
            <>
              <div className="summary-month">{formatMonth(data.latestMonth.label)}</div>
              <div className="summary-row"><span>درآمد</span><strong className="positive">{formatAmount(data.latestMonth.income, settings)} {unit}</strong></div>
              <div className="summary-row"><span>هزینه</span><strong className="negative">{formatAmount(data.latestMonth.expense, settings)} {unit}</strong></div>
              <div className="summary-row total"><span>پس‌انداز ماه</span><strong>{formatAmount(data.latestMonth.net, settings)} {unit}</strong></div>
              <div className="summary-foot">جمع کل تراکنش‌ها: {toPersianDigits(data.transactionCount)}</div>
            </>
          ) : <div className="empty-inline">داده‌ای برای نمایش وجود ندارد.</div>}
        </section>

        {/* Savings goals */}
        <section className="card">
          <div className="card-head">
            <div><h2>اهداف پس‌انداز</h2><p>پیشرفت در برابر هدف هر ماه</p></div>
            <button className="link-button" onClick={() => openModal({ kind: 'goal' })}>تعریف هدف جدید <Icon name="chevronLeft" size={15} /></button>
          </div>
          {goals.length === 0 ? (
            <div className="empty-inline">هنوز هدف پس‌اندازی تعریف نشده است.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '0 20px 16px' }}>
              {goals.map((g) => {
                const pct = g.target_amount > 0 ? Math.min(100, Math.round((g.current_amount / g.target_amount) * 100)) : 0;
                const remaining = g.target_amount - g.current_amount;
                return (
                  <div key={g.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{g.name}</strong>
                      <span className="muted">{toPersianDigits(pct)}٪</span>
                    </div>
                    <div style={{ height: 6, background: 'var(--surface-hover)', borderRadius: 3, overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${pct}%`, background: pct >= 100 ? 'var(--income)' : 'var(--primary)' }} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px' }}>
                      <span className="muted">{formatAmount(g.current_amount, settings)} {currencyLabel(settings)}</span>
                      <span className={remaining <= 0 ? 'positive' : 'muted'}>
                        {remaining <= 0 ? 'وصول شد' : `باقی: ${formatAmount(remaining, settings)}`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
