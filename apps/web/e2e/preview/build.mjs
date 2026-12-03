import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
await build({
  entryPoints: [resolve(here, 'preview.ts')],
  bundle: true,
  format: 'iife',
  outfile: resolve(here, 'preview.js'),
  tsconfig: resolve(here, '../../tsconfig.json'),
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
});
console.log('built', resolve(here, 'preview.js'));
