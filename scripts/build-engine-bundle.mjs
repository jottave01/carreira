import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, '..');

const entryPoint = resolve(root, 'src/engine/authoritative/index.ts');
const outfile = resolve(root, 'supabase/functions/_shared/engine.bundle.js');

await esbuild.build({
  entryPoints: [entryPoint],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  target: 'es2022',
  minify: true,
  sourcemap: false,
  logLevel: 'info',
});

const raw = readFileSync(outfile);
const gz = zlib.gzipSync(raw, { level: 9 });
console.log(
  `[engine.bundle.js] raw=${(raw.length / 1024).toFixed(1)} KB (${raw.length} B), gz=${(
    gz.length / 1024
  ).toFixed(1)} KB (${gz.length} B)`
);
