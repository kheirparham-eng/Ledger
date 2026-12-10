import { contextBridge, ipcRenderer } from 'electron';
import type { OperationName } from '../shared/types';

// Every channel and every operation is explicitly whitelisted. The renderer
// never gets Node access and cannot execute arbitrary SQL.
const OPERATIONS: OperationName[] = [
  'health', 'settings.get', 'settings.update',
  'accounts.list', 'accounts.create', 'accounts.update', 'accounts.archive', 'accounts.delete',
  'categories.list', 'categories.create', 'categories.update', 'categories.delete',
  'transactions.list', 'transactions.get', 'transactions.create', 'transactions.update', 'transactions.delete',
  'transfers.list', 'transfers.get', 'transfers.create', 'transfers.update', 'transfers.delete',
  'dashboard.summary', 'reports.summary',
  'networth.trend', 'spending.daily',
  'budgets.list', 'budgets.create', 'budgets.update', 'budgets.delete',
  'goals.list', 'goals.create', 'goals.update', 'goals.delete',
  'data.backup', 'data.selectBackup', 'data.restore', 'data.exportCsv',
];
const allowed = new Set<string>(OPERATIONS);

type IpcResult = { ok: true; data: any } | { ok: false; error: { message: string; code?: string } } | { canceled: true };

const bridge = {
  isElectron: true as const,
  async invoke(operation: string, payload?: unknown): Promise<any> {
    if (!allowed.has(operation)) throw new Error('عملیات نامعتبر است.');
    const result: IpcResult = await ipcRenderer.invoke('ledger:operation', operation, payload ?? {});
    if ('canceled' in result) {
      // The user dismissed a save/open dialog. Surface it as a real error so
      // callers cannot mistake "cancelled" for "saved to undefined".
      const error = new Error('عملیات توسط کاربر لغو شد.') as Error & { code?: string };
      error.code = 'CANCELED';
      throw error;
    }
    if (!result.ok) {
      const error = new Error(result.error.message) as Error & { code?: string };
      error.code = result.error.code;
      throw error;
    }
    return result.data;
  },
  async openPath(target: string): Promise<boolean> {
    const result: any = await ipcRenderer.invoke('ledger:open-path', target);
    return Boolean(result?.ok);
  },
  async version(): Promise<string> {
    return ipcRenderer.invoke('ledger:version');
  },
  onNotification(callback: (kind: 'about' | 'help') => void) {
    ipcRenderer.on('ledger:show-about', () => callback('about'));
    ipcRenderer.on('ledger:show-help', () => callback('help'));
  },
};

contextBridge.exposeInMainWorld('ledgerAPI', bridge);

export type LedgerBridge = typeof bridge;
