import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { initLedger, executeOperation } from './shared/db';
import type { OperationName } from './shared/types';

/**
 * Dev-only HTTP bridge. It runs the exact same database service as Electron,
 * which lets the interface be developed and tested in a normal browser.
 * Production builds never include or use this bridge.
 */
function ledgerDevApi(): Plugin {
  return {
    name: 'ledger-dev-api',
    configureServer(server) {
      const dbFile = path.join(process.env.APPDATA || path.join(os.homedir(), '.ledger'), 'ledger-dev', 'ledger.sqlite');
      const wasm = path.resolve(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
      let ready = initLedger(dbFile, wasm);

      server.middlewares.use('/__ledger_api', async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          await ready;
          if (typeof body.operation !== 'string') throw new Error('عملیات نامعتبر است.');
          if (body.operation === 'data.selectBackup') {
            const backupDir = path.join(path.dirname(dbFile), 'backups');
            const files = fs.existsSync(backupDir)
              ? fs.readdirSync(backupDir).filter((f) => f.endsWith('.sqlite')).sort().reverse()
              : [];
            if (!files.length) throw new Error('هیچ فایل پشتیبانی یافت نشد. ابتدا یک پشتیبان تهیه کنید.');
            body.payload = { path: path.join(backupDir, files[0]) };
          }
          const data = await executeOperation(body.operation as OperationName, body.payload ?? {});
          res.end(JSON.stringify({ ok: true, data }));
        } catch (error: any) {
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: false, error: { message: error?.message || 'خطا', code: error?.code } }));
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), ledgerDevApi()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});
