import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddonManifest } from '@harnesys/sdk';
import type { AppConfig } from '../../../../config.schema.ts';
import {
  FakeClock,
  InMemoryOrgAddons,
  NullLogger,
} from '../../../application/addons/addons.fakes.ts';
import { ContributionRegistry } from '../../../domain/addons/contribution-registry.ts';
import type { FamilyModule } from '../../../domain/addons/family-module.ts';
import {
  type InstanceSnapshot,
  InstanceSupervisorPort,
} from '../../../domain/addons/ports/instance-supervisor.port.ts';
import { HostFsLayoutAdapter } from '../../fs-layout/host-fs-layout.adapter.ts';
import { teardownOrgSqlite } from '../../org-sqlite/org-sqlite-session.ts';
import { InstanceRegistry } from '../supervisor/instance-registry.ts';
import { AddonInstanceSupervisor } from '../supervisor/instance-supervisor.ts';
import { SupervisorSettings } from '../supervisor/supervisor.config.ts';
import { SupervisorHooks, SupervisorTimers } from '../supervisor/supervisor-deps.ts';
import { AddonDbAccessAdapter } from './addon-db-access.adapter.ts';
import { AddonsLifecycleService } from './addons-lifecycle.service.ts';

class RecordingTimers extends SupervisorTimers {
  private nextId = 1;
  readonly active = new Map<number, () => void>();

  override setTimeout(fn: () => void, _ms: number): unknown {
    const id = this.nextId++;
    this.active.set(id, fn);
    return id;
  }

  override clearTimeout(handle: unknown): void {
    this.active.delete(handle as number);
  }
}

function makeSupervisorHarness() {
  const registry = new InstanceRegistry();
  const timers = new RecordingTimers();
  const supervisor = new AddonInstanceSupervisor(
    new NullLogger(),
    registry,
    new FakeClock(),
    timers,
    new SupervisorSettings(),
    {} as SupervisorHooks,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    new InMemoryOrgAddons(),
    {} as never,
    {} as never,
    { publish: () => {}, subscribe: () => ({ close: () => {} }) } as never,
    {} as never,
    {} as never,
  );
  return { supervisor, registry, timers };
}

describe('AddonInstanceSupervisor stopOrg & stopAll', () => {
  test('stopOrg stops only matching org runtimes, clears its timers, and prunes InstanceRegistry', async () => {
    const { supervisor, registry, timers } = makeSupervisorHarness();
    const shutdownCalls: Array<{ id: string; reason: string }> = [];

    const makeFakeRuntime = (id: string) => ({
      isStopped: false,
      inFlightCalls: 0,
      shutdown: async (reason: string) => {
        shutdownCalls.push({ id, reason });
      },
    });

    const runtimes = Reflect.get(supervisor, 'runtimes') as Map<
      string,
      ReturnType<typeof makeFakeRuntime>
    >;
    const restarts = Reflect.get(supervisor, 'restarts') as {
      resetIdleTimer(orgId: string, addonId: string): void;
    };

    registry.ensure('org-a', 'acme.one', '1.0.0');
    registry.ensure('org-a', 'acme.two', '1.0.0');
    registry.ensure('org-b', 'acme.one', '1.0.0');
    runtimes.set('org-a/acme.one', makeFakeRuntime('org-a/acme.one'));
    runtimes.set('org-a/acme.two', makeFakeRuntime('org-a/acme.two'));
    runtimes.set('org-b/acme.one', makeFakeRuntime('org-b/acme.one'));
    restarts.resetIdleTimer('org-a', 'acme.one');
    restarts.resetIdleTimer('org-a', 'acme.two');
    restarts.resetIdleTimer('org-b', 'acme.one');
    expect(timers.active.size).toBe(3);

    await supervisor.stopOrg('org-a', 'org_teardown');

    expect(shutdownCalls).toEqual([
      { id: 'org-a/acme.one', reason: 'org_teardown' },
      { id: 'org-a/acme.two', reason: 'org_teardown' },
    ]);
    expect(registry.get('org-a', 'acme.one')).toBeUndefined();
    expect(registry.get('org-a', 'acme.two')).toBeUndefined();
    expect(registry.get('org-b', 'acme.one')).toBeDefined();
    expect(runtimes.has('org-b/acme.one')).toBe(true);
    expect(timers.active.size).toBe(1);

    await supervisor.stopAll('host_shutdown');
    expect(shutdownCalls).toHaveLength(3);
    expect(shutdownCalls[2]).toEqual({ id: 'org-b/acme.one', reason: 'host_shutdown' });
    expect(registry.all()).toEqual([]);
    expect(timers.active.size).toBe(0);
  });
});

describe('AddonsLifecycleService org teardown and shutdown ordering', () => {
  test('registers org teardown hook that deactivates contributions, stops org runtimes, and closes org addon DBs', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-addons-lifecycle-'));
    try {
      const layout = new HostFsLayoutAdapter({ harnesys: { home } } as AppConfig);
      const events: string[] = [];

      const dummyFamily: FamilyModule<Record<string, unknown>> = {
        family: 'route',
        versions: [1],
        handlers: [],
        permissions: [],
        schema: () => ({ safeParse: (v: unknown) => ({ success: true, data: v }) }) as never,
        register: (owner) => ({
          dispose: () => {
            events.push(`dispose:${owner.orgId}/${owner.addonId}`);
          },
        }),
      };
      const registry = new ContributionRegistry([dummyFamily]);
      const manifest: AddonManifest = {
        id: 'acme.demo',
        version: '1.0.0',
        platform: 1,
        title: 'Demo',
        description: 'Demo',
        runtime: { entry: './dist/index.js', profile: 'trusted' },
        activation: 'lazy',
        permissions: [],
        connections: [],
        contributions: [{ id: 'r1', family: 'route', descriptor: {} }],
      };
      registry.activate({ orgId: 'org-1', addonId: 'acme.demo', version: '1.0.0' }, manifest);
      registry.activate({ orgId: 'org-2', addonId: 'acme.demo', version: '1.0.0' }, manifest);

      const supervisor = new (class extends InstanceSupervisorPort {
        override async ensureRunning(): Promise<InstanceSnapshot> {
          throw new Error('unused');
        }
        override async stop() {}
        override async stopOrg(orgId: string, reason?: string) {
          events.push(`stopOrg:${orgId}:${reason ?? ''}`);
        }
        override async stopAll(reason?: string) {
          events.push(`stopAll:${reason ?? ''}`);
        }
        override async restart(): Promise<InstanceSnapshot> {
          throw new Error('unused');
        }
        override snapshot() {
          return null;
        }
        override mirrorHealth() {}
      })();

      const databases = new AddonDbAccessAdapter(layout);
      const origCloseOrg = databases.closeOrg.bind(databases);
      databases.closeOrg = (orgId: string) => {
        events.push(`closeOrg:${orgId}`);
        origCloseOrg(orgId);
      };
      const origCloseAll = databases.closeAll.bind(databases);
      databases.closeAll = () => {
        events.push('closeAll');
        origCloseAll();
      };

      const lifecycle = new AddonsLifecycleService(
        { bind: () => {} } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        { setSink: () => {} } as never,
        {} as never,
        {
          syncOrgs: async () => {},
          removeOrg: (orgId: string) => events.push(`removeOrgEvents:${orgId}`),
          stop: () => events.push('eventsStop'),
        } as never,
        { start: () => {}, stop: () => events.push('reconcilerStop') } as never,
        { start: async () => {}, stop: async () => events.push('jobsStop') } as never,
        supervisor,
        databases,
        layout,
        new InMemoryOrgAddons(),
        { find: () => undefined } as never,
        registry,
        new NullLogger(),
      );

      await lifecycle.onModuleInit();
      await teardownOrgSqlite(layout, 'org-1');

      expect(registry.isActive({ orgId: 'org-1', addonId: 'acme.demo', version: '1.0.0' })).toBe(
        false,
      );
      expect(registry.isActive({ orgId: 'org-2', addonId: 'acme.demo', version: '1.0.0' })).toBe(
        true,
      );
      expect(events.slice(0, 4)).toEqual([
        'dispose:org-1/acme.demo',
        'removeOrgEvents:org-1',
        'stopOrg:org-1:org_teardown',
        'closeOrg:org-1',
      ]);

      events.length = 0;
      await lifecycle.onModuleDestroy();
      expect(events).toEqual([
        'reconcilerStop',
        'jobsStop',
        'eventsStop',
        'stopAll:host_shutdown',
        'closeAll',
      ]);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
