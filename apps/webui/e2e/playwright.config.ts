import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { resolveE2ePorts, uiUrlOf } from './harness/ports.ts';

const e2eDir = path.dirname(fileURLToPath(import.meta.url));
const ports = resolveE2ePorts();
const workers = Number(process.env.E2E_WORKERS ?? '1');

export default defineConfig({
  testDir: e2eDir,
  testMatch: '**/*.e2e.ts',
  testIgnore: ['**/harness/**'],
  fullyParallel: false,
  workers: Number.isInteger(workers) && workers > 0 ? workers : 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  outputDir: path.join(tmpdir(), `harnesys-e2e-results-${ports.apiPort}-${ports.uiPort}`),
  globalSetup: path.join(e2eDir, 'harness/global-setup.ts'),
  globalTeardown: path.join(e2eDir, 'harness/global-teardown.ts'),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: uiUrlOf(ports),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
});
