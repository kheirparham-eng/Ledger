import { useEffect, useState } from 'react';
import type { Account, Category, MonthlyBudget, MonthlyBudgetInput, SavingsGoal, SavingsGoalInput, Transaction, Transfer, TxType } from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import { ACCOUNT_TYPES, TYPE_LABEL } from '../lib/constants';
import { PERSIAN_MONTHS, parseTomanToRial, rialToTomanInput, todayIso } from '../lib/format';
import { DatePicker, Field, MoneyInput, Select, TextArea, TextInput } from './Fields';
import { Icon } from './Icon';
import { Modal } from './Modal';

interface FormProps {
  open: boolean;
  id?: number;
  onClose: () => void;
  onSaved: (message: string) => void;
}

function useLookups(open: boolean) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void Promise.all([api<Account[]>('accounts.list'), api<Category[]>('categories.list')])
      .then(([a, c]) => { if (alive) { setAccounts(a); setCategories(c); } })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [open]);
  return { accounts, categories };
}

function ErrorLine({ error }: { error: string }) {
  return error ? <div className="form-error"><Icon name="alert" size={16} />{error}</div> : null;
}

export function TransactionFormModal({ open, id, onClose, onSaved, presetType }: FormProps & { presetType?: TxType }) {
  const { accounts, categories } = useLookups(open);
  const [type, setType] = useState<TxType>('expense');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState<number | ''>('');
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError('');
    setType(presetType ?? 'expense');
    setAmount(''); setNote(''); setDate(todayIso());
    setAccountId(''); setCategoryId('');
    if (id) {
      void api<Transaction>('transactions.get', { id }).then((t) => {
        if (!alive) return;
        setType(t.type); setAmount(rialToTomanInput(t.amount));
        setAccountId(t.account_id); setCategoryId(t.category_id);
        setDate(t.date); setNote(t.note);
      }).catch((e) => { if (alive) setError(errorMessage(e)); });
    } else {
      void api<Account[]>('accounts.list').then((a) => {
        if (!alive) return;
        const first = a.find((x) => !x.archived);
        if (first) setAccountId(first.id);
      }).catch(() => undefined);
    }
    return () => { alive = false; };
  }, [open, id, presetType]);

  const visibleCategories = categories.filter((c) => c.type === type);
  useEffect(() => {
    if (visibleCategories.length && !visibleCategories.some((c) => c.id === categoryId)) {
      setCategoryId(visibleCategories[0].id);
    }
  }, [categories, type, categoryId]);

  const submit = async () => {
    setError('');
    try {
      const rial = parseTomanToRial(amount);
      if (!accountId) throw new Error('لطفاً حساب را انتخاب کنید.');
      if (!categoryId) throw new Error('لطفاً دسته‌بندی را انتخاب کنید.');
      if (!date) throw new Error('لطفاً تاریخ را انتخاب کنید.');
      setBusy(true);
      const payload = { type, amount: rial, account_id: Number(accountId), category_id: Number(categoryId), date, note };
      if (id) await api('transactions.update', { ...payload, id });
      else await api('transactions.create', payload);
      onSaved(id ? 'تراکنش ویرایش شد.' : 'تراکنش جدید ثبت شد.');
      onClose();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={id ? 'ویرایش تراکنش' : 'تراکنش جدید'}
      subtitle="مبالغ را به تومان وارد کنید." width={560}
      footer={<>
        <button className="btn btn-ghost" onClick={onClose} disabled={busy}>انصراف</button>
        <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? 'در حال ذخیره…' : id ? 'ذخیره تغییرات' : 'ثبت تراکنش'}</button>
      </>}>
      <div className="segmented" role="group" aria-label="نوع تراکنش">
        {(['expense', 'income'] as TxType[]).map((t) => (
          <button key={t} type="button" className={type === t ? 'active' : ''} onClick={() => { setType(t); setCategoryId(''); }}>
            <Icon name={t === 'income' ? 'arrowDown' : 'arrowUp'} size={16} />{TYPE_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="form-grid">
        <Field label="مبلغ" required>
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label="حساب" required>
          <Select value={accountId} onChange={setAccountId} placeholder="انتخاب حساب"
            options={accounts.filter((a) => !a.archived || a.id === accountId).map((a) => ({ value: a.id, label: a.name }))} />
        </Field>
        <Field label="دسته‌بندی" required>
          <Select value={categoryId} onChange={setCategoryId} placeholder="انتخاب دسته"
            options={visibleCategories.map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="تاریخ" required>
          <DatePicker value={date} onChange={setDate} />
        </Field>
      </div>
      <Field label="توضیحات (اختیاری)">
        <TextArea value={note} onChange={setNote} placeholder="توضیح کوتاه درباره تراکنش…" rows={2} />
      </Field>
      <ErrorLine error={error} />
    </Modal>
  );
}

export function TransferFormModal({ open, id, onClose, onSaved }: FormProps) {
  const { accounts } = useLookups(open);
  const [fromId, setFromId] = useState<number | ''>('');
  const [toId, setToId] = useState<number | ''>('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError(''); setAmount(''); setNote(''); setDate(todayIso()); setFromId(''); setToId('');
    if (id) {
      void api<Transfer>('transfers.get', { id }).then((t) => {
        if (!alive) return;
        setFromId(t.from_account_id); setToId(t.to_account_id);
        setAmount(rialToTomanInput(t.amount)); setDate(t.date); setNote(t.note);
      }).catch((e) => { if (alive) setError(errorMessage(e)); });
    } else {
      void api<Account[]>('accounts.list').then((a) => {
        if (!alive) return;
        const active = a.filter((x) => !x.archived);
        if (active[0]) setFromId(active[0].id);
        if (active[1]) setToId(active[1].id);
      }).catch(() => undefined);
    }
    return () => { alive = false; };
  }, [open, id]);

  const submit = async () => {
    setError('');
    try {
      const rial = parseTomanToRial(amount);
      if (!fromId || !toId) throw new Error('لطفاً حساب مبدأ و مقصد را انتخاب کنید.');
      if (!date) throw new Error('لطفاً تاریخ را انتخاب کنید.');
      setBusy(true);
      const payload = { amount: rial, from_account_id: Number(fromId), to_account_id: Number(toId), date, note };
      if (id) await api('transfers.update', { ...payload, id });
      else await api('transfers.create', payload);
      onSaved(id ? 'انتقال ویرایش شد.' : 'انتقال ثبت شد.');
      onClose();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };

  const accountOptions = accounts.filter((a) => !a.archived || a.id === fromId || a.id === toId).map((a) => ({ value: a.id, label: a.name }));

  return (
    <Modal open={open} onClose={onClose} title={id ? 'ویرایش انتقال' : 'انتقال بین حساب‌ها'}
      subtitle="انتقال موجودی، درآمد یا هزینه محسوب نمی‌شود." width={560}
      footer={<>
        <button className="btn btn-ghost" onClick={onClose} disabled={busy}>انصراف</button>
        <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? 'در حال ذخیره…' : id ? 'ذخیره تغییرات' : 'ثبت انتقال'}</button>
      </>}>
      <div className="transfer-flow">
        <Field label="از حساب" required><Select value={fromId} onChange={setFromId} options={accountOptions} placeholder="انتخاب حساب" /></Field>
        <span className="flow-arrow"><Icon name="arrowDown" size={18} /></span>
        <Field label="به حساب" required><Select value={toId} onChange={setToId} options={accountOptions} placeholder="انتخاب حساب" /></Field>
      </div>
      <div className="form-grid">
        <Field label="مبلغ" required><MoneyInput value={amount} onChange={setAmount} /></Field>
        <Field label="تاریخ" required><DatePicker value={date} onChange={setDate} /></Field>
      </div>
      <Field label="توضیحات (اختیاری)"><TextArea value={note} onChange={setNote} rows={2} placeholder="مثلاً: انتقال به حساب پس‌انداز" /></Field>
      <ErrorLine error={error} />
    </Modal>
  );
}

export function AccountFormModal({ open, id, onClose, onSaved }: FormProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<Account['type']>('bank');
  const [balance, setBalance] = useState('0');
  const [description, setDescription] = useState('');
  const [createdAt, setCreatedAt] = useState(todayIso());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError(''); setName(''); setType('bank'); setBalance('0'); setDescription(''); setCreatedAt(todayIso());
    if (id) {
      void api<Account[]>('accounts.list').then((list) => {
        if (!alive) return;
        const a = list.find((x) => x.id === id);
        if (!a) return;
        setName(a.name); setType(a.type); setBalance(rialToTomanInput(a.initial_balance));
        setDescription(a.description); setCreatedAt(a.created_at);
      }).catch((e) => { if (alive) setError(errorMessage(e)); });
    }
    return () => { alive = false; };
  }, [open, id]);

  const submit = async () => {
    setError('');
    try {
      if (!name.trim()) throw new Error('لطفاً نام حساب را وارد کنید.');
      const initial = balance.trim() === '' ? 0 : parseTomanToRial(balance, true);
      setBusy(true);
      const payload = { name, type, initial_balance: initial, description, created_at: createdAt };
      if (id) await api('accounts.update', { ...payload, id });
      else await api('accounts.create', payload);
      onSaved(id ? 'حساب ویرایش شد.' : 'حساب جدید ایجاد شد.');
      onClose();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={id ? 'ویرایش حساب' : 'حساب جدید'} width={560}
      subtitle="موجودی اولیه را به تومان وارد کنید."
      footer={<>
        <button className="btn btn-ghost" onClick={onClose} disabled={busy}>انصراف</button>
        <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? 'در حال ذخیره…' : id ? 'ذخیره تغییرات' : 'ایجاد حساب'}</button>
      </>}>
      <Field label="نام حساب" required><TextInput value={name} onChange={setName} placeholder="مثلاً: حساب جاری بانک ملی" autoFocus /></Field>
      <div className="field"><span className="field-label">نوع حساب</span>
        <div className="type-cards">
          {ACCOUNT_TYPES.map((t) => (
            <button type="button" key={t.value} className={`type-card ${type === t.value ? 'active' : ''}`} onClick={() => setType(t.value)}>
              <Icon name={t.icon} size={22} />
              <strong>{t.label}</strong>
              <small>{t.hint}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="form-grid">
        <Field label="موجودی اولیه"><MoneyInput value={balance} onChange={setBalance} placeholder="۰" /></Field>
        <Field label="تاریخ ایجاد"><DatePicker value={createdAt} onChange={setCreatedAt} /></Field>
      </div>
      <Field label="توضیحات (اختیاری)"><TextArea value={description} onChange={setDescription} rows={2} /></Field>
      <ErrorLine error={error} />
    </Modal>
  );
}

const COLORS = ['#2a9d8f', '#3d8bfd', '#f4a261', '#9b5de5', '#ef476f', '#d4a017', '#457b9d', '#e07a5f', '#8d99ae'];

export function CategoryFormModal({ open, id, presetType, onClose, onSaved }: FormProps & { presetType?: TxType }) {
  const [name, setName] = useState('');
  const [type, setType] = useState<TxType>('expense');
  const [color, setColor] = useState(COLORS[0]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError(''); setName(''); setType(presetType ?? 'expense'); setColor(COLORS[0]);
    if (id) {
      void api<Category[]>('categories.list').then((list) => {
        if (!alive) return;
        const c = list.find((x) => x.id === id);
        if (!c) return;
        setName(c.name); setType(c.type); setColor(c.color);
      }).catch((e) => { if (alive) setError(errorMessage(e)); });
    }
    return () => { alive = false; };
  }, [open, id, presetType]);

  const submit = async () => {
    setError('');
    try {
      if (!name.trim()) throw new Error('لطفاً نام دسته‌بندی را وارد کنید.');
      setBusy(true);
      const payload = { name, type, color };
      if (id) await api('categories.update', { ...payload, id });
      else await api('categories.create', payload);
      onSaved(id ? 'دسته‌بندی ویرایش شد.' : 'دسته‌بندی جدید ایجاد شد.');
      onClose();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={id ? 'ویرایش دسته‌بندی' : 'دسته‌بندی جدید'} width={480}
      footer={<>
        <button className="btn btn-ghost" onClick={onClose} disabled={busy}>انصراف</button>
        <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? 'در حال ذخیره…' : 'ذخیره'}</button>
      </>}>
      <Field label="نام دسته‌بندی" required><TextInput value={name} onChange={setName} placeholder="مثلاً: خوراک" autoFocus /></Field>
      <div className="segmented">
        {(['expense', 'income'] as TxType[]).map((t) => (
          <button key={t} type="button" className={type === t ? 'active' : ''} onClick={() => setType(t)}>
            <Icon name={t === 'income' ? 'arrowDown' : 'arrowUp'} size={16} />{TYPE_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="field"><span className="field-label">رنگ</span>
        <div className="color-picker">
          {COLORS.map((c) => <button type="button" key={c} aria-label={`رنگ ${c}`}
            className={`color-dot ${color === c ? 'active' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />)}
        </div>
      </div>
      <ErrorLine error={error} />
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* monthly budget form                                                 */
/* ------------------------------------------------------------------ */

export function BudgetFormModal({ open, id, onClose, onSaved }: FormProps & { month?: string }) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [amount, setAmount] = useState('');
  const [month, setMonth] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError(''); setAmount(''); setCategoryId(''); setMonth(month ?? '');
    void api<Category[]>('categories.list', { type: 'expense' })
      .then((c) => { if (alive) setCategories(c); })
      .catch(() => undefined);
    if (id) {
      void api<MonthlyBudget[]>('budgets.list').then((bs) => {
        if (!alive) return;
        const b = bs.find((x) => x.id === id);
        if (!b) return;
        setCategoryId(b.category_id); setAmount(rialToTomanInput(b.amount)); setMonth(b.month);
      }).catch((e) => { if (alive) setError(errorMessage(e)); });
    }
    return () => { alive = false; };
  }, [open, id, month]);

  const submit = async () => {
    setError('');
    try {
      const rial = parseTomanToRial(amount);
      if (!categoryId) throw new Error('لطفاً دسته‌بندی را انتخاب کنید.');
      if (!month) throw new Error('لطفاً ماه را انتخاب کنید.');
      setBusy(true);
      const payload: MonthlyBudgetInput = { category_id: Number(categoryId), month, amount: rial };
      if (id) await api('budgets.update', { ...payload, id });
      else await api('budgets.create', payload);
      onSaved(id ? 'بودجه به‌روزرسانی شد.' : 'بودجه جدید تعریف شد.');
      onClose();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };

  const monthLabel = month ? `${PERSIAN_MONTHS[Number(month.split('-')[1]) - 1]} ${month.split('-')[0]}` : '';

  return (
    <Modal open={open} onClose={onClose} title={id ? 'ویرایش بودجه ماهانه' : 'تعریف بودجه ماهانه'}
      width={520}
      footer={<>
        <button className="btn btn-ghost" onClick={onClose} disabled={busy}>انصراف</button>
        <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? 'در حال ذخیره…' : id ? 'ذخیره تغییرات' : 'ثبت بودجه'}</button>
      </>}>
      <div className="form-grid">
        <Field label="دسته‌بندی" required>
          <Select value={categoryId} onChange={setCategoryId} placeholder="انتخاب دسته"
            options={categories.map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="ماه" required>
          <div className="select-wrap">
            <input className="input select" value={month} readOnly onFocus={() => setMonth(todayIso().slice(0, 7))}
              placeholder="مثلاً ۱۴۰۵/۰۱" />
          </div>
          <span className="field-hint">فرمت: سال/ماه (شمسی)</span>
        </Field>
        <Field label="مبلغ (تومان)" required>
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
      </div>
      {monthLabel && <div className="modal-note">بودجه برای «{monthLabel}»</div>}
      <ErrorLine error={error} />
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* savings goal form                                                   */
/* ------------------------------------------------------------------ */

export function SavingsGoalFormModal({ open, id, onClose, onSaved }: FormProps) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [current, setCurrent] = useState('0');
  const [accountId, setAccountId] = useState<number | ''>('');
  const [targetDate, setTargetDate] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError(''); setName(''); setTarget(''); setCurrent('0'); setAccountId(''); setTargetDate('');
    void api<Account[]>('accounts.list')
      .then((a) => { if (alive) setAccounts(a); })
      .catch(() => undefined);
    if (id) {
      void api<SavingsGoal[]>('goals.list', { include_archived: true })
        .then((gs) => {
          if (!alive) return;
          const g = gs.find((x) => x.id === id);
          if (!g) return;
          setName(g.name); setTarget(rialToTomanInput(g.target_amount));
          setCurrent(rialToTomanInput(g.current_amount));
          setAccountId(g.account_id ?? ''); setTargetDate(g.target_date ?? '');
        }).catch((e) => { if (alive) setError(errorMessage(e)); });
    }
    return () => { alive = false; };
  }, [open, id]);

  const submit = async () => {
    setError('');
    try {
      if (!name.trim()) throw new Error('لطفاً نام هدف را وارد کنید.');
      const targetRial = parseTomanToRial(target);
      const currentRial = parseTomanToRial(current, true);
      if (currentRial > targetRial) throw new Error('مبلغ فعلی نمی‌تواند بیش از هدف باشد.');
      setBusy(true);
      const payload: SavingsGoalInput = {
        name, target_amount: targetRial, current_amount: currentRial,
        account_id: accountId ? Number(accountId) : undefined,
        target_date: targetDate || undefined,
      };
      if (id) await api('goals.update', { ...payload, id });
      else await api('goals.create', payload);
      onSaved(id ? 'هدف به‌روزرسانی شد.' : 'هدف پس‌انداز جدید تعریف شد.');
      onClose();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };

  const accountOptions = accounts.filter((a) => !a.archived).map((a) => ({ value: a.id, label: a.name }));

  return (
    <Modal open={open} onClose={onClose} title={id ? 'ویرایش هدف پس‌انداز' : 'تعریف هدف پس‌انداز'}
      width={520}
      footer={<>
        <button className="btn btn-ghost" onClick={onClose} disabled={busy}>انصراف</button>
        <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? 'در حال ذخیره…' : id ? 'ذخیره تغییرات' : 'ثبت هدف'}</button>
      </>}>
      <Field label="نام هدف" required><TextInput value={name} onChange={setName} placeholder="مثلاً: خرید ماشین" autoFocus /></Field>
      <div className="form-grid">
        <Field label="مبلغ هدف (تومان)" required><MoneyInput value={target} onChange={setTarget} /></Field>
        <Field label="مبلغ فعلی (تومان)"><MoneyInput value={current} onChange={setCurrent} placeholder="۰" /></Field>
      </div>
      <div className="form-grid">
        <Field label="حساب مرتبط"><Select value={accountId} onChange={setAccountId} placeholder="انتخاب حساب"
            options={accountOptions} /></Field>
        <Field label="تاریخ هدف"><DatePicker value={targetDate} onChange={setTargetDate} placeholder="اختیاری" /></Field>
      </div>
      <ErrorLine error={error} />
    </Modal>
  );
}