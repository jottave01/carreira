import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, '..');
const projectRef = 'qlitgonwzlaroqvhxjku';

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

console.log('[1/2] Gerando bundle do motor autoritativo (esbuild)...');
const buildRes = spawnSync(npmCmd, ['run', 'build:engine-bundle'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
if (buildRes.status !== 0) {
  process.exit(buildRes.status ?? 1);
}

const functionsToDeploy = [
  'round-runner',
  'match-command',
  'season-rollover',
  'backup',
];

console.log(`[2/2] Fazendo deploy das 4 Edge Functions em ${projectRef}...`);
for (const fn of functionsToDeploy) {
  console.log(`\n-> Deploying ${fn}...`);
  const res = spawnSync(
    npxCmd,
    [
      '--yes',
      'supabase',
      'functions',
      'deploy',
      fn,
      `--remote=${projectRef}`,
      '--no-verify-jwt',
      '--yes',
    ],
    {
      cwd: root,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    }
  );
  if (res.status !== 0) {
    console.error(
      `\nFalha ao fazer deploy de '${fn}'. Se ainda nao fez login na CLI, rode: npx supabase login`
    );
    process.exit(res.status ?? 1);
  }
}

console.log('\nTodas as 4 Edge Functions foram implantadas com sucesso!');
