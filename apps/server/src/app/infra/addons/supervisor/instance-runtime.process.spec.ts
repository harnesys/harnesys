import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Logger } from '@harnesys/brix';
import { PROTOCOL_PLATFORM } from '@harnesys/sdk';
import type { AddonAuditPort } from '../../../domain/addons/ports/audit.port.ts';
import type { GrantPolicyPort } from '../../../domain/addons/ports/grant-policy.port.ts';
import type { InstanceState } from '../../../domain/addons/ports/instance-supervisor.port.ts';
import type { ClockPort } from '../../../domain/apps/ports/clock.port.ts';
import { LauncherNoneAdapter } from '../sandbox/launcher-none.adapter.ts';
import { SdkInProcessAddonLoader } from '../transport/sdk-in-process-loader.ts';
import { DefaultTransportFactory } from '../transport/transport-factory.ts';
import { InstanceRuntime } from './instance-runtime.ts';
import type { LaunchTarget } from './launch-target.ts';
import { SupervisorSettings } from './supervisor.config.ts';
import { type SupervisorHooks, SystemSupervisorTimers } from './supervisor-deps.ts';

class SilentLogger extends Logger {
  override child(): Logger {
    return this;
  }

  override info(): void {}
  override debug(): void {}
  override warn(): void {}
  override error(): void {}
}

const REPO_ROOT = resolve(import.meta.dir, '../../../../../../../');
const SCHEDULER_ROOT = join(REPO_ROOT, 'add-ons', 'harnesys.scheduler');
const SCHEDULER_ENTRY = join(SCHEDULER_ROOT, 'src', 'index.ts');

const tempDirs: string[] = [];
const originalCanary = process.env.HARNESYS_HOST_SECRET_CANARY;

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function readProcessRssBytes(pid: number): number | null {
  const out = Bun.spawnSync(['ps', '-o', 'rss=', '-p', String(pid)], {
    stdout: 'pipe',
    stderr: 'ignore',
  });
  if (out.exitCode !== 0) {
    return null;
  }
  const kb = Number.parseInt(new TextDecoder().decode(out.stdout).trim(), 10);
  return Number.isFinite(kb) && kb > 0 ? kb * 1024 : null;
}

function makeRuntime(
  target: LaunchTarget,
  inProcessEnabled: boolean,
): { runtime: InstanceRuntime; states: InstanceState[]; stderr: string[] } {
  const logger = new SilentLogger();
  const states: InstanceState[] = [];
  const stderr: string[] = [];
  const noneLauncher = new LauncherNoneAdapter();
  const transportFactory = new DefaultTransportFactory(new SdkInProcessAddonLoader(logger));
  const hooks: SupervisorHooks = {
    requestHandler: {
      handle: async () => null,
    },
    permissionsProvider: {
      effectivePermissions: async () => [],
      experimentalMethods: () => [],
      deprecations: () => [],
    },
    handlersValidator: {
      validate: () => ({ ok: true, missing: [] }),
    },
    replayHook: {
      replay: async () => undefined,
    },
    reasonsToLive: {
      hasReason: async () => true,
    },
  };
  const clock: ClockPort = { now: () => Date.now() };
  const grantPolicy: GrantPolicyPort = {
    read: () => ({ allowUnsandboxedExternal: false }),
    write: () => undefined,
  };
  const audit: AddonAuditPort = {
    append: () => undefined,
  };

  const runtime = new InstanceRuntime(
    {
      target,
      generation: 1,
      settings: new SupervisorSettings({ inProcessEnabled }),
      clock,
      timers: new SystemSupervisorTimers(),
      osLauncher: noneLauncher,
      noneLauncher,
      transportFactory,
      hooks,
      grantPolicy,
      audit,
      logSink: {
        write: (_orgId, _addonId, line) => stderr.push(line),
      },
    },
    {
      onState: (state) => states.push(state),
      onExit: () => undefined,
    },
    logger,
  );
  return { runtime, states, stderr };
}

afterEach(() => {
  if (originalCanary === undefined) {
    delete process.env.HARNESYS_HOST_SECRET_CANARY;
  } else {
    process.env.HARNESYS_HOST_SECRET_CANARY = originalCanary;
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('InstanceRuntime built-in process mode', () => {
  test('spawns a real built-in add-on in a separate bun process and completes handshake, ping and shutdown', async () => {
    const dataDir = makeTempDir('harnesys-proc-scheduler-');
    const target: LaunchTarget = {
      orgId: 'org-proc-1',
      addonId: 'harnesys.scheduler',
      version: '1.6.0',
      packageRoot: SCHEDULER_ROOT,
      entryPath: SCHEDULER_ENTRY,
      dataDir,
      migrationsDir: null,
      platform: PROTOCOL_PLATFORM,
      trust: 'builtin',
      profile: 'trusted',
    };

    const { runtime, states } = makeRuntime(target, false);
    const startAt = performance.now();
    await runtime.start();
    const startupMs = performance.now() - startAt;

    try {
      expect(runtime.pid).toBeGreaterThan(0);
      expect(states).toContain('starting');
      expect(states).toContain('running');

      const pingResult = await runtime.request('ping', {}, 5_000);
      expect(pingResult).toEqual({});

      const rssBytes = runtime.pid ? readProcessRssBytes(runtime.pid) : null;
      expect(startupMs).toBeLessThan(15_000);
      if (rssBytes !== null) {
        expect(rssBytes).toBeGreaterThan(0);
        expect(rssBytes).toBeLessThan(512 * 1024 * 1024);
      }
    } finally {
      await runtime.shutdown('test');
    }

    expect(runtime.isStopped).toBe(true);
    expect(runtime.pid).toBeUndefined();
    expect(states.at(-1)).toBe('stopped');
  });

  test('runs the same built-in add-on in-process when inProcessEnabled is true', async () => {
    const dataDir = makeTempDir('harnesys-inproc-scheduler-');
    const target: LaunchTarget = {
      orgId: 'org-inproc-1',
      addonId: 'harnesys.scheduler',
      version: '1.6.0',
      packageRoot: SCHEDULER_ROOT,
      entryPath: SCHEDULER_ENTRY,
      dataDir,
      migrationsDir: null,
      platform: PROTOCOL_PLATFORM,
      trust: 'builtin',
      profile: 'trusted',
    };

    const { runtime, states } = makeRuntime(target, true);
    await runtime.start();
    try {
      expect(runtime.pid).toBeUndefined();
      expect(states).toContain('running');
      const pingResult = await runtime.request('ping', {}, 5_000);
      expect(pingResult).toEqual({});
    } finally {
      await runtime.shutdown('test');
    }

    expect(runtime.isStopped).toBe(true);
    expect(states.at(-1)).toBe('stopped');
  });

  test('spawned built-in process receives only sanitized whitelisted env', async () => {
    process.env.HARNESYS_HOST_SECRET_CANARY = 'secret-host-value';
    const pkgDir = makeTempDir('harnesys-env-probe-pkg-');
    const dataDir = makeTempDir('harnesys-env-probe-data-');
    const sdkEntry = join(REPO_ROOT, 'packages', 'sdk', 'src', 'index.ts');
    const probeEntry = join(pkgDir, 'entry.ts');
    writeFileSync(
      probeEntry,
      [
        `import { defineAddon, startAddonProcess } from ${JSON.stringify(sdkEntry)};`,
        'export const addon = defineAddon({',
        '  tools: {',
        '    env: async () => ({',
        '      keys: Object.keys(process.env).sort(),',
        '      canary: process.env.HARNESYS_HOST_SECRET_CANARY ?? null,',
        '      addonId: process.env.HARNESYS_ADDON_ID ?? null,',
        '      dataDir: process.env.HARNESYS_DATA_DIR ?? null,',
        '      platform: process.env.HARNESYS_PLATFORM ?? null,',
        '    }),',
        '  },',
        '});',
        'if (import.meta.main) {',
        '  await startAddonProcess({ definition: addon, addon: { id: "harnesys.env-probe", version: "1.0.0" } });',
        '}',
        '',
      ].join('\n'),
    );

    const target: LaunchTarget = {
      orgId: 'org-env-1',
      addonId: 'harnesys.env-probe',
      version: '1.0.0',
      packageRoot: pkgDir,
      entryPath: probeEntry,
      dataDir,
      migrationsDir: null,
      platform: PROTOCOL_PLATFORM,
      trust: 'builtin',
      profile: 'trusted',
    };

    const { runtime } = makeRuntime(target, false);
    await runtime.start();
    try {
      expect(runtime.pid).toBeGreaterThan(0);
      const response = (await runtime.request(
        'tools.call',
        { pack: 'probe', tool: 'env', input: {} },
        5_000,
      )) as {
        output: {
          keys: string[];
          canary: string | null;
          addonId: string | null;
          dataDir: string | null;
          platform: string | null;
        };
      };

      expect(response.output.canary).toBeNull();
      expect(response.output.addonId).toBe('harnesys.env-probe');
      expect(response.output.dataDir).toBe(dataDir);
      expect(response.output.platform).toBe(String(PROTOCOL_PLATFORM));
      expect(response.output.keys).not.toContain('HARNESYS_HOST_SECRET_CANARY');
      expect(response.output.keys).toContain('HARNESYS_ADDON_ID');
      expect(response.output.keys).toContain('HARNESYS_DATA_DIR');
      expect(response.output.keys).toContain('HARNESYS_PLATFORM');
    } finally {
      await runtime.shutdown('test');
    }
  });
});
