/**
 * Test entry point that works on every Node version and every shell.
 *
 * `tsx --test tests/*.test.ts` relies on someone expanding the glob: bash does
 * it, cmd.exe and PowerShell do not, and Node itself only learned glob support
 * for `--test` in v21 (on Node 20 CI this failed with
 * "Could not find 'tests\*.test.ts'"). Enumerating the files here removes that
 * whole class of environment-dependent breakage, and picks up new test files
 * automatically.
 */
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const testsDir = join(root, 'tests');

const files = readdirSync(testsDir)
  .filter((name) => name.endsWith('.test.ts'))
  .sort()
  .map((name) => join('tests', name));

if (files.length === 0) {
  console.error('No test files found in tests/');
  process.exit(1);
}

const tsx = join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const result = spawnSync(process.execPath, [tsx, '--test', ...files], {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true,
});

process.exit(result.status ?? 1);
