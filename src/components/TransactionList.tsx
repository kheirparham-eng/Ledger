import type { AppSettings, Transaction, Transfer } from '../../shared/types';
import { formatAmount, formatDate, currencyLabel } from '../lib/format';
import { Icon } from './Icon';

type Settings = Partial<AppSettings> | null | undefined;

export function TransactionList({ rows, settings, onEdit, onDelete, compact = false }: {
  rows: Transaction[]; settings?: Settings; onEdit?: (id: number) => void; onDelete?: (id: number) => void; compact?: boolean;
}) {
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th>تراکنش</th>
            <th>حساب</th>
            <th>تاریخ</th>
            <th className="num">مبلغ ({currencyLabel(settings)})</th>
            {(onEdit || onDelete) && <th className="actions-col">عملیات</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td>
                <div className="tx-cell">
                  <span className={`tx-icon ${t.type}`}><Icon name={t.type === 'income' ? 'arrowDown' : 'arrowUp'} size={16} /></span>
                  <div>
                    <strong>{t.category_name || 'دسته‌بندی حذف‌شده'}</strong>
                    {!compact && t.note && <small>{t.note}</small>}
                  </div>
                </div>
              </td>
              <td><span className="muted">{t.account_name || '—'}</span></td>
              <td><span className="muted">{formatDate(t.date)}</span></td>
              <td className={`num amount ${t.type === 'income' ? 'positive' : 'negative'}`}>
                {t.type === 'income' ? '+' : '−'}{formatAmount(t.amount, settings)}
              </td>
              {(onEdit || onDelete) && (
                <td className="actions-col">
                  <div className="row-actions">
                    {onEdit && <button className="icon-button" title="ویرایش" onClick={() => onEdit(t.id)}><Icon name="edit" size={16} /></button>}
                    {onDelete && <button className="icon-button danger" title="حذف" onClick={() => onDelete(t.id)}><Icon name="trash" size={16} /></button>}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TransferList({ rows, settings, onEdit, onDelete }: {
  rows: Transfer[]; settings?: Settings; onEdit?: (id: number) => void; onDelete?: (id: number) => void;
}) {
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th>حساب مبدأ</th>
            <th>حساب مقصد</th>
            <th>تاریخ</th>
            <th className="num">مبلغ ({currencyLabel(settings)})</th>
            {(onEdit || onDelete) && <th className="actions-col">عملیات</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td><strong>{t.from_account_name || '—'}</strong></td>
              <td><strong>{t.to_account_name || '—'}</strong></td>
              <td><span className="muted">{formatDate(t.date)}</span></td>
              <td className="num"><span className="transfer-amount"><Icon name="transfer" size={14} />{formatAmount(t.amount, settings)}</span></td>
              {(onEdit || onDelete) && (
                <td className="actions-col">
                  <div className="row-actions">
                    {onEdit && <button className="icon-button" title="ویرایش" onClick={() => onEdit(t.id)}><Icon name="edit" size={16} /></button>}
                    {onDelete && <button className="icon-button danger" title="حذف" onClick={() => onDelete(t.id)}><Icon name="trash" size={16} /></button>}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
