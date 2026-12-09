import { Injectable } from '@harnesys/brix';
import { AddonException } from '../../../domain/addons/errors.ts';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerScriptRunRepositoryPort } from '../../../domain/addons/ports/trigger-script-run-repository.port.ts';
import { AutomationEventsPort } from '../../../domain/automations/automation-events.port.ts';
import { emitInstanceChanged } from './trigger-instance-events.ts';
import { assertLiveTriggerInstance } from './trigger-instance-guards.ts';
import { TriggerRuntimeSync } from './trigger-runtime-sync.ts';
import { TriggerScriptJobService } from './trigger-script-job.service.ts';

@Injectable()
export class TriggerInstanceLifecycleService {
  constructor(
    private readonly triggers: TriggerInstanceRepositoryPort,
    private readonly runtime: TriggerRuntimeSync,
    private readonly scriptRuns: TriggerScriptRunRepositoryPort,
    private readonly scriptJobs: TriggerScriptJobService,
    private readonly automationEvents: AutomationEventsPort,
  ) {}

  async disable(orgId: string, instanceId: string): Promise<void> {
    const instance = await this.require(orgId, instanceId);
    assertLiveTriggerInstance(instance);
    this.scriptJobs.cancelInstance(orgId, instance.id);
    await this.runtime.stop(instance.id, orgId, instance.addonId, 'paused');
    await this.triggers.update(orgId, instance.id, { enabled: false });
    this.emit(instance);
  }

  async delete(orgId: string, instanceId: string): Promise<void> {
    const instance = await this.require(orgId, instanceId);
    this.scriptJobs.cancelInstance(orgId, instance.id);
    await this.runtime.stop(instance.id, orgId, instance.addonId, 'removed');
    await this.triggers.remove(orgId, instance.id);
    await this.scriptRuns.removePendingForInstance(orgId, instance.id);
    emitInstanceChanged(
      this.automationEvents,
      orgId,
      instance.addonId,
      instance.triggerId,
      'removed',
    );
  }

  async archive(orgId: string, instanceId: string): Promise<void> {
    const instance = await this.require(orgId, instanceId);
    if (instance.archivedAt !== null) {
      return;
    }
    this.scriptJobs.cancelInstance(orgId, instance.id);
    await this.runtime.stop(instance.id, orgId, instance.addonId, 'paused');
    await this.triggers.update(orgId, instance.id, {
      enabled: false,
      archivedAt: new Date().toISOString(),
      archivedFromEnabled: instance.enabled,
    });
    this.emit(instance);
  }

  async restore(orgId: string, instanceId: string): Promise<void> {
    const instance = await this.require(orgId, instanceId);
    if (instance.archivedAt === null) {
      return;
    }
    const enabled = instance.archivedFromEnabled;
    await this.triggers.update(orgId, instance.id, {
      archivedAt: null,
      enabled,
    });
    if (enabled) {
      try {
        await this.runtime.start({ ...instance, enabled: true, archivedAt: null });
      } catch (error) {
        await this.triggers.update(orgId, instance.id, { enabled: false });
        this.emit(instance);
        throw error;
      }
    }
    this.emit(instance);
  }

  private emit(instance: TriggerInstanceRow): void {
    emitInstanceChanged(
      this.automationEvents,
      instance.orgId,
      instance.addonId,
      instance.triggerId,
      'changed',
    );
  }

  private async require(orgId: string, instanceId: string): Promise<TriggerInstanceRow> {
    const instance = await this.triggers.find(orgId, instanceId);
    if (instance === null) {
      throw new AddonException('not_found', 404, `Trigger instance not found: ${instanceId}`);
    }
    return instance;
  }
}
