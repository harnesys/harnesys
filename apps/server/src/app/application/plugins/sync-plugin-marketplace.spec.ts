import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CatalogEntry } from 'harnesys/plugins-catalog';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PluginValidationException } from '../../domain/plugin/plugin.error.ts';
import {
  PluginRegistriesPort,
  type PluginRegistryRecord,
} from '../../domain/plugin/plugin-registries.port.ts';
import type { DnsLookupFn, EgressFetchImpl } from '../../infra/http/egress-guard.ts';
import {
  fetchMarketplaceJson,
  SyncPluginMarketplaceUseCase,
} from './sync-plugin-marketplace.use-case.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('sync-plugin-marketplace egress & size hardening', () => {
  test('blocks private, loopback, metadata, and plain-http marketplace.json URLs', async () => {
    let fetchCalled = false;
    const fetchImpl: EgressFetchImpl = async () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    };

    const blockedUrls = [
      'http://example.com/marketplace.json',
      'https://127.0.0.1/marketplace.json',
      'https://localhost/marketplace.json',
      'https://169.254.169.254/latest/meta-data/marketplace.json',
      'https://10.0.0.1/marketplace.json',
      'https://[::1]/marketplace.json',
      'https://[::ffff:127.0.0.1]/marketplace.json',
    ];

    for (const url of blockedUrls) {
      await expect(fetchMarketplaceJson(url, { fetchImpl })).rejects.toBeInstanceOf(
        PluginValidationException,
      );
    }
    expect(fetchCalled).toBe(false);
  });

  test('blocks public hostname resolving to private/loopback IP via DNS', async () => {
    let fetchCalled = false;
    const privateLookup: DnsLookupFn = async () => [{ address: '169.254.169.254' }];
    const fetchImpl: EgressFetchImpl = async () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    };

    await expect(
      fetchMarketplaceJson('https://evil.example.com/marketplace.json', {
        lookup: privateLookup,
        fetchImpl,
      }),
    ).rejects.toThrow(/marketplace URL blocked/);
    expect(fetchCalled).toBe(false);
  });

  test('blocks redirect from public HTTPS URL to loopback/private IP', async () => {
    const publicLookup: DnsLookupFn = async () => [{ address: '93.184.216.34' }];
    const fetchImpl: EgressFetchImpl = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://127.0.0.1/marketplace.json' },
      });

    await expect(
      fetchMarketplaceJson('https://cdn.example.com/marketplace.json', {
        lookup: publicLookup,
        fetchImpl,
      }),
    ).rejects.toThrow(/marketplace URL blocked/);
  });

  test('blocks oversized marketplace.json responses via streaming cap', async () => {
    const publicLookup: DnsLookupFn = async () => [{ address: '93.184.216.34' }];
    const oversizedBody = 'x'.repeat(2048);
    const fetchImpl: EgressFetchImpl = async () =>
      new Response(oversizedBody, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    await expect(
      fetchMarketplaceJson('https://cdn.example.com/marketplace.json', {
        lookup: publicLookup,
        fetchImpl,
        maxBytes: 256,
      }),
    ).rejects.toThrow(/exceeds maximum size/);
  });

  test('SyncPluginMarketplaceUseCase syncs valid public HTTPS marketplace.json and blocks private ones', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-sync-mp-'));
    dirs.push(home);
    const layout = createLayout(home);

    const record: PluginRegistryRecord = {
      id: 'acme-catalog',
      name: 'acme-catalog',
      kind: 'claude-marketplace',
      source: 'https://cdn.example.com/marketplace.json',
      path: layout.marketplaceInstallPath('acme-catalog'),
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const store = new InMemoryRegistries([record]);
    const useCase = new SyncPluginMarketplaceUseCase(store, layout);

    const publicLookup: DnsLookupFn = async () => [{ address: '93.184.216.34' }];
    const validPayload = JSON.stringify({
      name: 'Acme Marketplace',
      plugins: [
        {
          name: 'hello',
          source: { source: 'github', repo: 'acme/hello' },
        },
      ],
    });
    const fetchImpl: EgressFetchImpl = async () =>
      new Response(validPayload, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    const synced = await useCase.execute('acme-catalog', {
      lookup: publicLookup,
      fetchImpl,
    });
    expect(synced.name).toBe('Acme Marketplace');
    expect(synced.lastError).toBeUndefined();
    expect(existsSync(join(record.path, 'marketplace.json'))).toBe(true);

    // Private URL registry must fail before creating files
    const evilRecord: PluginRegistryRecord = {
      id: 'evil-ssrf',
      name: 'evil-ssrf',
      kind: 'claude-marketplace',
      source: 'https://127.0.0.1/marketplace.json',
      path: layout.marketplaceInstallPath('evil-ssrf'),
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    await store.upsert(evilRecord);
    await expect(useCase.execute('evil-ssrf', { fetchImpl })).rejects.toBeInstanceOf(
      PluginValidationException,
    );
    expect(existsSync(join(evilRecord.path, 'marketplace.json'))).toBe(false);
  });
});

class InMemoryRegistries extends PluginRegistriesPort {
  private readonly records = new Map<string, PluginRegistryRecord>();
  private readonly catalog = new Map<string, CatalogEntry[]>();

  constructor(initial: PluginRegistryRecord[]) {
    super();
    for (const r of initial) {
      this.records.set(r.id, r);
    }
  }

  override async list(): Promise<PluginRegistryRecord[]> {
    return [...this.records.values()];
  }

  override async findById(id: string): Promise<PluginRegistryRecord | undefined> {
    return this.records.get(id);
  }

  override async findByName(name: string): Promise<PluginRegistryRecord | undefined> {
    return [...this.records.values()].find((r) => r.name === name);
  }

  override async upsert(record: PluginRegistryRecord): Promise<PluginRegistryRecord> {
    this.records.set(record.id, record);
    return record;
  }

  override async delete(id: string): Promise<void> {
    this.records.delete(id);
    this.catalog.delete(id);
  }

  override async replaceCatalog(registryId: string, entries: CatalogEntry[]): Promise<void> {
    this.catalog.set(registryId, entries);
  }

  override async listCatalog(): Promise<CatalogEntry[]> {
    return [...this.catalog.values()].flat();
  }

  override async findCatalogEntry(
    registryId: string,
    pluginName: string,
  ): Promise<CatalogEntry | undefined> {
    return this.catalog.get(registryId)?.find((e) => e.pluginName === pluginName);
  }
}

function createLayout(home: string): HostFsLayoutPort {
  return {
    home: () => home,
    marketplacesDir: () => join(home, 'marketplaces'),
    marketplaceInstallPath: (registryId: string) => join(home, 'marketplaces', registryId),
    ensureMarketplacesDir: () => {
      const dir = join(home, 'marketplaces');
      mkdirSync(dir, { recursive: true });
      return dir;
    },
  } as HostFsLayoutPort;
}
