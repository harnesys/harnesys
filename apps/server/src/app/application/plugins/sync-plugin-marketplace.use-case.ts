import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Injectable } from '@harnesys/brix';
import { ResponseTooLargeError, readBoundedBytes } from 'harnesys';
import { findMarketplaceManifest, parseClaudeMarketplace } from 'harnesys/plugins-catalog';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  PluginRegistryNotFoundException,
  PluginValidationException,
} from '../../domain/plugin/plugin.error.ts';
import {
  PluginRegistriesPort,
  type PluginRegistryRecord,
} from '../../domain/plugin/plugin-registries.port.ts';
import {
  checkPublicEgress,
  type DnsLookupFn,
  EgressBlockedError,
  type EgressFetchImpl,
  fetchWithEgress,
} from '../../infra/http/egress-guard.ts';
import {
  clonePlugin,
  isMarketplaceJsonUrl,
  removePluginPath,
  resolveGitSource,
  updatePluginCheckout,
} from '../../infra/plugins/plugin-git.ts';
import { assertPathStrictlyInsideRoot } from '../../infra/plugins/plugin-path-guard.ts';
import { enrichCatalogEntries } from './catalog-compat.ts';

const MARKETPLACE_JSON_TIMEOUT_MS = 30_000;
const MARKETPLACE_JSON_MAX_BYTES = 5 * 1024 * 1024;

export interface MarketplaceFetchOptions {
  lookup?: DnsLookupFn;
  fetchImpl?: EgressFetchImpl;
  maxBytes?: number;
  timeoutMs?: number;
}

@Injectable()
export class SyncPluginMarketplaceUseCase {
  constructor(
    private readonly registries: PluginRegistriesPort,
    private readonly layout: HostFsLayoutPort,
  ) {}

  async execute(
    registryId: string,
    fetchOptions?: MarketplaceFetchOptions,
  ): Promise<PluginRegistryRecord> {
    const current = await this.registries.findById(registryId);
    if (!current) {
      throw new PluginRegistryNotFoundException(registryId);
    }
    try {
      const synced = await syncCheckout(current, this.layout, fetchOptions);
      const location = findMarketplaceManifest(synced.path);
      if (!location) {
        throw new PluginValidationException(
          'marketplace.json not found (.claude-plugin/marketplace.json or marketplace.json)',
        );
      }
      const rawText = await Bun.file(location.manifestPath).text();
      const parsed = parseClaudeMarketplace(JSON.parse(rawText) as unknown, {
        rootHint: location.root,
      });
      const syncedPath = synced.path;
      const enriched = await enrichCatalogEntries(parsed.entries, syncedPath);
      const entries = enriched.map((entry) => ({
        ...entry,
        registryId: current.id,
      }));
      await this.registries.replaceCatalog(current.id, entries);
      const now = new Date().toISOString();
      return await this.registries.upsert({
        ...current,
        name: parsed.name || current.name,
        path: synced.path,
        ...(synced.revision ? { revision: synced.revision } : {}),
        lastSyncAt: now,
        lastError: undefined,
        updatedAt: now,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const now = new Date().toISOString();
      await this.registries.upsert({
        ...current,
        lastError: message,
        updatedAt: now,
      });
      throw err;
    }
  }
}

export async function fetchMarketplaceJson(
  url: string,
  options: MarketplaceFetchOptions = {},
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? MARKETPLACE_JSON_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MARKETPLACE_JSON_MAX_BYTES;
  try {
    const response = await fetchWithEgress(
      url,
      {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      },
      {
        validate: (target) =>
          checkPublicEgress(target, {
            allowHttp: false,
            lookup: options.lookup,
          }),
        fetchImpl: options.fetchImpl,
      },
    );
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`failed to download marketplace.json (${response.status})`);
    }
    const bytes = await readBoundedBytes(response, maxBytes);
    return new TextDecoder().decode(bytes);
  } catch (err) {
    if (err instanceof EgressBlockedError) {
      throw new PluginValidationException(`marketplace URL blocked: ${err.reason}`);
    }
    if (err instanceof ResponseTooLargeError) {
      throw new PluginValidationException(
        `marketplace.json exceeds maximum size (${maxBytes} bytes)`,
      );
    }
    throw err;
  }
}

async function syncCheckout(
  registry: PluginRegistryRecord,
  layout: HostFsLayoutPort,
  fetchOptions?: MarketplaceFetchOptions,
): Promise<{ path: string; revision?: string }> {
  const dest = registry.path || layout.marketplaceInstallPath(registry.id);
  assertPathStrictlyInsideRoot(dest, layout.marketplacesDir(), 'marketplace path');
  if (isMarketplaceJsonUrl(registry.source)) {
    const text = await fetchMarketplaceJson(registry.source, fetchOptions);
    await mkdir(dirname(join(dest, 'marketplace.json')), { recursive: true });
    await writeFile(join(dest, 'marketplace.json'), text, 'utf8');
    return { path: dest };
  }
  const resolved = resolveGitSource(registry.source);
  if (existsSync(join(dest, '.git'))) {
    const updated = await updatePluginCheckout({ path: dest });
    return { path: dest, revision: updated.revision };
  }
  if (existsSync(dest)) {
    await removePluginPath(dest);
  }
  layout.ensureMarketplacesDir();
  const cloned = await clonePlugin({ source: resolved, dest });
  return { path: dest, revision: cloned.revision };
}
