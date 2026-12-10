import { useState } from 'react';
import type { AppSettings, CategorySlice, MonthPoint } from '../../shared/types';
import { compactMoney, formatAmount, formatMonth, percent, shortMonth, toPersianDigits } from '../lib/format';

type Settings = Partial<AppSettings> | null | undefined;

export function IncomeExpenseChart({ data, settings }: { data: MonthPoint[]; settings?: Settings }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!data.length) return <div className="chart-empty">داده‌ای برای بازه انتخاب‌شده وجود ندارد.</div>;
  const w = 720, h = 250, left = 58, right = 16, top = 20, bottom = 38;
  const plotW = w - left - right;
  const plotH = h - top - bottom;
  const max = Math.max(...data.flatMap((d) => [d.income, d.expense]), 1);
  const step = plotW / data.length;
  const barW = Math.min(22, Math.max(8, step / 3.2));
  const y = (v: number) => top + plotH - (v / max) * plotH;

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${w} ${h}`} className="chart-svg" role="img" aria-label="نمودار درآمد و هزینه">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={left} x2={w - right} y1={top + plotH * (1 - f)} y2={top + plotH * (1 - f)} className="grid-line" />
            <text x={left - 8} y={top + plotH * (1 - f) + 4} textAnchor="end" className="axis-text">
              {compactMoney(max * f, settings)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const center = left + step * (i + 0.5);
          return (
            <g key={d.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={center - step / 2} y={top} width={step} height={plotH} fill="transparent" />
              <rect x={center - barW - 2} y={y(d.income)} width={barW} height={Math.max(0, top + plotH - y(d.income))}
                rx="4" className="bar-income" opacity={hover === null || hover === i ? 1 : 0.45} />
              <rect x={center + 2} y={y(d.expense)} width={barW} height={Math.max(0, top + plotH - y(d.expense))}
                rx="4" className="bar-expense" opacity={hover === null || hover === i ? 1 : 0.45} />
              <text x={center} y={h - 12} textAnchor="middle" className="axis-text">{shortMonth(d.month)}</text>
            </g>
          );
        })}
      </svg>
      {hover !== null && data[hover] && (
        <div className="chart-tooltip" style={{ left: `${((left + step * (hover + 0.5)) / w) * 100}%`, top: '8%' }}>
          <strong>{formatMonth(data[hover].month)}</strong>
          <span><i className="dot income" />درآمد: {formatAmount(data[hover].income, settings)}</span>
          <span><i className="dot expense" />هزینه: {formatAmount(data[hover].expense, settings)}</span>
        </div>
      )}
      <div className="chart-legend">
        <span><i className="dot income" />درآمد</span>
        <span><i className="dot expense" />هزینه</span>
      </div>
    </div>
  );
}

export function DonutChart({ slices, total, settings }: { slices: CategorySlice[]; total?: number; settings?: Settings }) {
  const [hover, setHover] = useState<number | null>(null);
  const sum = total ?? slices.reduce((s, x) => s + x.amount, 0);
  const radius = 68, circumference = 2 * Math.PI * radius;
  let offset = 0;

  if (!slices.length || sum <= 0) return <div className="chart-empty">هزینه‌ای در بازه انتخاب‌شده ثبت نشده است.</div>;

  return (
    <div className="donut-layout">
      <div className="donut-wrap">
        <svg viewBox="0 0 180 180" className="donut-svg" role="img" aria-label="نمودار هزینه به تفکیک دسته">
          <circle cx="90" cy="90" r={radius} className="donut-track" />
          {slices.map((s, i) => {
            const length = (s.amount / sum) * circumference;
            const el = (
              <circle key={s.id} cx="90" cy="90" r={radius} className="donut-segment"
                stroke={s.color} strokeWidth={hover === i ? 26 : 21}
                strokeDasharray={`${Math.max(0, length - 2)} ${circumference}`}
                strokeDashoffset={-offset} transform="rotate(-90 90 90)"
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <title>{`${s.name}: ${formatAmount(s.amount, settings)}`}</title>
              </circle>
            );
            offset += length;
            return el;
          })}
          <text x="90" y="84" textAnchor="middle" className="donut-center-label">{hover !== null ? slices[hover].name : 'جمع هزینه'}</text>
          <text x="90" y="106" textAnchor="middle" className="donut-center-value">
            {formatAmount(hover !== null ? slices[hover].amount : sum, settings)}
          </text>
        </svg>
      </div>
      <ul className="donut-legend">
        {slices.slice(0, 7).map((s, i) => (
          <li key={s.id} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} className={hover === i ? 'active' : ''}>
            <span className="legend-color" style={{ background: s.color }} />
            <span className="legend-name">{s.name}</span>
            <span className="legend-value">{formatAmount(s.amount, settings)}</span>
            <span className="legend-percent">{percent(s.percent)}</span>
          </li>
        ))}
        {slices.length > 7 && <li className="legend-more">و {toPersianDigits(slices.length - 7)} دسته دیگر</li>}
      </ul>
    </div>
  );
}

export function TrendChart({ data, settings }: { data: MonthPoint[]; settings?: Settings }) {
  if (!data.length) return <div className="chart-empty">داده‌ای برای بازه انتخاب‌شده وجود ندارد.</div>;
  const w = 720, h = 220, left = 58, right = 16, top = 18, bottom = 34;
  const plotW = w - left - right, plotH = h - top - bottom;
  const values = data.map((d) => d.net);
  const max = Math.max(...values, 0), min = Math.min(...values, 0);
  const range = max - min || 1;
  const x = (i: number) => left + (data.length === 1 ? plotW / 2 : (plotW * i) / (data.length - 1));
  const y = (v: number) => top + plotH - ((v - min) / range) * plotH;
  const line = values.map((v, i) => `${i === 0 ? 'M' : 'L'} ${x(i)} ${y(v)}`).join(' ');
  const area = `${line} L ${x(values.length - 1)} ${y(0)} L ${x(0)} ${y(0)} Z`;
  const [hover, setHover] = useState<number | null>(null);

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${w} ${h}`} className="chart-svg" role="img" aria-label="نمودار جریان مالی ماهانه">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={left} x2={w - right} y1={top + plotH * f} y2={top + plotH * f} className="grid-line" />
            <text x={left - 8} y={top + plotH * f + 4} textAnchor="end" className="axis-text">
              {compactMoney(max - range * f, settings)}
            </text>
          </g>
        ))}
        <path d={area} className="trend-area" />
        <path d={line} className="trend-line" />
        {values.map((v, i) => (
          <g key={data[i].month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <circle cx={x(i)} cy={y(v)} r={hover === i ? 6 : 4} className="trend-dot" />
            <rect x={x(i) - 14} y={top} width={28} height={plotH} fill="transparent" />
            {i % Math.ceil(data.length / 8) === 0 && <text x={x(i)} y={h - 10} textAnchor="middle" className="axis-text">{shortMonth(data[i].month)}</text>}
          </g>
        ))}
      </svg>
      {hover !== null && data[hover] && (
        <div className="chart-tooltip" style={{ left: `${(x(hover) / w) * 100}%`, top: '8%' }}>
          <strong>{formatMonth(data[hover].month)}</strong>
          <span>خالص: {formatAmount(data[hover].net, settings)}</span>
        </div>
      )}
    </div>
  );
}
