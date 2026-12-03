// npm test — bundles tests/*.test.ts with esbuild and runs them with Node's built-in test runner.
// The Supabase client is replaced by a recorder (tests/fakeSupabase.ts), so tests never touch the database.
import { build } from 'esbuild';
import { readdirSync } from 'fs';
import { spawnSync } from 'child_process';
import path from 'path';

const files = readdirSync('tests').filter((f) => f.endsWith('.test.ts'));
await build({
  entryPoints: files.map((f) => `tests/${f}`),
  bundle: true,
  platform: 'node',
  format: 'esm',
  outdir: 'tests/.out',
  outExtension: { '.js': '.mjs' },
  define: { 'import.meta.env': '{}' },
  logLevel: 'warning',
  external: ['exceljs'], // loaded from node_modules (it does not bundle as ESM)
  plugins: [
    {
      name: 'fake-supabase',
      setup(b) {
        b.onResolve({ filter: /lib\/supabase$/ }, () => ({ path: path.resolve('tests/fakeSupabase.ts') }));
      },
    },
  ],
});
const r = spawnSync(process.execPath, ['--test', ...files.map((f) => `tests/.out/${f.replace(/\.ts$/, '.mjs')}`)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
