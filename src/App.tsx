import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { AppSettings, TxType } from '../shared/types';
import { AppContext, type ModalState } from './lib/app-context';
import { api, errorMessage, isElectron } from './lib/api';
import type { PageId } from './lib/constants';
import { AccountFormModal, BudgetFormModal, CategoryFormModal, SavingsGoalFormModal, TransactionFormModal, TransferFormModal } from './components/Forms';
import { Modal } from './components/Modal';
import { Sidebar, ToastStack, Topbar } from './components/Shell';
import { Icon } from './components/Icon';
import { DashboardPage } from './pages/Dashboard';
import { TransactionsPage } from './pages/Transactions';
import { AccountsPage } from './pages/Accounts';
import { CategoriesPage } from './pages/Categories';
import { ReportsPage } from './pages/Reports';
import { SettingsPage } from './pages/Settings';

interface Toast { id: number; message: string; kind: 'success' | 'error' | 'info' }

const PAGE_META: Record<PageId, { title: string; subtitle: string }> = {
  dashboard: { title: 'داشبورد', subtitle: 'نگاهی کلی به وضعیت مالی شما' },
  transactions: { title: 'تراکنش‌ها', subtitle: 'ثبت، جستجو و مدیریت تمام تراکنش‌ها و انتقال‌ها' },
  accounts: { title: 'حساب‌ها', subtitle: 'مدیریت حساب‌ها و موجودی آن‌ها' },
  categories: { title: 'دسته‌بندی‌ها', subtitle: 'سازماندهی درآمدها و هزینه‌ها' },
  reports: { title: 'گزارش‌ها', subtitle: 'تحلیل عملکرد مالی در بازه‌های مختلف' },
  settings: { title: 'تنظیمات', subtitle: 'پیکربندی، پشتیبان‌گیری و امنیت داده‌ها' },
};

export default function App() {
  const [page, setPage] = useState<PageId>('dashboard');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [modal, setModal] = useState<ModalState>(null);
  const [txFocus, setTxFocus] = useState<{ type?: TxType; accountId?: number } | null>(null);
  const [infoModal, setInfoModal] = useState<'about' | 'help' | null>(null);
  const [version, setVersion] = useState('1.0.0');

  const toast = useCallback((message: string, kind: 'success' | 'error' | 'info' = 'success') => {
    if (!message) return;
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4500);
  }, []);

  const refreshSettings = useCallback(async () => {
    try { setSettings(await api<AppSettings>('settings.get')); }
    catch (e) { toast(errorMessage(e), 'error'); }
  }, [toast]);

  useEffect(() => {
    void refreshSettings();
    if (isElectron) void window.ledgerAPI?.version().then(setVersion);
    window.ledgerAPI?.onNotification((kind) => setInfoModal(kind));
  }, [refreshSettings]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings?.theme ?? 'light';
  }, [settings?.theme]);

  const bump = useCallback(() => setDataVersion((v) => v + 1), []);
  const closeModal = useCallback(() => setModal(null), []);
  const navigate = useCallback((next: PageId, options?: { type?: TxType; accountId?: number }) => {
    setTxFocus(options ?? null);
    setPage(next);
  }, []);

  const context = {
    settings, refreshSettings, dataVersion, bump, toast, openModal: setModal, closeModal, navigate, txFocus,
  };

  const active = modal;
  let content: ReactNode;
  switch (page) {
    case 'dashboard': content = <DashboardPage />; break;
    case 'transactions': content = <TransactionsPage />; break;
    case 'accounts': content = <AccountsPage />; break;
    case 'categories': content = <CategoriesPage />; break;
    case 'reports': content = <ReportsPage />; break;
    case 'settings': content = <SettingsPage />; break;
  }

  return (
    <AppContext.Provider value={context}>
      <div className="app-shell" dir="rtl">
        <Sidebar page={page} onNavigate={(p) => navigate(p)} version={version} />
        <main className="main-area">
          <Topbar title={PAGE_META[page].title} subtitle={PAGE_META[page].subtitle}
            actions={page === 'dashboard' || page === 'transactions' ? (
              <div className="topbar-buttons">
                <button className="btn btn-secondary" onClick={() => setModal({ kind: 'transfer' })}>
                  <Icon name="transfer" size={17} />انتقال وجه
                </button>
                <button className="btn btn-primary" onClick={() => setModal({ kind: 'transaction' })}>
                  <Icon name="plus" size={18} />تراکنش جدید
                </button>
              </div>
            ) : undefined} />
          <div className="page-content" key={page}>{content}</div>
        </main>

        <TransactionFormModal open={active?.kind === 'transaction'} id={active?.kind === 'transaction' ? active.id : undefined}
          presetType={active?.kind === 'transaction' ? active.presetType : undefined}
          onClose={closeModal} onSaved={(m) => { toast(m); bump(); }} />
        <TransferFormModal open={active?.kind === 'transfer'} id={active?.kind === 'transfer' ? active.id : undefined}
          onClose={closeModal} onSaved={(m) => { toast(m); bump(); }} />
        <AccountFormModal open={active?.kind === 'account'} id={active?.kind === 'account' ? active.id : undefined}
          onClose={closeModal} onSaved={(m) => { toast(m); bump(); }} />
        <CategoryFormModal open={active?.kind === 'category'} id={active?.kind === 'category' ? active.id : undefined}
          presetType={active?.kind === 'category' ? active.presetType : undefined}
          onClose={closeModal} onSaved={(m) => { toast(m); bump(); }} />
        <BudgetFormModal open={active?.kind === 'budget'} id={active?.kind === 'budget' ? active.id : undefined}
          month={active?.kind === 'budget' ? active.month : undefined}
          onClose={closeModal} onSaved={(m) => { toast(m); bump(); }} />
        <SavingsGoalFormModal open={active?.kind === 'goal'} id={active?.kind === 'goal' ? active.id : undefined}
          onClose={closeModal} onSaved={(m) => { toast(m); bump(); }} />

        <Modal open={infoModal !== null} onClose={() => setInfoModal(null)} title={infoModal === 'help' ? 'راهنما' : 'درباره لِجر'}
          width={520} footer={<button className="btn btn-primary" onClick={() => setInfoModal(null)}>متوجه شدم</button>}>
          {infoModal === 'about' ? (
            <div className="about-content">
              <div className="about-logo"><Icon name="scale" size={34} /></div>
              <h3>Ledger</h3>
              <p>مدیریت مالی شخصی — نسخه {version}</p>
              <p>کلیه داده‌ها به‌صورت محلی و به شکل یک فایل استاندارد SQLite ذخیره می‌شوند و هرگز از دستگاه شما خارج نمی‌شوند.</p>
            </div>
          ) : (
            <div className="help-content">
              <p>برای شروع، از صفحه «حساب‌ها» یک حساب ایجاد کنید. سپس از دکمه «تراکنش جدید» می‌توانید درآمدها و هزینه خود را ثبت نمایید.</p>
              <ul>
                <li>برای جابه‌جایی پول بین حساب‌ها از گزینه «انتقال وجه» استفاده کنید؛ انتقال در محاسبه درآمد و هزینه حساب نشده و تنها موجودی حساب‌ها را تغییر می‌دهد.</li>
                <li>تمام مبالغ به تومان وارد می‌شوند و به‌صورت ریال (عدد صحیح) در پایگاه داده ذخیره می‌گردند.</li>
                <li>تاریخ‌ها در رابط کاربری به تقویم شمسی نمایش داده می‌شوند.</li>
                <li>از صفحه تنظیمات می‌توانید پشتیبان تهیه، بازیابی و خروجی CSV بگیرید.</li>
              </ul>
            </div>
          )}
        </Modal>

        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
      </div>
    </AppContext.Provider>
  );
}
