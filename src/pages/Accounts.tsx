import { useEffect, useState } from 'react';
import type { Account } from '../../shared/types';
import { useApp } from '../lib/app-context';
import { api, errorMessage } from '../lib/api';
import { ACCOUNT_TYPE_LABEL } from '../lib/constants';
import { currencyLabel, formatAmount, formatDate, toPersianDigits } from '../lib/format';
import { Icon } from '../components/Icon';
import { ConfirmDialog } from '../components/Modal';

export function AccountsPage() {
  const { settings, dataVersion, bump, toast, openModal, navigate } = useApp();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirm, setConfirm] = useState<Account | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<Account[]>('accounts.list')
      .then((r) => { if (alive) setAccounts(r); })
      .catch((e) => toast(errorMessage(e), 'error'))
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [dataVersion, toast]);

  const total = accounts.reduce((sum, a) => sum + BigInt(a.balance ?? 0), 0n);

  const toggleArchive = async (account: Account) => {
    try {
      await api('accounts.archive', { id: account.id, archived: !account.archived });
      toast(account.archived ? 'حساب فعال شد.' : 'حساب بایگانی شد.');
      bump();
    } catch (e) { toast(errorMessage(e), 'error'); }
  };

  const doDelete = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      const res = await api<{ id: number; transactions: number; transfers: number }>('accounts.delete', { id: confirm.id });
      const parts = [`حساب «${confirm.name}» حذف شد.`];
      if (res.transactions) parts.push(`${toPersianDigits(res.transactions)} تراکنش آن نیز حذف شد.`);
      if (res.transfers) parts.push(`${toPersianDigits(res.transfers)} انتقال آن نیز حذف شد.`);
      toast(parts.join(' '), 'success');
      bump(); setConfirm(null);
    } catch (e) { toast(errorMessage(e), 'error'); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="loading-state"><span className="spinner" />در حال بارگذاری حساب‌ها…</div>;

  // What the pending delete would remove, so the confirmation can say so.
  const txCount = confirm?.transaction_count ?? 0;
  const trCount = confirm?.transfer_count ?? 0;
  const used = txCount + trCount > 0;
  const usage = txCount > 0 && trCount > 0
    ? `این حساب تاکنون ${toPersianDigits(txCount)} تراکنش و ${toPersianDigits(trCount)} انتقال دارد؛`
    : txCount > 0
      ? `این حساب تاکنون ${toPersianDigits(txCount)} تراکنش دارد؛`
      : `این حساب در ${toPersianDigits(trCount)} انتقال شرکت دارد؛`;

  return (
    <div className="page-stack">
      <div className="page-actions-row">
        <div className="balance-banner">
          <span className="balance-banner-icon"><Icon name="wallet" size={22} /></span>
          <div><span>موجودی کل حساب‌ها</span><strong>{formatAmount(Number(total), settings)} {currencyLabel(settings)}</strong></div>
          <div className="balance-banner-meta">{toPersianDigits(accounts.filter((a) => !a.archived).length)} حساب فعال</div>
        </div>
        <button className="btn btn-primary" onClick={() => openModal({ kind: 'account' })}><Icon name="plus" size={18} />حساب جدید</button>
      </div>

      {accounts.length === 0 ? (
        <div className="empty-card">
          <div className="empty-illustration"><Icon name="wallet" size={34} /></div>
          <h2>هنوز حسابی ایجاد نکرده‌اید</h2>
          <p>برای ثبت تراکنش و پیگیری موجودی، ابتدا باید یک حساب (بانکی، نقدی یا پس‌انداز) ایجاد کنید.</p>
          <button className="btn btn-primary" onClick={() => openModal({ kind: 'account' })}><Icon name="plus" size={17} />ایجاد حساب</button>
        </div>
      ) : (
        <div className="account-grid">
          {accounts.map((a) => (
            <article className={`account-card ${a.archived ? 'archived' : ''}`} key={a.id}>
              <div className="account-card-top">
                <span className={`account-icon ${a.type}`}><Icon name={a.type === 'bank' ? 'bank' : a.type === 'cash' ? 'cash' : 'savings'} size={22} /></span>
                <div className="account-title">
                  <h3>{a.name}</h3>
                  <span>{ACCOUNT_TYPE_LABEL[a.type]}</span>
                </div>
                {a.archived && <span className="badge badge-archived">بایگانی</span>}
              </div>
              <div className="account-balance">
                <span>موجودی فعلی</span>
                <strong className={(a.balance ?? 0) < 0 ? 'negative' : ''}>{formatAmount(a.balance ?? 0, settings)} <small>{currencyLabel(settings)}</small></strong>
              </div>
              <div className="account-meta">
                <span>موجودی اولیه: {formatAmount(a.initial_balance, settings)}</span>
                <span>ایجاد: {formatDate(a.created_at)}</span>
              </div>
              {a.description && <p className="account-description">{a.description}</p>}
              <div className="account-actions">
                <button className="link-button" onClick={() => navigate('transactions', { accountId: a.id })}>تراکنش‌ها <Icon name="chevronLeft" size={15} /></button>
                <div className="row-actions">
                  <button className="icon-button" title="ویرایش" onClick={() => openModal({ kind: 'account', id: a.id })}><Icon name="edit" size={16} /></button>
                  <button className="icon-button" title={a.archived ? 'فعال کردن' : 'بایگانی'} onClick={() => toggleArchive(a)}><Icon name="archive" size={16} /></button>
                  <button className="icon-button danger" title={(a.transaction_count ?? 0) + (a.transfer_count ?? 0) > 0 ? 'حذف حساب و تمام تراکنش‌ها و انتقال‌های آن' : 'حذف'} onClick={() => setConfirm(a)}><Icon name="trash" size={16} /></button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog open={confirm !== null} title="حذف حساب"
        message={
          <>
            آیا مطمئن هستید که می‌خواهید حساب «<bdi>{confirm?.name}</bdi>» را حذف کنید؟
            {used && (
              <> {usage} با حذف حساب، همه آن‌ها نیز حذف می‌شوند و قابل بازگشت نیستند.</>
            )}
            {trCount > 0 && ' موجودی حساب‌های دیگری که در این انتقال‌ها شرکت کرده‌اند نیز تغییر خواهد کرد.'}
            {used && ' برای نگه‌داشتن تاریخچه می‌توانید به‌جای حذف، حساب را بایگانی کنید.'}
          </>
        }
        confirmLabel="حذف حساب" danger busy={busy} onConfirm={doDelete} onClose={() => setConfirm(null)} />
    </div>
  );
}
