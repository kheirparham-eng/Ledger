import { app, BrowserWindow, dialog, ipcMain, Menu, shell, session } from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { initLedger, executeOperation, closeLedger } from '../shared/db';
import type { OperationName } from '../shared/types';

const isDev = Boolean(process.env.LEDGER_DEV_URL);
let mainWindow: BrowserWindow | null = null;

// Compiled output lives in dist-electron/electron, so the project root is two levels up.
const appRoot = path.join(__dirname, '..', '..');

/** Local date used in generated file names (UTC would be a day behind). */
function dateStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const CSP = isDev
  ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ws: http://localhost:*"
  : "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'";

function wasmPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'app.asar', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
  }
  return path.join(appRoot, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
}

function dbPath(): string {
  return path.join(app.getPath('userData'), 'ledger.sqlite');
}

function buildMenu() {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'لِجر',
      submenu: [
        { label: 'درباره برنامه', click: () => mainWindow?.webContents.send('ledger:show-about') },
        { type: 'separator' },
        { label: 'خروج', accelerator: 'Alt+F4', role: 'quit' },
      ],
    },
    {
      label: 'ویرایش',
      submenu: [
        { label: 'برش', role: 'cut' },
        { label: 'کپی', role: 'copy' },
        { label: 'چسباندن', role: 'paste' },
        { label: 'انتخاب همه', role: 'selectAll' },
      ],
    },
    {
      label: 'نمایش',
      submenu: [
        { label: 'بارگذاری مجدد', role: 'reload' },
        { label: 'اندازه واقعی', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'تمام صفحه', role: 'togglefullscreen' },
        ...(isDev ? [{ label: 'ابزار توسعه', role: 'toggleDevTools' as const }] : []),
      ],
    },
    {
      label: 'کمک',
      submenu: [
        {
          label: 'راهنما',
          click: () => mainWindow?.webContents.send('ledger:show-help'),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1020,
    minHeight: 640,
    show: false,
    backgroundColor: '#f5f7fa',
    title: 'Ledger — مدیریت مالی شخصی',
    icon: path.join(appRoot, 'assets', 'ledger.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  // Applied in both development and production; `file://` documents also carry
  // an equivalent <meta> CSP in index.html because response headers do not apply.
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [CSP],
      },
    });
  });

  if (isDev && process.env.LEDGER_DEV_URL) {
    await mainWindow.loadURL(process.env.LEDGER_DEV_URL);
  } else {
    await mainWindow.loadFile(path.join(appRoot, 'dist', 'index.html'));
  }
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });
}

async function prepareDialogPayload(operation: string, payload: any): Promise<any> {
  if (operation === 'data.backup') {
    const stamp = dateStamp();
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: 'ذخیره پشتیبان پایگاه داده',
      defaultPath: path.join(app.getPath('documents'), `ledger-backup-${stamp}.sqlite`),
      filters: [{ name: 'پایگاه داده لِجر', extensions: ['sqlite', 'db'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    return { ...payload, path: result.filePath };
  }
  if ((operation === 'data.restore' || operation === 'data.selectBackup') && !(payload && payload.path)) {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'انتخاب فایل پشتیبان',
      properties: ['openFile'],
      filters: [{ name: 'پشتیبان لِجر', extensions: ['sqlite', 'db'] }],
    });
    if (result.canceled || !result.filePaths.length) return { canceled: true };
    return { ...payload, path: result.filePaths[0] };
  }
  if (operation === 'data.exportCsv') {
    const stamp = dateStamp();
    const kind = payload?.kind === 'transfers' ? 'transfers' : payload?.kind === 'accounts' ? 'accounts' : 'transactions';
    const names: Record<string, string> = { transactions: 'تراکنش ها', transfers: 'انتقال ها', accounts: 'حساب ها' };
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: `خروجی ${names[kind]} به CSV`,
      defaultPath: path.join(app.getPath('documents'), `ledger-${kind}-${stamp}.csv`),
      filters: [{ name: 'فایل CSV', extensions: ['csv'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    return { ...payload, kind, path: result.filePath };
  }
  return payload;
}

function reportFatal(error: unknown) {
  const detail = error instanceof Error ? error.stack || error.message : String(error);
  try {
    fs.appendFileSync(path.join(os.tmpdir(), 'ledger-error.log'), `[${new Date().toISOString()}] ${detail}\n`);
  } catch { /* logging must never break the app */ }
  console.error(error);
  const brief = error instanceof Error ? error.message : 'خطای نامشخص';
  if (mainWindow) dialog.showErrorBox('لِجر — خطا', brief);
}

process.on('uncaughtException', reportFatal);
process.on('unhandledRejection', reportFatal);

app.whenReady().then(async () => {
  await initLedger(dbPath(), wasmPath());

  ipcMain.handle('ledger:operation', async (_event, operation: string, payload: any) => {
    try {
      if (typeof operation !== 'string' || operation.length > 80) throw new Error('عملیات نامعتبر است.');
      const finalPayload = await prepareDialogPayload(operation, payload ?? {});
      if (finalPayload?.canceled) return { canceled: true };
      const result = await executeOperation(operation as OperationName, finalPayload);
      return { ok: true, data: result };
    } catch (error: any) {
      return { ok: false, error: { message: error?.message || 'خطای نامشخص رخ داد.', code: error?.code || 'ERROR' } };
    }
  });

  ipcMain.handle('ledger:open-path', async (_event, target: string) => {
    if (typeof target !== 'string' || !fs.existsSync(target)) return { ok: false };
    await shell.showItemInFolder(target);
    return { ok: true };
  });

  ipcMain.handle('ledger:version', () => app.getVersion());

  buildMenu();
  await createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
}).catch(reportFatal);

app.on('window-all-closed', () => {
  closeLedger();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => closeLedger());
