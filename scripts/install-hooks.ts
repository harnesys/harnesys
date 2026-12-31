import { chmodSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');

if (!existsSync(join(root, '.git'))) {
  process.exit(0);
}

for (const hook of ['pre-commit', 'commit-msg']) {
  try {
    chmodSync(join(root, '.githooks', hook), 0o755);
  } catch {
    // Missing or read-only hooks are reported by git itself when a hook is triggered.
  }
}

const result = Bun.spawnSync(['git', 'config', 'core.hooksPath', '.githooks'], {
  cwd: root,
  stdout: 'ignore',
  stderr: 'ignore',
});

if (result.exitCode !== 0) {
  process.stderr.write('hooks: could not set core.hooksPath; run `bun run docs:site:hooks`\n');
  process.exit(0);
}

process.stdout.write('hooks: core.hooksPath=.githooks (docs-only pre-commit + commit-msg checks)\n');
