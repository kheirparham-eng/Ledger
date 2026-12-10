import { useState } from 'react';
import type { DisplayUnit, ThemeName } from '../../shared/types';
import { useApp } from '../lib/app-context';
import { api, errorMessage, openPath } from '../lib/api';
import { formatDate, toPersianDigits, todayIso } from '../lib/format';
import { Toggle } from '../components/Fields';
import { Icon } from '../components/Icon';
import { ConfirmDialog } from '../components/Modal';

export function SettingsPage() {
  const { settings, refreshSettings, bump, toast, navigate } = useApp();
  const [busy, setBusy] = useState('');
  const [restorePath, setRestorePath] = useState<string | null>(null);
  const [lastPath, setLastPath] = useState<string | null>(null);

  // A cancelled dialog is not an error — never show an empty red toast for it.
  const notify = (error: unknown) => {
    const message = errorMessage(error);
    if (message) toast(message, 'error');
  };

  const update = async (patch: Record<string, unknown>, message = 'تنظیمات ذخیره شد.') => {
    try { await api('settings.update', patch); await refreshSettings(); toast(message); }
    catch (e) { notify(e); }
  };

  const doBackup = async () => {
    setBusy('backup');
    try {
      const result = await api<{ path: string }>('data.backup');
      if (!result?.path) throw new Error('مسیر پشتیبان مشخص نشد.');
      setLastPath(result.path);
      toast(`پشتیبان با موفقیت ذخیره شد: ${result.path.split(/[\\/]/).pop()}`);
    } catch (e) { notify(e); }
    finally { setBusy(''); }
  };

  const chooseRestore = async () => {
    setBusy('restore');
    try {
      const result = await api<{ path: string }>('data.selectBackup');
      if (!result?.path) return; // user closed the file dialog
      setRestorePath(result.path);
    } catch (e) { notify(e); }
    finally { setBusy(''); }
  };

  const doRestore = async () => {
    if (!restorePath) return;
    setBusy('restore');
    try {
      await api('data.restore', { path: restorePath });
      setRestorePath(null); bump(); await refreshSettings();
      toast('پشتیبان با موفقیت بازیابی شد.');
    } catch (e) { notify(e); }
    finally { setBusy(''); }
  };

  const doExport = async (kind: 'transactions' | 'transfers' | 'accounts') => {
    setBusy(kind);
    try {
      const result = await api<{ path: string }>('data.exportCsv', { kind });
      if (!result?.path) throw new Error('مسیر فایل خروجی مشخص نشد.');
      setLastPath(result.path);
      toast('فایل CSV ایجاد شد.');
    } catch (e) { notify(e); }
    finally { setBusy(''); }
  };

  return (
    <div className="settings-layout">
      <section className="card settings-card">
        <div className="settings-head"><span className="settings-icon accent"><Icon name="info" size={20} /></span>
          <div><h2>اطلاعات برنامه</h2><p>شناسه و مشخصات کلی</p></div></div>
        <div className="info-list">
          <div><span>نام برنامه</span><strong>Ledger — لِجر</strong></div>
          <div><span>نسخه</span><strong>{toPersianDigits(settings?.app_version ?? '1.0.0')}</strong></div>
          <div><span>سازگاری</span><strong>Windows 10 / 11</strong></div>
          <div><span>زبان و چیدمان</span><strong>فارسی — راست به چپ</strong></div>
          <div><span>اتصال به اینترنت</span><strong>غیرضروری — کارکرد کاملاً محلی</strong></div>
          <div><span>ذخیره‌سازی</span><strong>فایل SQLite محلی در پوشه داده‌های کاربر</strong></div>
          <div><span>امروز</span><strong>{formatDate(todayIso())}</strong></div>
        </div>
        <div className="settings-actions">
          <button className="btn btn-secondary btn-sm" onClick={() => navigate('dashboard')}>رفتن به داشبورد</button>
        </div>
      </section>

      <section className="card settings-card">
        <div className="settings-head"><span className="settings-icon blue"><Icon name="settings" size={20} /></span>
          <div><h2>نمایش و واحد پول</h2><p>نحوه نمایش مبالغ و ظاهر برنامه</p></div></div>
        <div className="setting-row">
          <div><strong>واحد نمایش مبالغ</strong><p>پیش‌فرض: تومان. مبالغ همواره به‌صورت ریال در پایگاه داده ذخیره می‌شوند.</p></div>
          <div className="inline-select">
            <select className="input select" value={settings?.display_unit ?? 'toman'}
              onChange={(e) => void update({ display_unit: e.target.value as DisplayUnit })}>
              <option value="toman">تومان</option>
              <option value="rial">ریال</option>
            </select>
          </div>
        </div>
        <div className="setting-row">
          <div><strong>جداکننده هزارگان</strong><p>نمایش مبالغ به‌صورت ۱٬۲۳۴٬۵۶۷</p></div>
          <Toggle checked={settings?.show_separators !== false}
            onChange={(v) => void update({ show_separators: v })} label="جداکننده هزارگان" />
        </div>
        <div className="setting-row">
          <div><strong>پوسته تاریک</strong><p>تغییر ظاهر به حالت تاریک (پیش‌فرض: روشن)</p></div>
          <Toggle checked={settings?.theme === 'dark'}
            onChange={(v) => void update({ theme: (v ? 'dark' : 'light') as ThemeName })} label="پوسته تاریک" />
        </div>
      </section>

      <section className="card settings-card">
        <div className="settings-head"><span className="settings-icon green"><Icon name="database" size={20} /></span>
          <div><h2>پشتیبان‌گیری و بازیابی</h2><p>حفظ و بازگرداندن کامل اطلاعات مالی</p></div></div>
        <div className="data-actions">
          <button className="btn btn-secondary" disabled={busy === 'backup'} onClick={doBackup}>
            <Icon name="download" size={17} />{busy === 'backup' ? 'در حال تهیه پشتیبان…' : 'تهیه پشتیبان'}
          </button>
          <button className="btn btn-secondary" disabled={busy === 'restore'} onClick={chooseRestore}>
            <Icon name="upload" size={17} />{busy === 'restore' ? 'در حال بازیابی…' : 'بازیابی پشتیبان'}
          </button>
        </div>
        {lastPath && (
          <div className="path-note">
            <Icon name="folder" size={16} /><span className="path-text" title={lastPath}>{lastPath}</span>
            <button className="link-button" onClick={() => void openPath(lastPath)}>نمایش در پوشه</button>
          </div>
        )}
        <p className="settings-note">پیش از بازیابی، یک نسخه پشتیبان خودکار از وضعیت فعلی تهیه می‌شود و تنها پس از تأیید شما عملیات انجام می‌گردد.</p>
      </section>

      <section className="card settings-card">
        <div className="settings-head"><span className="settings-icon purple"><Icon name="file" size={20} /></span>
          <div><h2>خروجی داده‌ها</h2><p>استخراج اطلاعات به فایل CSV مناسب اکسل</p></div></div>
        <div className="data-actions three">
          <button className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => void doExport('transactions')}><Icon name="file" size={16} />خروجی تراکنش‌ها</button>
          <button className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => void doExport('transfers')}><Icon name="file" size={16} />خروجی انتقال‌ها</button>
          <button className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => void doExport('accounts')}><Icon name="file" size={16} />خروجی حساب‌ها</button>
        </div>
        <p className="settings-note">فایل‌ها حاوی تاریخ شمسی و مبالغ بر حسب تومان هستند و با کدگذاری UTF-8 ذخیره می‌شوند.</p>
      </section>

      <ConfirmDialog open={restorePath !== null} title="تأیید بازیابی پشتیبان" danger
        message={<>پس از بازیابی، کلیه حساب‌ها، تراکنش‌ها، انتقال‌ها و تنظیمات فعلی با محتوای فایل پشتیبان جایگزین می‌شوند.<br /><strong>آیا مطمئن هستید؟</strong></>}
        confirmLabel="بازیابی پشتیبان" busy={busy === 'restore'} onConfirm={doRestore} onClose={() => setRestorePath(null)} />
    </div>
  );
}
