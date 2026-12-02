import { describe, expect, test } from 'bun:test';
import type {
  AddonLockFile,
  AddonRescanResult,
  InstalledAddonPackage,
} from '../../domain/addons/ports/addon-package-catalog.port.ts';
import { AddonPackageCatalogPort } from '../../domain/addons/ports/addon-package-catalog.port.ts';
import type { OrgAddonRow } from '../../domain/addons/ports/org-addon-repository.port.ts';
import { HOST_EVENT_CATALOG } from '../../domain/events/host-event-catalog.ts';
import { FakeOrgAddonRepository } from '../addons/families/testing/repo-fakes.ts';
import { EventCatalogAdapter } from './event-catalog.adapter.ts';

const ORG = 'org-1';

class FakePackageCatalog extends AddonPackageCatalogPort {
  rows: InstalledAddonPackage[] = [];

  override listInstalled(): InstalledAddonPackage[] {
    return this.rows;
  }

  override find(id: string): InstalledAddonPackage | undefined {
    return this.rows.find((row) => row.id === id);
  }

  override readLock(): AddonLockFile {
    return { entries: [] };
  }

  override writeLock(): void {}

  override removePackage(): void {}

  override install(): InstalledAddonPackage {
    throw new Error('unused in catalog specs');
  }

  override rescanHomeDir(): AddonRescanResult {
    return { added: [] };
  }
}

function eventPackage(
  id: string,
  contributions: Array<{ id: string; family: string; descriptor: Record<string, unknown> }>,
): InstalledAddonPackage {
  return {
    id,
    version: '1.0.0',
    digest: 'sha256:abc',
    source: 'builtin',
    trust: 'builtin',
    root: `/addons/${id}`,
    installedAt: '2026-01-01T00:00:00.000Z',
    manifest: {
      id,
      version: '1.0.0',
      platform: 1,
      title: id,
      description: id,
      runtime: { entry: 'main.js', profile: 'trusted' },
      activation: 'lazy',
      permissions: [],
      connections: [],
      contributions,
    },
  };
}

function orgRow(addonId: string, enabled: boolean): OrgAddonRow {
  return {
    orgId: ORG,
    addonId,
    version: '1.0.0',
    enabled,
    grantsJson: '[]',
    grantsDigest: 'digest',
    configJson: '{}',
    health: enabled ? 'running' : 'stopped',
    lastError: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function build(addonId: string, enabled: boolean | null): EventCatalogAdapter {
  const packages = new FakePackageCatalog();
  packages.rows = [
    eventPackage(addonId, [
      {
        id: 'missed',
        family: 'event',
        descriptor: {
          domain: 'schedules',
          name: 'missed',
          title: { en: 'Missed schedule', ru: 'Пропущенный план' },
          dedup: { fields: ['instanceId'] },
        },
      },
      { id: 'other', family: 'trigger', descriptor: { events: ['run.*'] } },
      { id: 'bad', family: 'event', descriptor: { domain: 'Schedules', name: 'Oops' } },
    ]),
  ];
  const orgAddons = new FakeOrgAddonRepository();
  if (enabled !== null) {
    void orgAddons.upsert(orgRow(addonId, enabled));
  }
  return new EventCatalogAdapter(packages, orgAddons);
}

describe('EventCatalogAdapter listing', () => {
  test('lists all static platform entries with the platform source', async () => {
    const catalog = build('acme.tools', true);
    const entries = await catalog.list(ORG);
    const platform = entries.filter((entry) => entry.source === 'platform');
    expect(platform).toHaveLength(HOST_EVENT_CATALOG.length);
    expect(platform.map((entry) => entry.name)).toContain('platform:threads:created');
    expect(entries.length).toBe(HOST_EVENT_CATALOG.length + 1);
  });

  test('lists declared add-on events with flattened titles and dedup hints', async () => {
    const catalog = build('acme.tools', true);
    const entry = (await catalog.list(ORG)).find(
      (item) => item.name === 'acme.tools:schedules:missed',
    );
    expect(entry).toBeDefined();
    expect(entry?.title).toBe('Missed schedule');
    expect(entry?.dedup).toEqual({ fields: ['instanceId'] });
    expect(entry?.source).toEqual({ addonId: 'acme.tools', available: true });
  });

  test('declared events of a disabled add-on stay listed as unavailable', async () => {
    const catalog = build('acme.tools', false);
    const entry = (await catalog.list(ORG)).find(
      (item) => item.name === 'acme.tools:schedules:missed',
    );
    expect(entry?.source).toEqual({ addonId: 'acme.tools', available: false });
    expect(catalog.accepts(ORG, 'acme.tools:schedules:missed')).toBe(true);
  });

  test('undeclared or invalid descriptors are never listed', async () => {
    const catalog = build('acme.tools', true);
    const names = (await catalog.list(ORG)).map((entry) => entry.name);
    expect(names).not.toContain('acme.tools:schedules:oops');
    expect(names.filter((name) => name.startsWith('acme.tools:'))).toHaveLength(1);
  });

  test('installed-but-unknown org state means unavailable', async () => {
    const catalog = build('acme.tools', null);
    const entry = (await catalog.list(ORG)).find(
      (item) => item.name === 'acme.tools:schedules:missed',
    );
    expect(entry?.source).toEqual({ addonId: 'acme.tools', available: false });
  });
});

describe('EventCatalogAdapter acceptance', () => {
  test('platform names are accepted, fabricated platform names are not', () => {
    const catalog = build('acme.tools', true);
    expect(catalog.accepts(ORG, 'platform:threads:created')).toBe(true);
    expect(catalog.accepts(ORG, 'platform:runs:nope')).toBe(false);
  });

  test('declared and enabled add-on events are accepted, others are not', () => {
    const catalog = build('acme.tools', true);
    expect(catalog.accepts(ORG, 'acme.tools:schedules:missed')).toBe(true);
    expect(catalog.accepts(ORG, 'acme.tools:schedules:undeclared')).toBe(false);
    expect(catalog.accepts(ORG, 'other.tools:schedules:missed')).toBe(false);
    expect(catalog.accepts(ORG, 'acme.tools.old.dotted')).toBe(false);
  });
});
