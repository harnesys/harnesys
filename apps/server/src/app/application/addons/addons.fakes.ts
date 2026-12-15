import type { WorkspaceRef } from '@harnesys/contracts';
import type { OwnerKey } from '../../domain/addons/owner.ts';
import type { AddonRescanResult } from '../../domain/addons/ports/addon-package-catalog.port.ts';
import {
  type AddonInstallRequest,
  type AddonLockFile,
  AddonPackageCatalogPort,
  type InstalledAddonPackage,
} from '../../domain/addons/ports/addon-package-catalog.port.ts';
import {
  type AddonBindingRow,
  BindingRepositoryPort,
} from '../../domain/addons/ports/binding-repository.port.ts';
import {
  type ContributionChangeHandler,
  type ContributionRecord,
  ContributionRegistryPort,
} from '../../domain/addons/ports/contribution-registry.port.ts';
import type {
  OrgAddonHealth,
  OrgAddonRow,
} from '../../domain/addons/ports/org-addon-repository.port.ts';
import { OrgAddonRepositoryPort } from '../../domain/addons/ports/org-addon-repository.port.ts';
import {
  type TriggerInstanceListFilter,
  type TriggerInstancePatch,
  TriggerInstanceRepositoryPort,
  type TriggerInstanceRow,
} from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerWorkspacePort } from '../../domain/thread/trigger-workspace.port.ts';

export { FakeLocalExecutor } from './addons.fakes.executor.ts';
export {
  FakeAccounts,
  FakeAddonData,
  FakeAudit,
  FakeChannelCatalog,
  FakeClock,
  FakeDispatch,
  FakeEvents,
  FakeMetrics,
  FakeNotificationDispatch,
  FakePolicy,
  FakeRpc,
  FakeSecrets,
  FakeSupervisor,
  NoopCalls,
  NullLogger,
  type TestManifest,
  testManifest,
} from './addons.fakes.host.ts';

export class InMemoryOrgAddons extends OrgAddonRepositoryPort {
  rows = new Map<string, OrgAddonRow>();
  async list(orgId: string): Promise<OrgAddonRow[]> {
    return [...this.rows.values()].filter((row) => row.orgId === orgId);
  }
  async listAll(): Promise<OrgAddonRow[]> {
    return [...this.rows.values()];
  }
  async find(orgId: string, addonId: string): Promise<OrgAddonRow | null> {
    return this.rows.get(`${orgId}/${addonId}`) ?? null;
  }
  async findForUpdate(orgId: string, addonId: string): Promise<OrgAddonRow | null> {
    return this.rows.get(`${orgId}/${addonId}`) ?? null;
  }
  async upsert(row: OrgAddonRow): Promise<void> {
    this.rows.set(`${row.orgId}/${row.addonId}`, { ...row });
  }
  async setEnabled(orgId: string, addonId: string, enabled: boolean): Promise<void> {
    const row = this.rows.get(`${orgId}/${addonId}`);
    if (row) {
      this.rows.set(`${orgId}/${addonId}`, { ...row, enabled });
    }
  }
  async updateGrants(
    orgId: string,
    addonId: string,
    grantsJson: string,
    grantsDigest: string,
  ): Promise<void> {
    const row = this.rows.get(`${orgId}/${addonId}`);
    if (row) {
      this.rows.set(`${orgId}/${addonId}`, { ...row, grantsJson, grantsDigest });
    }
  }
  async updateConfig(orgId: string, addonId: string, configJson: string): Promise<void> {
    const row = this.rows.get(`${orgId}/${addonId}`);
    if (row) {
      this.rows.set(`${orgId}/${addonId}`, { ...row, configJson });
    }
  }
  async updateHealth(
    orgId: string,
    addonId: string,
    health: OrgAddonHealth,
    lastError?: string | null,
  ): Promise<void> {
    const row = this.rows.get(`${orgId}/${addonId}`);
    if (row) {
      this.rows.set(`${orgId}/${addonId}`, { ...row, health, lastError: lastError ?? null });
    }
  }
  async remove(orgId: string, addonId: string): Promise<void> {
    this.rows.delete(`${orgId}/${addonId}`);
  }
}

export class InMemoryCatalog extends AddonPackageCatalogPort {
  packages = new Map<string, InstalledAddonPackage>();
  lock: AddonLockFile = { entries: [] };
  installed: AddonInstallRequest[] = [];
  removed: string[] = [];
  listInstalled(): InstalledAddonPackage[] {
    return [...this.packages.values()];
  }
  rescanHomeDir(): AddonRescanResult {
    return { added: [] };
  }
  find(id: string, version?: string): InstalledAddonPackage | undefined {
    const all = [...this.packages.values()].filter((pkg) => pkg.id === id);
    if (version) {
      return all.find((pkg) => pkg.version === version);
    }
    return all.sort((a, b) => b.installedAt.localeCompare(a.installedAt))[0];
  }
  readLock(): AddonLockFile {
    return { entries: [...this.lock.entries] };
  }
  writeLock(lock: AddonLockFile): void {
    this.lock = { entries: [...lock.entries] };
  }
  removePackage(id: string, version: string): void {
    this.packages.delete(`${id}@${version}`);
    this.removed.push(`${id}@${version}`);
  }
  install(request: AddonInstallRequest): InstalledAddonPackage {
    const pkg: InstalledAddonPackage = {
      id: request.manifest.id,
      version: request.manifest.version,
      digest: request.digest,
      source: request.source,
      trust: request.trust,
      root: request.stagingRef,
      manifest: request.manifest,
      installedAt: new Date().toISOString(),
    };
    this.packages.set(`${pkg.id}@${pkg.version}`, pkg);
    this.installed.push(request);
    return pkg;
  }
}

export class FakeRegistry extends ContributionRegistryPort {
  events: string[] = [];
  failSwap = false;
  contributionsByOrg = new Map<string, ContributionRecord[]>();
  private handlers = new Map<string, Set<ContributionChangeHandler>>();
  activate(owner: OwnerKey): void {
    this.events.push(`activate:${owner.orgId}/${owner.addonId}@${owner.version}`);
  }
  deactivate(owner: OwnerKey): void {
    this.events.push(`deactivate:${owner.orgId}/${owner.addonId}@${owner.version}`);
  }
  swap(oldOwner: OwnerKey, newOwner: OwnerKey): void {
    if (this.failSwap) {
      throw new Error('swap failed');
    }
    this.events.push(`swap:${oldOwner.version}->${newOwner.version}`);
  }
  contributions(orgId: string, family: string): readonly ContributionRecord[] {
    return (this.contributionsByOrg.get(orgId) ?? []).filter((entry) => entry.family === family);
  }
  onChange(orgId: string, family: string, handler: ContributionChangeHandler): () => void {
    const key = `${orgId}/${family}`;
    const set = this.handlers.get(key) ?? new Set();
    set.add(handler);
    this.handlers.set(key, set);
    return () => set.delete(handler);
  }
}

export class InMemoryTriggers extends TriggerInstanceRepositoryPort {
  rows = new Map<string, TriggerInstanceRow>();
  fires = new Map<string, number>();
  ttlMs = 7 * 24 * 60 * 60 * 1000;
  async list(
    orgId: string,
    addonId?: string,
    filter?: TriggerInstanceListFilter,
  ): Promise<TriggerInstanceRow[]> {
    return [...this.rows.values()].filter(
      (row) =>
        row.orgId === orgId &&
        (addonId === undefined || row.addonId === addonId) &&
        (filter?.archived === true ? row.archivedAt !== null : row.archivedAt === null),
    );
  }
  async find(orgId: string, instanceId: string): Promise<TriggerInstanceRow | null> {
    return this.rows.get(`${orgId}/${instanceId}`) ?? null;
  }
  async create(row: TriggerInstanceRow): Promise<TriggerInstanceRow> {
    this.rows.set(`${row.orgId}/${row.id}`, { ...row });
    return { ...row };
  }
  async update(orgId: string, instanceId: string, patch: TriggerInstancePatch): Promise<void> {
    const row = this.rows.get(`${orgId}/${instanceId}`);
    if (row) {
      this.rows.set(`${orgId}/${instanceId}`, { ...row, ...patch, updatedAt: 'patched' });
    }
  }
  async remove(orgId: string, instanceId: string): Promise<void> {
    this.rows.delete(`${orgId}/${instanceId}`);
  }
  override async claimOnce(
    orgId: string,
    instanceId: string,
    archivedAt: string,
  ): Promise<boolean> {
    const key = `${orgId}/${instanceId}`;
    const row = this.rows.get(key);
    if (row === undefined) {
      return false;
    }
    if (!row.once || row.archivedAt !== null) {
      return false;
    }
    this.rows.set(key, {
      ...row,
      enabled: false,
      archivedAt,
      archivedFromEnabled: row.enabled,
      updatedAt: archivedAt,
    });
    return true;
  }
  async removeAddon(orgId: string, addonId: string): Promise<void> {
    for (const [key, row] of [...this.rows]) {
      if (row.orgId === orgId && row.addonId === addonId) {
        this.rows.delete(key);
      }
    }
  }
  async recordFire(instanceId: string, runKey: string, firedAt: number): Promise<boolean> {
    const key = `${instanceId}/${runKey}`;
    const seen = this.fires.get(key);
    if (seen !== undefined && firedAt - seen < this.ttlMs) {
      return false;
    }
    this.fires.set(key, firedAt);
    return true;
  }
  async cleanupFires(olderThan: number): Promise<void> {
    for (const [key, at] of [...this.fires]) {
      if (at < olderThan) {
        this.fires.delete(key);
      }
    }
  }
}

export class InMemoryBindings extends BindingRepositoryPort {
  rows: AddonBindingRow[] = [];
  async list(orgId: string, addonId?: string): Promise<AddonBindingRow[]> {
    return this.rows.filter(
      (row) => row.orgId === orgId && (addonId === undefined || row.addonId === addonId),
    );
  }
  async accountsFor(
    orgId: string,
    addonId: string,
    connectionId: string,
  ): Promise<AddonBindingRow[]> {
    return this.rows.filter(
      (row) => row.orgId === orgId && row.addonId === addonId && row.connectionId === connectionId,
    );
  }
  async byAccount(orgId: string, accountId: string): Promise<AddonBindingRow[]> {
    return this.rows.filter((row) => row.orgId === orgId && row.accountId === accountId);
  }
  async add(row: AddonBindingRow): Promise<void> {
    this.rows.push({ ...row });
  }
  async remove(
    orgId: string,
    addonId: string,
    connectionId: string,
    accountId: string,
  ): Promise<void> {
    this.rows = this.rows.filter(
      (row) =>
        !(
          row.orgId === orgId &&
          row.addonId === addonId &&
          row.connectionId === connectionId &&
          row.accountId === accountId
        ),
    );
  }
  async setBindings(
    orgId: string,
    addonId: string,
    connectionId: string,
    accountIds: readonly string[],
  ): Promise<void> {
    this.rows = this.rows.filter(
      (row) =>
        !(row.orgId === orgId && row.addonId === addonId && row.connectionId === connectionId),
    );
    for (const accountId of accountIds) {
      this.rows.push({ orgId, addonId, connectionId, accountId, createdAt: 'now' });
    }
  }
  async removeAddon(orgId: string, addonId: string): Promise<void> {
    this.rows = this.rows.filter((row) => !(row.orgId === orgId && row.addonId === addonId));
  }
}

export class FakeTriggerWorkspace extends TriggerWorkspacePort {
  asserted: Array<{ orgId: string; workspace: WorkspaceRef }> = [];
  applied: Array<{ orgId: string; threadId: string; workspace: WorkspaceRef }> = [];
  async assert(input: { orgId: string; workspace: WorkspaceRef }): Promise<void> {
    this.asserted.push(input);
  }
  async apply(input: {
    orgId: string;
    threadId: string;
    workspace: WorkspaceRef;
  }): Promise<boolean> {
    this.applied.push(input);
    return true;
  }
}
