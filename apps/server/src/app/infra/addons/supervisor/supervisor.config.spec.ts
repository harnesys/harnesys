import { afterEach, describe, expect, test } from 'bun:test';
import { resolveLaunchPlan } from '../sandbox/launch-policy.ts';
import {
  ADDON_ENV_DATA_DIR,
  ADDON_ENV_ID,
  ADDON_ENV_PLATFORM,
  whitelistedAddonEnv,
} from '../sandbox/sandbox-launcher.port.ts';
import {
  ADDONS_IN_PROCESS_ENV,
  resolveDefaultInProcessEnabled,
  SupervisorSettings,
} from './supervisor.config.ts';

const originalNodeEnv = process.env.NODE_ENV;
const originalInProcess = process.env[ADDONS_IN_PROCESS_ENV];
const originalCanary = process.env.HARNESYS_SECRET_CANARY;
const originalWhich = Bun.which;

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

afterEach(() => {
  restoreEnv('NODE_ENV', originalNodeEnv);
  restoreEnv(ADDONS_IN_PROCESS_ENV, originalInProcess);
  restoreEnv('HARNESYS_SECRET_CANARY', originalCanary);
  Bun.which = originalWhich;
});

describe('SupervisorSettings & resolveDefaultInProcessEnabled', () => {
  test('production with bun in PATH disables in-process mode for built-in add-ons', () => {
    expect(
      resolveDefaultInProcessEnabled({
        nodeEnv: 'production',
        inProcessOverride: '',
        bunAvailable: true,
      }),
    ).toBe(false);

    process.env.NODE_ENV = 'production';
    delete process.env[ADDONS_IN_PROCESS_ENV];
    Bun.which = ((command: string) =>
      command === 'bun' ? '/usr/local/bin/bun' : null) as typeof Bun.which;

    const settings = new SupervisorSettings();
    expect(settings.config.inProcessEnabled).toBe(false);

    const plan = resolveLaunchPlan({
      addonId: 'harnesys.github',
      trust: 'builtin',
      profile: 'trusted',
      osSandboxAvailable: false,
      allowUnsandboxedExternal: false,
      inProcessEnabled: settings.config.inProcessEnabled,
      bunAvailable: true,
    });
    expect(plan.mode).toBe('process');
    expect(plan.launcher).toBe('none');
  });

  test('production without bun in PATH keeps built-in add-ons in-process', () => {
    expect(
      resolveDefaultInProcessEnabled({
        nodeEnv: 'production',
        inProcessOverride: '',
        bunAvailable: false,
      }),
    ).toBe(true);

    process.env.NODE_ENV = 'production';
    delete process.env[ADDONS_IN_PROCESS_ENV];
    Bun.which = (() => null) as typeof Bun.which;

    const settings = new SupervisorSettings();
    expect(settings.config.inProcessEnabled).toBe(true);

    const plan = resolveLaunchPlan({
      addonId: 'harnesys.github',
      trust: 'builtin',
      profile: 'trusted',
      osSandboxAvailable: false,
      allowUnsandboxedExternal: false,
      inProcessEnabled: settings.config.inProcessEnabled,
      bunAvailable: false,
    });
    expect(plan.mode).toBe('in-process');
    expect(plan.launcher).toBe('none');
  });

  test('non-production environments keep built-in add-ons in-process even when bun is in PATH', () => {
    for (const nodeEnv of ['development', 'local', 'test', '']) {
      expect(
        resolveDefaultInProcessEnabled({
          nodeEnv,
          inProcessOverride: '',
          bunAvailable: true,
        }),
      ).toBe(true);
    }

    process.env.NODE_ENV = 'development';
    delete process.env[ADDONS_IN_PROCESS_ENV];
    Bun.which = ((command: string) =>
      command === 'bun' ? '/usr/local/bin/bun' : null) as typeof Bun.which;

    const settings = new SupervisorSettings();
    expect(settings.config.inProcessEnabled).toBe(true);
  });

  test('explicit config override and HARNESYS_ADDONS_IN_PROCESS env override default policy', () => {
    process.env.NODE_ENV = 'production';
    Bun.which = ((command: string) =>
      command === 'bun' ? '/usr/local/bin/bun' : null) as typeof Bun.which;

    process.env[ADDONS_IN_PROCESS_ENV] = 'true';
    expect(new SupervisorSettings().config.inProcessEnabled).toBe(true);
    expect(new SupervisorSettings({ inProcessEnabled: false }).config.inProcessEnabled).toBe(false);

    process.env.NODE_ENV = 'development';
    process.env[ADDONS_IN_PROCESS_ENV] = 'false';
    expect(new SupervisorSettings().config.inProcessEnabled).toBe(false);
    expect(new SupervisorSettings({ inProcessEnabled: true }).config.inProcessEnabled).toBe(true);

    expect(
      resolveDefaultInProcessEnabled({
        nodeEnv: 'production',
        inProcessOverride: '1',
        bunAvailable: true,
      }),
    ).toBe(true);
    expect(
      resolveDefaultInProcessEnabled({
        nodeEnv: 'development',
        inProcessOverride: '0',
        bunAvailable: true,
      }),
    ).toBe(false);
  });

  test('resolveLaunchPlan falls back to in-process for trusted builtin/local if bun is absent', () => {
    const plan = resolveLaunchPlan({
      addonId: 'harnesys.github',
      trust: 'builtin',
      profile: 'trusted',
      osSandboxAvailable: false,
      allowUnsandboxedExternal: false,
      inProcessEnabled: false,
      bunAvailable: false,
    });
    expect(plan.mode).toBe('in-process');
    expect(plan.launcher).toBe('none');
    expect(plan.reason).toContain('bun binary is unavailable');
  });

  test('whitelistedAddonEnv strips host secrets and keeps only minimal addon variables', () => {
    process.env.HARNESYS_SECRET_CANARY = 'top-secret-token';
    const env = whitelistedAddonEnv({
      orgId: 'org-1',
      addonId: 'harnesys.github',
      version: '1.2.0',
      packageRoot: '/opt/addons/harnesys.github',
      command: ['bun', '/opt/addons/harnesys.github/dist/index.js'],
      dataDir: '/data/orgs/org-1/addons/harnesys.github',
      platform: 1,
    });
    expect(env.HARNESYS_SECRET_CANARY).toBeUndefined();
    expect(env[ADDON_ENV_ID]).toBe('harnesys.github');
    expect(env[ADDON_ENV_DATA_DIR]).toBe('/data/orgs/org-1/addons/harnesys.github');
    expect(env[ADDON_ENV_PLATFORM]).toBe('1');
    const allowed = new Set([
      'PATH',
      'TZ',
      'LANG',
      ADDON_ENV_ID,
      ADDON_ENV_DATA_DIR,
      ADDON_ENV_PLATFORM,
    ]);
    for (const key of Object.keys(env)) {
      expect(allowed.has(key)).toBe(true);
    }
  });
});
