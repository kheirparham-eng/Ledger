import { useEffect, useState } from 'react';
import type { Category, TxType } from '../../shared/types';
import { useApp } from '../lib/app-context';
import { api, errorMessage } from '../lib/api';
import { toPersianDigits } from '../lib/format';
import { Icon } from '../components/Icon';
import { ConfirmDialog, Modal } from '../components/Modal';
import { Select } from '../components/Fields';

export function CategoriesPage() {
  const { dataVersion, bump, toast, openModal } = useApp();
  const [type, setType] = useState<TxType>('expense');
  const [categories, setCategories] = useState<Category[]>([]);
  const [confirm, setConfirm] = useState<Category | null>(null);
  const [reassign, setReassign] = useState<Category | null>(null);
  const [target, setTarget] = useState<number | ''>('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api<Category[]>('categories.list')
      .then((r) => { if (alive) setCategories(r); })
      .catch((e) => toast(errorMessage(e), 'error'));
    return () => { alive = false; };
  }, [dataVersion, toast]);

  const list = categories.filter((c) => c.type === type);

  const deleteCategory = async (category: Category, reassignTo?: number) => {
    setBusy(true); setError('');
    try {
      const result = await api<{ reassigned: number }>('categories.delete', { id: category.id, reassign_to: reassignTo });
      toast(result.reassigned ? `دسته‌بندی حذف شد و ${toPersianDigits(result.reassigned)} تراکنش منتقل شد.` : 'دسته‌بندی حذف شد.');
      setConfirm(null); setReassign(null); bump();
    } catch (e: any) {
      if (e?.code === 'CATEGORY_IN_USE' && !reassignTo) {
        setConfirm(null); setReassign(category); setTarget('');
      } else toast(errorMessage(e), 'error');
    } finally { setBusy(false); }
  };

  const doReassign = () => {
    if (!target || !reassign) { setError('لطفاً دسته‌بندی جایگزین را انتخاب کنید.'); return; }
    void deleteCategory(reassign, Number(target));
  };

  return (
    <div className="page-stack">
      <div className="page-actions-row">
        <div className="segmented inline">
          <button className={type === 'expense' ? 'active' : ''} onClick={() => setType('expense')}>هزینه‌ها</button>
          <button className={type === 'income' ? 'active' : ''} onClick={() => setType('income')}>درآمدها</button>
        </div>
        <button className="btn btn-primary" onClick={() => openModal({ kind: 'category', presetType: type })}>
          <Icon name="plus" size={18} />دسته‌بندی جدید
        </button>
      </div>

      <section className="card table-card">
        <div className="card-head padded">
          <div><h2>دسته‌بندی‌های {type === 'expense' ? 'هزینه' : 'درآمد'}</h2>
            <p>{toPersianDigits(list.length)} دسته‌بندی موجود</p></div>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>نام دسته‌بندی</th><th>تعداد تراکنش‌ها</th><th>نوع</th><th className="actions-col">عملیات</th></tr></thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id}>
                  <td><div className="tx-cell"><span className="category-dot" style={{ background: c.color }} />
                    <div><strong>{c.name}</strong>{c.is_default && <small>پیش‌فرض</small>}</div></div></td>
                  <td><span className="muted">{toPersianDigits(c.usage_count ?? 0)}</span></td>
                  <td><span className={`tag ${c.type}`}>{c.type === 'income' ? 'درآمد' : 'هزینه'}</span></td>
                  <td className="actions-col"><div className="row-actions">
                    <button className="icon-button" title="ویرایش" onClick={() => openModal({ kind: 'category', id: c.id })}><Icon name="edit" size={16} /></button>
                    <button className="icon-button danger" title="حذف" onClick={() => setConfirm(c)}><Icon name="trash" size={16} /></button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog open={confirm !== null} title="حذف دسته‌بندی"
        message={<>آیا مطمئن هستید که دسته‌بندی «{confirm?.name}» حذف شود؟ اگر تراکنش‌هایی از آن استفاده کنند، از شما خواسته می‌شود دسته‌بندی جایگزینی انتخاب کنید.</>}
        confirmLabel="حذف" danger busy={busy} onConfirm={() => confirm && void deleteCategory(confirm)} onClose={() => setConfirm(null)} />

      <Modal open={reassign !== null} onClose={() => setReassign(null)} title="انتقال تراکنش‌ها قبل از حذف"
        subtitle={`دسته‌بندی «${reassign?.name ?? ''}» در تراکنش‌ها استفاده شده است.`} width={460}
        footer={<>
          <button className="btn btn-ghost" onClick={() => setReassign(null)} disabled={busy}>انصراف</button>
          <button className="btn btn-danger" onClick={doReassign} disabled={busy}>{busy ? 'در حال پردازش…' : 'منتقل و حذف کن'}</button>
        </>}>
        <p className="modal-note">تراکنش‌های موجود به دسته‌بندی انتخاب‌شده منتقل می‌شوند. مبلغ و تاریخ آن‌ها تغییری نمی‌کند.</p>
        <div className="filter-field"><span>دسته‌بندی جایگزین</span>
          <Select value={target} onChange={setTarget} placeholder="انتخاب کنید"
            options={categories.filter((c) => c.type === reassign?.type && c.id !== reassign?.id).map((c) => ({ value: c.id, label: c.name }))} />
        </div>
        {error && <div className="form-error"><Icon name="alert" size={16} />{error}</div>}
      </Modal>
    </div>
  );
}
