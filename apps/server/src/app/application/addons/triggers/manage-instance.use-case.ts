import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { JsonObject, TriggerDescriptor } from '@harnesys/sdk';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AddonException } from '../../../domain/addons/errors.ts';
import { PLATFORM_TRIGGER_OWNER } from '../../../domain/addons/platform-trigger.ts';
import type { TriggerStopReason } from '../../../domain/addons/ports/addon-call.port.ts';
import { AddonCallPort } from '../../../domain/addons/ports/addon-call.port.ts';
import { AddonPackageCatalogPort } from '../../../domain/addons/ports/addon-package-catalog.port.ts';
import { AddonAuditPort } from '../../../domain/addons/ports/audit.port.ts';
import { NotificationChannelCatalogPort } from '../../../domain/addons/ports/notification-channel-catalog.port.ts';
import { OrgAddonRepositoryPort } from '../../../domain/addons/ports/org-addon-repository.port.ts';
import type {
  TriggerInstancePatch,
  TriggerInstanceRow,
} from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerScriptRunRepositoryPort } from '../../../domain/addons/ports/trigger-script-run-repository.port.ts';
import { mergeTriggerConfig } from '../../../domain/addons/trigger-config.ts';
import { AutomationEventsPort } from '../../../domain/automations/automation-events.port.ts';
import { EventCatalogPort } from '../../../domain/events/event-catalog.port.ts';
import { assertSubscriptionConfig } from '../../../domain/events/subscription-patterns.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { TriggerWorkspacePort } from '../../../domain/thread/trigger-workspace.port.ts';
import { NotificationTargetResolver } from '../../notifications/notification-target.resolver.ts';
import { assertStoredTarget, sameWorkspace, workspaceOf } from './target-validation.ts';
import { descriptorFor, parseTriggerConfigJson } from './trigger-descriptor.ts';
import type { TriggerTarget, TriggerTargetUnion } from './trigger-target.schema.ts';
import { type TriggerTargetHealth, triggerTargetHealth } from './trigger-target-health.ts';

export interface CreateTriggerInstanceInput {
  orgId: string;
  addonId: string;
  triggerId: string;
  label: string;
  config: JsonObject;
  instructions?: string;
  target?: unknown;
  enabled?: boolean;
  actor: { kind: 'user' | 'system' | 'host'; id: string };
  actorUserId?: string | null;
}

export interface TriggerInstanceActionInput {
  orgId: string;
  instanceId: string;
}

@Injectable()
export class ManageTriggerInstanceUseCase {
  private readonly logger: Logger;

  constructor(
    private readonly orgAddons: OrgAddonRepositoryPort,
    private readonly catalog: AddonPackageCatalogPort,
    private readonly eventCatalog: EventCatalogPort,
    private readonly triggers: TriggerInstanceRepositoryPort,
    private readonly calls: AddonCallPort,
    private readonly audit: AddonAuditPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly automationEvents: AutomationEventsPort,
    private readonly triggerWorkspace: TriggerWorkspacePort,
    private readonly scriptRuns: TriggerScriptRunRepositoryPort,
    private readonly channelCatalog: NotificationChannelCatalogPort,
    private readonly notificationTargets: NotificationTargetResolver,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('addons-trigger-instances');
  }

  async create(input: CreateTriggerInstanceInput): Promise<TriggerInstanceRow> {
    const descriptor = await this.descriptor(input.orgId, input.addonId, input.triggerId, true);
    const target = await this.assertTarget(input.orgId, input.target);
    if (target.kind === 'thread') {
      await this.applyTargetWorkspace(input.orgId, target);
    }
    const config = mergeTriggerConfig(descriptor, {}, input.config);
    assertSubscriptionConfig(input.addonId, config, await this.eventCatalog.list(input.orgId));
    const now = new Date().toISOString();
    const created = await this.triggers.create({
      id: randomUUID(),
      orgId: input.orgId,
      addonId: input.addonId,
      triggerId: input.triggerId,
      label: input.label,
      configJson: JSON.stringify(config),
      instructions: input.instructions ?? '',
      targetJson: JSON.stringify(target),
      enabled: input.enabled ?? true,
      createdByUserId: input.actorUserId ?? null,
      createdAt: now,
      updatedAt: now,
    });
    if (created.enabled) {
      try {
        await this.start(created);
      } catch (error) {
        await this.stop(created.id, input.orgId, input.addonId, 'removed');
        await this.triggers.remove(input.orgId, created.id);
        throw error;
      }
    }
    this.audit.append(input.orgId, {
      at: now,
      actor: input.actor,
      action: 'addon.trigger_instance.create',
      target: `${input.addonId}/${input.triggerId}`,
      outcome: 'ok',
      details: { instanceId: created.id },
    });
    this.emitChanged(input.orgId, input.addonId, input.triggerId, 'changed');
    return created;
  }

  async enable(input: TriggerInstanceActionInput): Promise<void> {
    const instance = await this.require(input.orgId, input.instanceId);
    await this.assertTarget(input.orgId, this.parseTarget(instance.targetJson));
    await this.triggers.update(input.orgId, instance.id, { enabled: true });
    try {
      await this.start({ ...instance, enabled: true });
    } catch (error) {
      await this.triggers.update(input.orgId, instance.id, { enabled: false });
      this.emitChanged(input.orgId, instance.addonId, instance.triggerId, 'changed');
      throw error;
    }
    this.emitChanged(input.orgId, instance.addonId, instance.triggerId, 'changed');
  }

  async targetHealth(orgId: string, instance: TriggerInstanceRow): Promise<TriggerTargetHealth> {
    return await triggerTargetHealth(this.threads, orgId, instance);
  }

  async disable(input: TriggerInstanceActionInput): Promise<void> {
    const instance = await this.require(input.orgId, input.instanceId);
    await this.stop(instance.id, input.orgId, instance.addonId, 'paused');
    await this.triggers.update(input.orgId, instance.id, { enabled: false });
    this.emitChanged(input.orgId, instance.addonId, instance.triggerId, 'changed');
  }

  async delete(input: TriggerInstanceActionInput): Promise<void> {
    const instance = await this.require(input.orgId, input.instanceId);
    await this.stop(instance.id, input.orgId, instance.addonId, 'removed');
    await this.triggers.remove(input.orgId, instance.id);
    await this.scriptRuns.removePendingForInstance(input.orgId, instance.id);
    this.emitChanged(input.orgId, instance.addonId, instance.triggerId, 'removed');
  }

  async patch(orgId: string, instanceId: string, patch: TriggerInstancePatch): Promise<void> {
    const current = await this.require(orgId, instanceId);
    const effective: TriggerInstancePatch =
      patch.configJson === undefined
        ? patch
        : { ...patch, configJson: await this.mergedConfigJson(orgId, current, patch.configJson) };
    const patchedTarget =
      effective.targetJson === undefined
        ? undefined
        : await this.assertTarget(orgId, this.parseTarget(effective.targetJson), current.id);
    if (
      patchedTarget !== undefined &&
      patchedTarget.kind === 'thread' &&
      !sameWorkspace(workspaceOf(current.targetJson), patchedTarget.workspace)
    ) {
      await this.applyTargetWorkspace(orgId, patchedTarget);
    }
    const disabling = effective.enabled === false && current.enabled;
    const enabling = effective.enabled === true && !current.enabled;
    if (disabling) {
      await this.stop(current.id, orgId, current.addonId, 'paused');
    }
    await this.assertEnableAllowed(orgId, current, effective, enabling);
    const nextPatch =
      patchedTarget === undefined
        ? effective
        : { ...effective, targetJson: JSON.stringify(patchedTarget) };
    await this.triggers.update(orgId, current.id, nextPatch);
    const resynced = await this.require(orgId, current.id);
    const contentChanged =
      effective.label !== undefined ||
      effective.configJson !== undefined ||
      effective.instructions !== undefined;
    if (resynced.enabled && (contentChanged || enabling)) {
      try {
        await this.start(resynced);
      } catch (error) {
        await this.triggers.update(orgId, current.id, { enabled: false });
        await this.stop(current.id, orgId, current.addonId, 'paused');
        this.emitChanged(orgId, current.addonId, current.triggerId, 'changed');
        throw error;
      }
    }
    this.emitChanged(orgId, current.addonId, current.triggerId, 'changed');
  }

  private async assertEnableAllowed(
    orgId: string,
    current: TriggerInstanceRow,
    effective: TriggerInstancePatch,
    enabling: boolean,
  ): Promise<void> {
    if (!enabling) {
      return;
    }
    await this.assertTarget(
      orgId,
      this.parseTarget(effective.targetJson ?? current.targetJson),
      current.id,
    );
  }

  private async start(instance: TriggerInstanceRow): Promise<void> {
    if (instance.addonId !== PLATFORM_TRIGGER_OWNER) {
      await this.calls.triggerStart(instance.orgId, instance.addonId, {
        instanceId: instance.id,
        kind: instance.triggerId,
        label: instance.label,
        config: this.configOf(instance),
        target: this.targetOf(instance),
        instructions: instance.instructions,
      });
    }
  }

  private configOf(instance: TriggerInstanceRow): JsonObject {
    try {
      const parsed: unknown = JSON.parse(instance.configJson);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as JsonObject)
        : {};
    } catch {
      return {};
    }
  }

  private targetOf(instance: TriggerInstanceRow): unknown {
    try {
      return JSON.parse(instance.targetJson);
    } catch {
      return null;
    }
  }

  private async stop(
    instanceId: string,
    orgId: string,
    addonId: string,
    reason: TriggerStopReason,
  ): Promise<void> {
    if (addonId !== PLATFORM_TRIGGER_OWNER) {
      try {
        await this.calls.triggerStop(orgId, addonId, { instanceId, reason });
      } catch (error) {
        this.logger.warn(
          { orgId, addonId, instanceId, error: String(error) },
          'trigger stop failed',
        );
      }
    }
  }

  private async require(orgId: string, instanceId: string): Promise<TriggerInstanceRow> {
    const instance = await this.triggers.find(orgId, instanceId);
    if (!instance) {
      throw new AddonException('not_found', 404, `Trigger instance not found: ${instanceId}`);
    }
    return instance;
  }

  private emitChanged(
    orgId: string,
    addonId: string,
    triggerId: string,
    action: 'changed' | 'removed',
  ): void {
    this.automationEvents.publish(orgId, { kind: `${addonId}.${triggerId}`, action });
  }

  private async mergedConfigJson(
    orgId: string,
    instance: TriggerInstanceRow,
    configJson: string,
  ): Promise<string> {
    const parsed = parseTriggerConfigJson(configJson);
    const descriptor = await this.descriptor(orgId, instance.addonId, instance.triggerId, false);
    const config = mergeTriggerConfig(descriptor, this.configOf(instance), parsed);
    assertSubscriptionConfig(instance.addonId, config, await this.eventCatalog.list(orgId));
    return JSON.stringify(config);
  }
  private descriptor(
    orgId: string,
    addonId: string,
    triggerId: string,
    strict: boolean,
  ): Promise<TriggerDescriptor> {
    return descriptorFor({
      orgAddons: this.orgAddons,
      catalog: this.catalog,
      orgId,
      addonId,
      triggerId,
      requireEnabled: strict,
    });
  }

  private assertTarget(
    orgId: string,
    target: unknown,
    exceptInstanceId?: string,
  ): Promise<TriggerTargetUnion> {
    return assertStoredTarget(
      {
        threads: this.threads,
        threadMembers: this.threadMembers,
        actors: this.actors,
        triggers: this.triggers,
        channels: this.channelCatalog,
        notificationTargets: this.notificationTargets,
      },
      orgId,
      target,
      exceptInstanceId,
    );
  }

  private async applyTargetWorkspace(orgId: string, target: TriggerTarget): Promise<void> {
    if (target.workspace === undefined) {
      return;
    }
    try {
      await this.triggerWorkspace.apply({
        orgId,
        threadId: target.threadId,
        workspace: target.workspace,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new AddonException('invalid_params', 422, `target.workspace rejected: ${message}`);
    }
  }

  private parseTarget(json: string): unknown {
    try {
      return JSON.parse(json) as unknown;
    } catch {
      return null;
    }
  }
}
