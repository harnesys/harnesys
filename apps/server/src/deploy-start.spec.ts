import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO_ROOT = resolve(import.meta.dir, '..', '..', '..');
const START_SCRIPT = join(REPO_ROOT, 'deploy', 'start.sh');

function writeMockBun(binDir: string, scriptBody: string): void {
  const bunPath = join(binDir, 'bun');
  writeFileSync(bunPath, `#!/bin/sh\n${scriptBody}\n`, 'utf8');
  chmodSync(bunPath, 0o755);
}

async function waitForFile(path: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(path)) {
      return;
    }
    await Bun.sleep(20);
  }
  throw new Error(`expected file ${path} to appear within ${timeoutMs}ms`);
}

describe('deploy/start.sh PID-1 supervisor', () => {
  let workDir: string;
  let binDir: string;
  let stateDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), 'harnesys-start-sh-'));
    binDir = join(workDir, 'bin');
    stateDir = join(workDir, 'state');
    mkdirSync(binDir, { recursive: true });
    mkdirSync(stateDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  test('SIGTERM waits for slow-draining host and web children and exits 0', async () => {
    writeMockBun(
      binDir,
      `
case "$1" in
  apps/server/src/main.ts)
    trap 'sleep 0.35; echo host-drained > "${stateDir}/host.drained"; exit 0' TERM
    echo $$ > "${stateDir}/host.ready"
    sleep 30 &
    wait $!
    ;;
  apps/webui/server/index.ts)
    trap 'sleep 0.05; echo web-drained > "${stateDir}/web.drained"; exit 0' TERM
    echo $$ > "${stateDir}/web.ready"
    sleep 30 &
    wait $!
    ;;
  *)
    exit 99
    ;;
esac
`,
    );

    const proc = Bun.spawn(['/bin/sh', START_SCRIPT], {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH ?? '/usr/bin:/bin'}`,
        HARNESYS_WEB_ENABLED: 'true',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    });

    try {
      await waitForFile(join(stateDir, 'host.ready'), 3_000);
      await waitForFile(join(stateDir, 'web.ready'), 3_000);

      proc.kill('SIGTERM');
      await Bun.sleep(80);
      // A duplicate SIGTERM while children drain must not interrupt waiting.
      proc.kill('SIGTERM');

      const exitCode = await Promise.race([
        proc.exited,
        Bun.sleep(5_000).then(() => {
          proc.kill('SIGKILL');
          return -1;
        }),
      ]);

      expect(exitCode).toBe(0);
      expect(existsSync(join(stateDir, 'web.drained'))).toBe(true);
      expect(existsSync(join(stateDir, 'host.drained'))).toBe(true);
    } finally {
      if (proc.exitCode === null) {
        proc.kill('SIGKILL');
        await proc.exited;
      }
    }
  });

  test('unexpected child exit drains the surviving child cleanly before exiting 1', async () => {
    writeMockBun(
      binDir,
      `
case "$1" in
  apps/server/src/main.ts)
    trap 'sleep 0.25; echo host-survivor-drained > "${stateDir}/host.drained"; exit 0' TERM
    echo $$ > "${stateDir}/host.ready"
    sleep 30 &
    wait $!
    ;;
  apps/webui/server/index.ts)
    echo $$ > "${stateDir}/web.ready"
    sleep 0.1
    exit 2
    ;;
  *)
    exit 99
    ;;
esac
`,
    );

    const proc = Bun.spawn(['/bin/sh', START_SCRIPT], {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH ?? '/usr/bin:/bin'}`,
        HARNESYS_WEB_ENABLED: 'true',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    });

    try {
      await waitForFile(join(stateDir, 'host.ready'), 3_000);
      await waitForFile(join(stateDir, 'web.ready'), 3_000);

      const exitCode = await Promise.race([
        proc.exited,
        Bun.sleep(5_000).then(() => {
          proc.kill('SIGKILL');
          return -1;
        }),
      ]);

      expect(exitCode).toBe(1);
      expect(existsSync(join(stateDir, 'host.drained'))).toBe(true);
    } finally {
      if (proc.exitCode === null) {
        proc.kill('SIGKILL');
        await proc.exited;
      }
    }
  });

  test('HARNESYS_WEB_ENABLED=false without OWNER_PASSWORD execs server directly', async () => {
    writeMockBun(
      binDir,
      `
echo "$1" > "${stateDir}/exec.arg"
exit 0
`,
    );

    const env: Record<string, string | undefined> = {
      ...process.env,
      PATH: `${binDir}:${process.env.PATH ?? '/usr/bin:/bin'}`,
      HARNESYS_WEB_ENABLED: 'false',
    };
    delete env.OWNER_PASSWORD;

    const proc = Bun.spawn(['/bin/sh', START_SCRIPT], {
      cwd: REPO_ROOT,
      env,
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const exitCode = await proc.exited;
    expect(exitCode).toBe(0);
    expect(readFileSync(join(stateDir, 'exec.arg'), 'utf8').trim()).toBe('apps/server/src/main.ts');
  });
});
