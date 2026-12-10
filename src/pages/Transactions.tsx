import { useEffect, useState } from 'react';
import type { Account, Category, ListResult, Transaction, Transfer, TxType } from '../../shared/types';
import { useApp } from '../lib/app-context';
import { api, errorMessage } from '../lib/api';
import { ACCOUNT_TYPE_LABEL, TYPE_LABEL } from '../lib/constants';
import { toPersianDigits } from '../lib/format';
import { DatePicker, Select } from '../components/Fields';
import { Icon } from '../components/Icon';
import { ConfirmDialog } from '../components/Modal';
import { TransactionList, TransferList } from '../components/TransactionList';

const PAGE_SIZE = 20;

export function TransactionsPage() {
  const { settings, dataVersion, bump, toast, openModal, txFocus } = useApp();
  const [tab, setTab] = useState<'transactions' | 'transfers'>('transactions');
  const [search, setSearch] = useState('');
  const [type, setType] = useState<TxType | ''>('');
  const [accountId, setAccountId] = useState<number | ''>('');
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<Transaction[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [total, setTotal] = useState(0);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirm, setConfirm] = useState<{ kind: 'transaction' | 'transfer'; id: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void Promise.all([api<Account[]>('accounts.list'), api<Category[]>('categories.list')])
      .then(([a, c]) => { setAccounts(a); setCategories(c); });
  }, [dataVersion]);

  useEffect(() => {
    if (!txFocus) return;
    setTab('transactions');
    setAccountId(txFocus.accountId ?? '');
    setType(txFocus.type ?? '');
    setOffset(0);
  }, [txFocus]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    if (tab === 'transactions') {
      api<ListResult<Transaction>>('transactions.list', {
        search, type: type || 'all', account_id: accountId || 'all', category_id: categoryId || 'all',
        from, to, sort, limit: PAGE_SIZE, offset,
      }).then((r) => {
        if (!alive) return;
        setRows(r.rows); setTotal(r.total);
        // Filters/deletions can shrink the result set below the current page.
        // Without this the user is stuck on an empty "page 4 of 1".
        if (r.total === 0) { if (offset !== 0) setOffset(0); }
        else if (offset >= r.total) setOffset((Math.ceil(r.total / PAGE_SIZE) - 1) * PAGE_SIZE);
      })
        .catch((e) => toast(errorMessage(e), 'error'))
        .finally(() => { if (alive) setLoading(false); });
    } else {
      api<ListResult<Transfer>>('transfers.list', { from, to, limit: PAGE_SIZE, offset })
        .then((r) => { if (alive) { setTransfers(r.rows); setTotal(r.total); } })
        .catch((e) => toast(errorMessage(e), 'error'))
        .finally(() => { if (alive) setLoading(false); });
    }
    return () => { alive = false; };
  }, [tab, search, type, accountId, categoryId, from, to, sort, offset, dataVersion, toast]);

  const resetFilters = () => {
    setSearch(''); setType(''); setAccountId(''); setCategoryId(''); setFrom(''); setTo(''); setOffset(0);
  };

  const doDelete = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      await api(confirm.kind === 'transaction' ? 'transactions.delete' : 'transfers.delete', { id: confirm.id });
      toast(confirm.kind === 'transaction' ? 'تراکنش حذف شد.' : 'انتقال حذف شد.');
      setConfirm(null); bump();
    } catch (e) { toast(errorMessage(e), 'error'); }
    finally { setBusy(false); }
  };

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
  const visibleCategories = categories.filter((c) => !type || c.type === type);

  return (
    <div className="page-stack">
      <div className="tabs">
        <button className={tab === 'transactions' ? 'active' : ''} onClick={() => { setTab('transactions'); setOffset(0); }}>
          <Icon name="exchange" size={17} />تراکنش‌ها
        </button>
        <button className={tab === 'transfers' ? 'active' : ''} onClick={() => { setTab('transfers'); setOffset(0); }}>
          <Icon name="transfer" size={17} />انتقال‌ها
        </button>
        <div className="tab-spacer" />
        <span className="record-count">{toPersianDigits(total)} رکورد</span>
      </div>

      <section className="card filter-card">
        <div className="filter-row">
          <div className="search-box">
            <Icon name="search" size={18} />
            <input value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} placeholder="جستجو در توضیحات، حساب یا دسته‌بندی…" />
          </div>
          <div className="filter-field"><span>نوع</span>
            <Select value={type} onChange={(v) => { setType(v as TxType | ''); setOffset(0); }} placeholder="همه"
              options={[{ value: 'income', label: TYPE_LABEL.income }, { value: 'expense', label: TYPE_LABEL.expense }]} />
          </div>
          <div className="filter-field"><span>حساب</span>
            <Select value={accountId} onChange={(v) => { setAccountId(v === '' ? '' : Number(v)); setOffset(0); }} placeholder="همه حساب‌ها"
              options={accounts.map((a) => ({ value: a.id, label: `${a.name} (${ACCOUNT_TYPE_LABEL[a.type]})` }))} />
          </div>
          <div className="filter-field"><span>دسته‌بندی</span>
            <Select value={categoryId} onChange={(v) => { setCategoryId(v === '' ? '' : Number(v)); setOffset(0); }} placeholder="همه"
              options={visibleCategories.map((c) => ({ value: c.id, label: c.name }))} />
          </div>
        </div>
        <div className="filter-row second">
          <div className="filter-field"><span>از تاریخ</span><DatePicker value={from} onChange={(v) => { setFrom(v); setOffset(0); }} placeholder="همه" /></div>
          <div className="filter-field"><span>تا تاریخ</span><DatePicker value={to} onChange={(v) => { setTo(v); setOffset(0); }} placeholder="همه" /></div>
          {tab === 'transactions' && <div className="filter-field"><span>مرتب‌سازی</span>
            <Select value={sort} onChange={(v) => { setSort(v as typeof sort); setOffset(0); }} options={[
              { value: 'date_desc', label: 'جدیدترین تاریخ' }, { value: 'date_asc', label: 'قدیمی‌ترین تاریخ' },
              { value: 'amount_desc', label: 'بیشترین مبلغ' }, { value: 'amount_asc', label: 'کمترین مبلغ' },
            ]} />
          </div>}
          <button className="btn btn-ghost btn-sm reset-btn" onClick={resetFilters}><Icon name="close" size={15} />پاک کردن فیلترها</button>
        </div>
      </section>

      <section className="card table-card">
        {loading ? <div className="loading-state"><span className="spinner" />در حال بارگذاری…</div>
          : tab === 'transactions'
            ? rows.length
              ? <TransactionList rows={rows} settings={settings}
                  onEdit={(id) => openModal({ kind: 'transaction', id })}
                  onDelete={(id) => setConfirm({ kind: 'transaction', id })} />
              : <div className="empty-inline">تراکنشی با این فیلترها یافت نشد.</div>
            : transfers.length
              ? <TransferList rows={transfers} settings={settings}
                  onEdit={(id) => openModal({ kind: 'transfer', id })}
                  onDelete={(id) => setConfirm({ kind: 'transfer', id })} />
              : <div className="empty-inline">انتقالی با این فیلترها یافت نشد.</div>}

        {total > PAGE_SIZE && (
          <div className="pagination">
            <button className="icon-button" disabled={currentPage === 1} onClick={() => setOffset((currentPage - 2) * PAGE_SIZE)}><Icon name="chevronRight" size={17} /></button>
            <span>صفحه {toPersianDigits(currentPage)} از {toPersianDigits(pages)}</span>
            <button className="icon-button" disabled={currentPage >= pages} onClick={() => setOffset(currentPage * PAGE_SIZE)}><Icon name="chevronLeft" size={17} /></button>
          </div>
        )}
      </section>

      <ConfirmDialog open={confirm !== null} title="حذف رکورد"
        message="آیا مطمئن هستید که می‌خواهید این رکورد را حذف کنید؟ موجودی حساب‌ها به‌صورت خودکار به‌روز می‌شود. این عمل قابل بازگشت نیست."
        confirmLabel="حذف رکورد" danger busy={busy} onConfirm={doDelete} onClose={() => setConfirm(null)} />
    </div>
  );
}
