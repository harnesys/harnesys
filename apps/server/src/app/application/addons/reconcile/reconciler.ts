import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { InstalledAddonPackage } from '../../../domain/addons/ports/addon-package-catalog.port.ts';
import { AddonPackageCatalogPort } from '../../../domain/addons/ports/addon-package-catalog.port.ts';
import { ContributionRegistryPort } from '../../../domain/addons/ports/contribution-registry.port.ts';
import { InstanceSupervisorPort } from '../../../domain/addons/ports/instance-supervisor.port.ts';
import type { OrgAddonRow } from '../../../domain/addons/ports/org-addon-repository.port.ts';
import { OrgAddonRepositoryPort } from '../../../domain/addons/ports/org-addon-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { ClockPort } from '../../../domain/apps/ports/clock.port.ts';
import { EventBusPort } from '../../../domain/events/event-bus.port.ts';
import { AddonReasonsToLivePort } from './reasons-to-live.port.ts';
import { compareVersions } from './version-compare.ts';

const FIRE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FIRE_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const TICK_MS = 30_000;

@Injectable()
export class AddonReconciler {
  private readonly logger: Logger;
  private readonly notifiedUpdates = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private reconciling = false;
  private lastFireCleanupAt: number | null = null;

  constructor(
    private readonly orgAddons: OrgAddonRepositoryPort,
    private readonly catalog: AddonPackageCatalogPort,
    private readonly registry: ContributionRegistryPort,
    private readonly supervisor: InstanceSupervisorPort,
    private readonly triggers: TriggerInstanceRepositoryPort,
    private readonly clock: ClockPort,
    private readonly events: EventBusPort,
    private readonly reasons: AddonReasonsToLivePort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('addons-reconciler');
  }

  start(): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      void this.reconcile();
    }, TICK_MS);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.notifiedUpdates.clear();
    this.lastFireCleanupAt = null;
  }

  async reconcile(): Promise<void> {
    if (this.reconciling) {
      return;
    }
    this.reconciling = true;
    try {
      await this.maybeCleanupFires();
      const rows = await this.orgAddons.listAll();
      if (rows.length === 0) {
        return;
      }
      const installed = this.catalog.listInstalled();
      for (const row of rows) {
        await this.reconcileRow(row, installed);
      }
    } finally {
      this.reconciling = false;
    }
  }

  private async maybeCleanupFires(): Promise<void> {
    const now = this.clock.now();
    if (
      this.lastFireCleanupAt !== null &&
      now - this.lastFireCleanupAt < FIRE_CLEANUP_INTERVAL_MS
    ) {
      return;
    }
    await this.triggers.cleanupFires(now - FIRE_TTL_MS);
    this.lastFireCleanupAt = now;
  }

  private async reconcileRow(
    row: OrgAddonRow,
    installed: readonly InstalledAddonPackage[],
  ): Promise<void> {
    this.publishUpdateAvailable(row, installed);
    await this.reactivateMissingContributions(row, installed);
    const snapshot = this.supervisor.snapshot(row.orgId, row.addonId);
    if (!row.enabled) {
      if (snapshot && (snapshot.state === 'running' || snapshot.state === 'starting')) {
        await this.supervisor.stop(row.orgId, row.addonId, 'disabled');
      }
      return;
    }
    if (snapshot?.state === 'quarantined' || !(await this.needsProcess(row))) {
      return;
    }
    try {
      await this.supervisor.ensureRunning(row.orgId, row.addonId, 'reconcile');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.supervisor.mirrorHealth(row.orgId, row.addonId, 'failed', message);
      this.logger.warn(
        { orgId: row.orgId, addonId: row.addonId, error: message },
        'reconcile start failed',
      );
    }
  }

  private async needsProcess(row: { orgId: string; addonId: string }): Promise<boolean> {
    return await this.reasons.hasReason(row.orgId, row.addonId);
  }

  /**
   * §8.2 boot walk rerun on the tick: an enabled row whose contributions are
   * not registered (crash between the row upsert and registry.activate, or a
   * failed boot activation) must not silently serve zero tools until the next
   * restart. The pinned package is required; on registration failure the row
   * keeps its health marker so the card surfaces the error.
   */
  private async reactivateMissingContributions(
    row: OrgAddonRow,
    installed: readonly InstalledAddonPackage[],
  ): Promise<void> {
    if (!row.enabled || this.registry.isActive(row)) {
      return;
    }
    const pkg =
      installed.find((item) => item.id === row.addonId && item.version === row.version) ??
      this.catalog.find(row.addonId, row.version);
    if (!pkg) {
      this.logger.warn(
        { orgId: row.orgId, addonId: row.addonId, version: row.version },
        'contribution registration skipped: pinned package is not installed',
      );
      return;
    }
    try {
      this.registry.activate(row, pkg.manifest);
      this.logger.info(
        { orgId: row.orgId, addonId: row.addonId, version: row.version },
        'contributions re-registered after drift',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.orgAddons.updateHealth(
        row.orgId,
        row.addonId,
        row.health,
        `contribution registration failed: ${message}`,
      );
      this.logger.warn(
        { orgId: row.orgId, addonId: row.addonId, version: row.version, error: message },
        'contribution re-registration failed',
      );
    }
  }

  private publishUpdateAvailable(
    row: OrgAddonRow,
    installed: readonly InstalledAddonPackage[],
  ): void {
    const current = installed.find((pkg) => pkg.id === row.addonId && pkg.version === row.version);
    const available = installed
      .filter((pkg) => pkg.id === row.addonId && compareVersions(pkg.version, row.version) > 0)
      .map((pkg) => pkg.version)
      .sort(compareVersions)
      .at(-1);
    if (!current || available === undefined) {
      return;
    }
    const key = `${row.orgId}:${row.addonId}:${available}`;
    if (this.notifiedUpdates.has(key)) {
      return;
    }
    this.notifiedUpdates.add(key);
    this.events.publish(row.orgId, 'platform:addons:update-available', {
      type: 'addon.update_available',
      orgId: row.orgId,
      addonId: row.addonId,
      at: new Date(this.clock.now()).toISOString(),
      currentVersion: row.version,
      availableVersion: available,
    });
  }
}
