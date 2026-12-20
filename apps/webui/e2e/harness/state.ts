import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type E2ePorts, resolveE2ePorts } from './ports.ts';

export interface E2eState {
  apiUrl: string;
  uiUrl: string;
  apiPort: number;
  uiPort: number;
  tempRoot: string;
  home: string;
  serverLog: string;
  webuiLog: string;
  serverPid: number;
  webuiPid: number;
  owner: {
    login: string;
    name: string;
    password: string;
  };
  orgId: string;
  orgName: string;
  accessToken: string;
  refreshToken: string;
}

export function e2eStateFile(ports: E2ePorts = resolveE2ePorts()): string {
  return join(tmpdir(), `harnesys-e2e-state-${ports.apiPort}-${ports.uiPort}.json`);
}

export function readE2eState(ports: E2ePorts = resolveE2ePorts()): E2eState {
  const path = e2eStateFile(ports);
  if (!existsSync(path)) {
    throw new Error(
      `E2E state file ${path} is missing; run Playwright through apps/webui/e2e/playwright.config.ts so global setup starts the isolated stack`,
    );
  }
  return JSON.parse(readFileSync(path, 'utf8')) as E2eState;
}

export async function waitForHttp(
  url: string,
  options: { timeoutMs?: number; intervalMs?: number; isAlive?: () => boolean; logs?: () => string } = {},
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 60_000;
  const intervalMs = options.intervalMs ?? 200;
  const startedAt = Date.now();
  let lastError = '';
  while (Date.now() - startedAt < timeoutMs) {
    if (options.isAlive !== undefined && !options.isAlive()) {
      throw new Error(
        `process exited while waiting for ${url}${options.logs === undefined ? '' : `\n${options.logs()}`}`,
      );
    }
    try {
      const response = await fetch(url, { redirect: 'manual' });
      if (response.status >= 200 && response.status < 500) {
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolveSleep) => setTimeout(resolveSleep, intervalMs));
  }
  throw new Error(
    `timed out after ${timeoutMs}ms waiting for ${url} (${lastError})${options.logs === undefined ? '' : `\n${options.logs()}`}`,
  );
}
