import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { InstalledAddonPackage } from '../../../domain/addons/ports/addon-package-catalog.port.ts';
import type { OrgAddonRow } from '../../../domain/addons/ports/org-addon-repository.port.ts';
import { AddonReconciler } from './reconciler.ts';

class SilentLogger extends Logger {
  override child(): Logger {
    return this;
  }
  override info(): void {}
  override debug(): void {}
  override warn(): void {}
  override error(): void {}
}

function rowOf(orgId: string, addonId: string, version = '1.0.0'): OrgAddonRow {
  return {
    orgId,
    addonId,
    version,
    enabled: true,
    grantsJson: '[]',
    grantsDigest: '',
    configJson: '{}',
    health: 'stopped',
    lastError: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function installedOf(id: string, version: string): InstalledAddonPackage {
  return {
    id,
    version,
    digest: 'd',
    source: 'builtin',
    trust: 'builtin',
    root: `/tmp/${id}/${version}`,
    manifest: { id, version, name: id, contributions: [] } as never,
    installedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('AddonReconciler', () => {
  test('hoists catalog.listInstalled() once per reconcile pass and throttles cleanupFires to once per hour', async () => {
    let nowMs = 1_000_000_000;
    let cleanupCalls = 0;
    let listInstalledCalls = 0;
    const rows = [
      rowOf('org-1', 'harnesys.a', '1.0.0'),
      rowOf('org-2', 'harnesys.a', '1.0.0'),
      rowOf('org-3', 'harnesys.b', '1.0.0'),
    ];
    const installed = [
      installedOf('harnesys.a', '1.0.0'),
      installedOf('harnesys.a', '1.1.0'),
      installedOf('harnesys.b', '1.0.0'),
    ];
    const published: Array<{ orgId: string; topic: string }> = [];

    const reconciler = new AddonReconciler(
      { listAll: async () => rows, updateHealth: async () => {} } as never,
      {
        listInstalled: () => {
          listInstalledCalls += 1;
          return installed;
        },
        find: () => undefined,
      } as never,
      { isActive: () => true, activate: () => {} } as never,
      { snapshot: () => undefined, stop: async () => {}, ensureRunning: async () => {} } as never,
      {
        cleanupFires: async () => {
          cleanupCalls += 1;
          return 0;
        },
      } as never,
      { now: () => nowMs } as never,
      {
        publish: (orgId: string, topic: string) => {
          published.push({ orgId, topic });
        },
      } as never,
      { hasReason: async () => false } as never,
      new SilentLogger(),
    );

    await reconciler.reconcile();
    expect(cleanupCalls).toBe(1);
    expect(listInstalledCalls).toBe(1);
    expect(published).toHaveLength(2);

    // Reconcile again 30s later: cleanupFires is throttled, listInstalled called once.
    nowMs += 30_000;
    await reconciler.reconcile();
    expect(cleanupCalls).toBe(1);
    expect(listInstalledCalls).toBe(2);

    // Reconcile after 1 hour: cleanupFires runs again.
    nowMs += 60 * 60 * 1000;
    await reconciler.reconcile();
    expect(cleanupCalls).toBe(2);
  });

  test('guards against overlapping reconcile() calls', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let listAllCalls = 0;

    const reconciler = new AddonReconciler(
      {
        listAll: async () => {
          listAllCalls += 1;
          await gate;
          return [];
        },
      } as never,
      { listInstalled: () => [] } as never,
      { isActive: () => true } as never,
      { snapshot: () => undefined } as never,
      { cleanupFires: async () => 0 } as never,
      { now: () => 1_000_000 } as never,
      { publish: () => {} } as never,
      { hasReason: async () => false } as never,
      new SilentLogger(),
    );

    const first = reconciler.reconcile();
    const overlapping = reconciler.reconcile();
    await overlapping;
    release();
    await first;
    expect(listAllCalls).toBe(1);
  });
});
