import { existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');

interface BuildStep {
  readonly label: string;
  readonly command: readonly string[];
}

const STEPS: readonly BuildStep[] = [
  { label: 'compile host', command: ['bun', 'run', 'build:host'] },
  { label: 'compile web', command: ['bun', 'run', 'build:web'] },
  { label: 'compile cli', command: ['bun', 'run', 'build:cli'] },
  { label: 'smoke compiled host', command: ['bun', 'run', 'check:compiled-host'] },
  { label: 'build sdk', command: ['bun', 'run', '--cwd', 'packages/sdk', 'build'] },
  { label: 'build webui client', command: ['bun', 'run', 'build:client'] },
];

const OUTPUTS = ['build/harnesys-host', 'build/harnesys-web', 'build/harnesys', 'apps/webui/dist'];

for (const step of STEPS) {
  process.stdout.write(`build: ${step.label}\n`);
  const result = Bun.spawnSync([...step.command], {
    cwd: root,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
  });
  if (result.exitCode !== 0) {
    process.stderr.write(`build: ${step.label} failed with exit code ${result.exitCode}\n`);
    process.exit(result.exitCode ?? 1);
  }
}

const missing = OUTPUTS.filter((output) => !existsSync(join(root, output)));
if (missing.length > 0) {
  process.stderr.write(`build: missing expected outputs: ${missing.join(', ')}\n`);
  process.exit(1);
}

process.stdout.write(
  `build: host, web and cli binaries, compiled-host smoke, sdk and webui client are OK\n`,
);
