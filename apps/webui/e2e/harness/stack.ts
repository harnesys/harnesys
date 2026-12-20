import { spawn, type ChildProcess } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { apiUrlOf, resolveE2ePorts, uiUrlOf } from './ports.ts';
import { e2eStateFile, type E2eState, waitForHttp } from './state.ts';

const OWNER_LOGIN = 'owner';
const OWNER_NAME = 'E2E Owner';
const OWNER_PASSWORD = 'e2e-owner-password';

function repoRootOf(e2eDir: string): string {
  return resolve(e2eDir, '../../..');
}

function tailOf(path: string, maxChars = 4000): string {
  if (!existsSync(path)) {
    return '';
  }
  const text = readFileSync(path, 'utf8');
  return text.length <= maxChars ? text : text.slice(-maxChars);
}

type Environment = Record<string, string | undefined>;
type Signal = 'SIGTERM' | 'SIGKILL';

function spawnDetached(
  command: string,
  args: readonly string[],
  options: { cwd: string; env: Environment; logPath: string },
): ChildProcess {
  const fd = openSync(options.logPath, 'a');
  try {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', fd, fd],
      detached: true,
    });
    child.unref();
    return child;
  } finally {
    closeSync(fd);
  }
}

function findViteBin(repoRoot: string): string {
  const candidates = [
    join(repoRoot, 'node_modules/vite/bin/vite.js'),
    join(repoRoot, 'apps/webui/node_modules/vite/bin/vite.js'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `vite is not installed (checked ${candidates.join(', ')}); run bun install before Playwright E2E`,
  );
}

function waitForExit(child: ChildProcess, ms: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(true);
  }
  return new Promise((resolveWait) => {
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      resolveWait(false);
    }, ms);
    const onExit = (): void => {
      clearTimeout(timer);
      resolveWait(true);
    };
    child.once('exit', onExit);
  });
}

function signalChild(child: ChildProcess | undefined, signal: Signal): void {
  if (!child?.pid) {
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // already gone
    }
  }
}

export async function startIsolatedStack(e2eDir: string): Promise<E2eState> {
  const repoRoot = repoRootOf(e2eDir);
  const ports = resolveE2ePorts();
  const apiUrl = apiUrlOf(ports);
  const uiUrl = uiUrlOf(ports);
  const tempRoot = mkdtempSync(join(tmpdir(), 'harnesys-e2e-'));
  const home = join(tempRoot, 'home');
  const addonsDir = join(tempRoot, 'add-ons');
  mkdirSync(home, { recursive: true });
  mkdirSync(addonsDir, { recursive: true });
  const serverLog = join(tempRoot, 'server.log');
  const webuiLog = join(tempRoot, 'webui.log');

  const serverEnv: Environment = {
    ...process.env,
    HARNESYS_HOME: home,
    HARNESYS_ADDONS_DIR: addonsDir,
    HARNESYS_BUNDLED_ASSETS: join(repoRoot, 'apps/server/assets'),
    SERVER_HOST: '127.0.0.1',
    SERVER_PORT: String(ports.apiPort),
    STORAGE: 'sqlite',
    DATABASE_URL: '',
    OWNER_LOGIN,
    OWNER_NAME,
    OWNER_PASSWORD,
    NODE_ENV: 'test',
  };
  const server = spawnDetached(process.env.BUN_BIN ?? 'bun', ['src/main.ts'], {
    cwd: join(repoRoot, 'apps/server'),
    env: serverEnv,
    logPath: serverLog,
  });

  try {
    await waitForHttp(`${apiUrl}/health/live`, {
      isAlive: () => server.exitCode === null,
      logs: () => `server log:\n${tailOf(serverLog)}`,
    });

    const viteBin = findViteBin(repoRoot);
    const webuiEnv: Environment = {
      ...process.env,
      SERVER_PORT: String(ports.apiPort),
      VITE_DEV_SERVER_PORT: String(ports.uiPort),
    };
    const webui = spawnDetached(process.env.BUN_BIN ?? 'bun', [viteBin, '--host', '127.0.0.1', '--strictPort'], {
      cwd: join(repoRoot, 'apps/webui'),
      env: webuiEnv,
      logPath: webuiLog,
    });

    try {
      await waitForHttp(`${uiUrl}/`, {
        isAlive: () => webui.exitCode === null,
        logs: () => `webui log:\n${tailOf(webuiLog)}`,
      });
      await waitForHttp(`${uiUrl}/api/session/owner/status`, {
        isAlive: () => webui.exitCode === null,
        logs: () => `webui log:\n${tailOf(webuiLog)}`,
      });

      const loginResponse = await fetch(`${apiUrl}/api/session/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ login: OWNER_LOGIN, password: OWNER_PASSWORD }),
      });
      const loginText = await loginResponse.text();
      if (!loginResponse.ok) {
        throw new Error(
          `E2E owner login failed with ${loginResponse.status}: ${loginText}\nserver log:\n${tailOf(serverLog)}`,
        );
      }
      const tokens = JSON.parse(loginText) as { accessToken: string; refreshToken: string };
      if (!tokens.accessToken || !tokens.refreshToken) {
        throw new Error(`E2E owner login response is missing tokens: ${loginText}`);
      }
      const orgResponse = await fetch(`${apiUrl}/api/orgs`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${tokens.accessToken}`,
        },
        body: JSON.stringify({ name: 'E2E Org' }),
      });
      const orgText = await orgResponse.text();
      if (!orgResponse.ok) {
        throw new Error(`E2E org creation failed with ${orgResponse.status}: ${orgText}`);
      }
      const org = JSON.parse(orgText) as { orgId: string; name: string };

      return {
        apiUrl,
        uiUrl,
        apiPort: ports.apiPort,
        uiPort: ports.uiPort,
        tempRoot,
        home,
        serverLog,
        webuiLog,
        serverPid: server.pid ?? 0,
        webuiPid: webui.pid ?? 0,
        owner: { login: OWNER_LOGIN, name: OWNER_NAME, password: OWNER_PASSWORD },
        orgId: org.orgId,
        orgName: org.name,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      };
    } catch (error) {
      signalChild(webui, 'SIGTERM');
      await waitForExit(webui, 2000);
      signalChild(webui, 'SIGKILL');
      throw error;
    }
  } catch (error) {
    signalChild(server, 'SIGTERM');
    await waitForExit(server, 2000);
    signalChild(server, 'SIGKILL');
    rmSync(tempRoot, { recursive: true, force: true });
    throw error;
  }
}

export async function stopIsolatedStack(ports = resolveE2ePorts()): Promise<void> {
  const statePath = e2eStateFile(ports);
  if (!existsSync(statePath)) {
    return;
  }
  const state = JSON.parse(readFileSync(statePath, 'utf8')) as E2eState;
  for (const pid of [state.webuiPid, state.serverPid]) {
    if (!pid || pid <= 0) {
      continue;
    }
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // already gone
      }
    }
  }
  await new Promise((resolveWait) => setTimeout(resolveWait, 300));
  for (const pid of [state.webuiPid, state.serverPid]) {
    if (!pid || pid <= 0) {
      continue;
    }
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already gone
      }
    }
  }
  rmSync(state.tempRoot, { recursive: true, force: true });
  rmSync(statePath, { force: true });
}

export function writeState(state: E2eState): void {
  writeFileSync(e2eStateFile(), `${JSON.stringify(state, null, 2)}\n`);
}
