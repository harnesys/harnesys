import type { CatalogEntry, RegistryKind } from 'harnesys/plugins-catalog';

export interface PluginRegistryRecord {
  id: string;
  name: string;
  kind: RegistryKind;
  source: string;
  path: string;
  revision?: string;
  lastSyncAt?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export abstract class PluginRegistriesPort {
  abstract list(): Promise<PluginRegistryRecord[]>;
  abstract findById(id: string): Promise<PluginRegistryRecord | undefined>;
  abstract findByName(name: string): Promise<PluginRegistryRecord | undefined>;
  abstract upsert(rec: PluginRegistryRecord): Promise<PluginRegistryRecord>;
  abstract delete(id: string): Promise<void>;
  abstract replaceCatalog(registryId: string, entries: CatalogEntry[]): Promise<void>;
  abstract listCatalog(filter?: { registryId?: string; q?: string }): Promise<CatalogEntry[]>;
  abstract findCatalogEntry(
    registryId: string,
    pluginName: string,
  ): Promise<CatalogEntry | undefined>;
}
