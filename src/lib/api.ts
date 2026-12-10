import type { OperationName } from '../../shared/types';

export class CanceledError extends Error {
  constructor() {
    super('عملیات توسط کاربر لغو شد.');
    this.name = 'CanceledError';
  }
}

interface IpcBridge {
  isElectron: true;
  invoke(operation: string, payload?: unknown): Promise<any>;
  openPath(target: string): Promise<boolean>;
  version(): Promise<string>;
  onNotification(cb: (kind: 'about' | 'help') => void): void;
}

declare global {
  interface Window {
    ledgerAPI?: IpcBridge;
  }
}

export const isElectron = typeof window !== 'undefined' && Boolean(window.ledgerAPI?.isElectron);

export async function api<T = any>(operation: OperationName, payload?: unknown): Promise<T> {
  if (isElectron && window.ledgerAPI) {
    try {
      return await window.ledgerAPI.invoke(operation, payload) as T;
    } catch (error: any) {
      // A dismissed save/open dialog must look the same in Electron and dev.
      if (error?.code === 'CANCELED') throw new CanceledError();
      throw error;
    }
  }
  const response = await fetch('/__ledger_api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation, payload: payload ?? {} }),
  });
  const result = await response.json();
  if (result?.canceled) throw new CanceledError();
  if (!result?.ok) {
    const error = new Error(result?.error?.message || 'خطای نامشخص رخ داد.') as Error & { code?: string };
    error.code = result?.error?.code;
    throw error;
  }
  return result.data as T;
}

export async function openPath(path?: string): Promise<boolean> {
  if (!path || !window.ledgerAPI) return false;
  return window.ledgerAPI.openPath(path);
}

export function errorMessage(error: unknown): string {
  if (error instanceof CanceledError) return '';
  if (error instanceof Error) return error.message;
  return 'خطای نامشخص رخ داد.';
}
