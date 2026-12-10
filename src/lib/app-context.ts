import { createContext, useContext } from 'react';
import type { AppSettings, TxType } from '../../shared/types';

export type ModalState =
  | { kind: 'transaction'; id?: number; presetType?: TxType }
  | { kind: 'transfer'; id?: number }
  | { kind: 'account'; id?: number }
  | { kind: 'category'; id?: number; presetType?: TxType }
  | { kind: 'budget'; id?: number; month?: string }
  | { kind: 'goal'; id?: number }
  | null;

export interface AppContextValue {
  settings: AppSettings | null;
  refreshSettings: () => Promise<void>;
  dataVersion: number;
  bump: () => void;
  toast: (message: string, kind?: 'success' | 'error' | 'info') => void;
  openModal: (modal: ModalState) => void;
  closeModal: () => void;
  navigate: (page: 'dashboard' | 'transactions' | 'accounts' | 'categories' | 'reports' | 'settings', options?: { type?: TxType; accountId?: number }) => void;
  txFocus: { type?: TxType; accountId?: number } | null;
}

export const AppContext = createContext<AppContextValue>(null as unknown as AppContextValue);
export const useApp = () => useContext(AppContext);
