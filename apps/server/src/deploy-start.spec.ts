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
      await waitForFile(join(stateDir, 'host.ready'), 10_000);
      await waitForFile(join(stateDir, 'web.ready'), 10_000);

      proc.kill('SIGTERM');
      await Bun.sleep(80);
      // A duplicate SIGTERM while children drain must not interrupt waiting.
      proc.kill('SIGTERM');

      const exitCode = await Promise.race([
        proc.exited,
        Bun.sleep(10_000).then(() => {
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
  }, 20_000);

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
      await waitForFile(join(stateDir, 'host.ready'), 10_000);
      await waitForFile(join(stateDir, 'web.ready'), 10_000);

      const exitCode = await Promise.race([
        proc.exited,
        Bun.sleep(10_000).then(() => {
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
  }, 20_000);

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

  test('scrubs secret env vars from WEB_PID environment while preserving non-secret vars', async () => {
    writeMockBun(
      binDir,
      `
case "$1" in
  apps/server/src/main.ts)
    trap 'exit 0' TERM
    env > "${stateDir}/host.env"
    echo $$ > "${stateDir}/host.ready"
    sleep 30 &
    wait $!
    ;;
  apps/webui/server/index.ts)
    trap 'exit 0' TERM
    env > "${stateDir}/web.env"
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
        PUBLIC_URL: 'https://harnesys.example.com',
        DATABASE_URL: 'postgres://harnesys:supersecret@postgres:5432/harnesys',
        POSTGRES_PASSWORD: 'pg-secret-password',
        OWNER_PASSWORD: 'owner-secret-password',
        HARNESYS_MASTER_KEY: 'master-key-secret',
        HARNESYS_VAPID_PRIVATE_KEY: 'vapid-private-secret',
        HARNESYS_GITHUB_APP_WEBHOOK_SECRET: 'webhook-secret',
        NPM_TOKEN: 'npm-secret-token',
        TELEGRAM_API_HASH: 'tg-secret-hash',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    });

    try {
      await waitForFile(join(stateDir, 'host.ready'), 10_000);
      await waitForFile(join(stateDir, 'web.ready'), 10_000);

      proc.kill('SIGTERM');
      const exitCode = await Promise.race([
        proc.exited,
        Bun.sleep(10_000).then(() => {
          proc.kill('SIGKILL');
          return -1;
        }),
      ]);
      expect(exitCode).toBe(0);

      const webEnv = readFileSync(join(stateDir, 'web.env'), 'utf8');
      expect(webEnv).toContain('PUBLIC_URL=https://harnesys.example.com');
      for (const secretKey of [
        'DATABASE_URL=',
        'POSTGRES_PASSWORD=',
        'OWNER_PASSWORD=',
        'HARNESYS_MASTER_KEY=',
        'HARNESYS_VAPID_PRIVATE_KEY=',
        'HARNESYS_GITHUB_APP_WEBHOOK_SECRET=',
        'NPM_TOKEN=',
        'TELEGRAM_API_HASH=',
      ]) {
        expect(webEnv).not.toContain(secretKey);
      }

      const hostEnv = readFileSync(join(stateDir, 'host.env'), 'utf8');
      expect(hostEnv).toContain(
        'DATABASE_URL=postgres://harnesys:supersecret@postgres:5432/harnesys',
      );
      expect(hostEnv).toContain('HARNESYS_MASTER_KEY=master-key-secret');
    } finally {
      if (proc.exitCode === null) {
        proc.kill('SIGKILL');
        await proc.exited;
      }
    }
  }, 20_000);
});
