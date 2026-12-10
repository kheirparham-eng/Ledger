import type { ReactNode } from 'react';
import { NAV_ITEMS, type PageId } from '../lib/constants';
import { Icon } from './Icon';

export function Sidebar({ page, onNavigate, version }: { page: PageId; onNavigate: (p: PageId) => void; version: string }) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark"><Icon name="scale" size={22} /></div>
        <div className="brand-text">
          <strong>Ledger</strong>
          <span>مدیریت مالی شخصی</span>
        </div>
      </div>
      <nav className="nav" aria-label="ناوبری اصلی">
        {NAV_ITEMS.map((item) => (
          <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`}
            onClick={() => onNavigate(item.id)} aria-current={page === item.id ? 'page' : undefined}>
            <Icon name={item.icon} size={19} />
            <span>{item.label}</span>
            {page === item.id && <span className="nav-active-bar" />}
          </button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-note">
          <Icon name="database" size={17} />
          <span>داده‌های شما به‌صورت محلی ذخیره می‌شوند</span>
        </div>
        <div className="sidebar-version">لِجر {version}</div>
      </div>
    </aside>
  );
}

export function Topbar({ title, subtitle, actions }: { title: string; subtitle: string; actions?: ReactNode }) {
  return (
    <header className="topbar">
      <div className="topbar-title">
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="topbar-actions">{actions}</div>
    </header>
  );
}

export function ToastStack({ toasts, onDismiss }: {
  toasts: Array<{ id: number; message: string; kind: 'success' | 'error' | 'info' }>;
  onDismiss: (id: number) => void;
}) {
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => (
        <div className={`toast toast-${t.kind}`} key={t.id} onClick={() => onDismiss(t.id)}>
          <Icon name={t.kind === 'success' ? 'check' : t.kind === 'error' ? 'alert' : 'info'} size={18} />
          <span>{t.message}</span>
          <button className="toast-close" onClick={(e) => { e.stopPropagation(); onDismiss(t.id); }} aria-label="بستن">
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
