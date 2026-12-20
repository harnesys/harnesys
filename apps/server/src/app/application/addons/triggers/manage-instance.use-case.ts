import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { TriggerDescriptor } from '@harnesys/sdk';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AddonException } from '../../../domain/addons/errors.ts';
import { AddonPackageCatalogPort } from '../../../domain/addons/ports/addon-package-catalog.port.ts';
import { AddonAuditPort } from '../../../domain/addons/ports/audit.port.ts';
import { NotificationChannelCatalogPort } from '../../../domain/addons/ports/notification-channel-catalog.port.ts';
import { OrgAddonRepositoryPort } from '../../../domain/addons/ports/org-addon-repository.port.ts';
import type {
  TriggerInstancePatch,
  TriggerInstanceRow,
} from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { assertScriptsAllowed, mergeTriggerConfig } from '../../../domain/addons/trigger-config.ts';
import { AutomationEventsPort } from '../../../domain/automations/automation-events.port.ts';
import { EventCatalogPort } from '../../../domain/events/event-catalog.port.ts';
import { assertSubscriptionConfig } from '../../../domain/events/subscription-patterns.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { TriggerWorkspacePort } from '../../../domain/thread/trigger-workspace.port.ts';
import { NotificationTargetResolver } from '../../notifications/notification-target.resolver.ts';
import { ThreadCreationService } from '../../threads/thread-creation.service.ts';
import { resolveTargetWithDedicatedThread } from './dedicated-thread.ts';
import {
  applyTargetWorkspace,
  assertStoredTarget,
  sameWorkspace,
  workspaceOf,
} from './target-validation.ts';
import { descriptorFor, parseTriggerConfigJson } from './trigger-descriptor.ts';
import { emitInstanceChanged } from './trigger-instance-events.ts';
import { assertLiveTriggerInstance } from './trigger-instance-guards.ts';
import type {
  CreateTriggerInstanceInput,
  TriggerInstanceActionInput,
  TriggerInstanceCreateResult,
} from './trigger-instance-input.ts';
import { configOf, parseTarget } from './trigger-instance-json.ts';
import { TriggerInstanceLifecycleService } from './trigger-instance-lifecycle.service.ts';
import { TriggerRuntimeSync } from './trigger-runtime-sync.ts';
import type { TriggerTargetUnion } from './trigger-target.schema.ts';
import { type TriggerTargetHealth, triggerTargetHealth } from './trigger-target-health.ts';
import {
  UnavailableWorkflowTriggerStartAdapter,
  WorkflowTriggerStartPort,
} from './workflow-target.ts';

@Injectable()
export class ManageTriggerInstanceUseCase {
  constructor(
    private readonly orgAddons: OrgAddonRepositoryPort,
    private readonly catalog: AddonPackageCatalogPort,
    private readonly eventCatalog: EventCatalogPort,
    private readonly triggers: TriggerInstanceRepositoryPort,
    private readonly audit: AddonAuditPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly automationEvents: AutomationEventsPort,
    private readonly triggerWorkspace: TriggerWorkspacePort,
    private readonly channelCatalog: NotificationChannelCatalogPort,
    private readonly notificationTargets: NotificationTargetResolver,
    private readonly createThread: ThreadCreationService,
    private readonly runtime: TriggerRuntimeSync,
    private readonly lifecycle: TriggerInstanceLifecycleService,
    private readonly workflow: WorkflowTriggerStartPort = new UnavailableWorkflowTriggerStartAdapter(),
  ) {}

  async create(input: CreateTriggerInstanceInput): Promise<TriggerInstanceCreateResult> {
    const descriptor = await this.descriptor(input.orgId, input.addonId, input.triggerId, true);
    assertScriptsAllowed(descriptor, input.target);
    const target = await this.resolveTarget({
      orgId: input.orgId,
      target: input.target,
      label: input.label,
      ...(input.originThreadId === undefined ? {} : { originThreadId: input.originThreadId }),
    });
    if (target.kind === 'thread') {
      await applyTargetWorkspace(this.triggerWorkspace, input.orgId, target);
    }
    const config = mergeTriggerConfig(descriptor, {}, input.config);
    assertSubscriptionConfig(input.addonId, config, await this.eventCatalog.list(input.orgId));
    const now = new Date().toISOString();
    const { row: created, created: inserted } = await this.triggers.createOrFind({
      id: randomUUID(),
      orgId: input.orgId,
      addonId: input.addonId,
      triggerId: input.triggerId,
      label: input.label,
      configJson: JSON.stringify(config),
      instructions: input.instructions ?? '',
      targetJson: JSON.stringify(target),
      enabled: input.enabled ?? true,
      once: input.once ?? false,
      archivedAt: null,
      archivedFromEnabled: true,
      ...(input.clientKey === undefined ? {} : { clientKey: input.clientKey }),
      createdByUserId: input.actorUserId ?? null,
      createdAt: now,
      updatedAt: now,
    });
    if (inserted && created.enabled) {
      try {
        await this.runtime.start(created);
      } catch (error) {
        await this.runtime.stop(created.id, input.orgId, input.addonId, 'removed');
        await this.triggers.remove(input.orgId, created.id);
        throw error;
      }
    }
    if (inserted) {
      this.audit.append(input.orgId, {
        at: now,
        actor: input.actor,
        action: 'addon.trigger_instance.create',
        target: `${input.addonId}/${input.triggerId}`,
        outcome: 'ok',
        details: { instanceId: created.id },
      });
      emitInstanceChanged(
        this.automationEvents,
        input.orgId,
        input.addonId,
        input.triggerId,
        'changed',
      );
    }
    return inserted ? created : { ...created, deduplicated: true };
  }

  private async resolveTarget(input: {
    orgId: string;
    target: unknown;
    label: string;
    originThreadId?: string;
    exceptInstanceId?: string;
  }): Promise<TriggerTargetUnion> {
    return await resolveTargetWithDedicatedThread(
      {
        createThread: this.createThread,
        threadMembers: this.threadMembers,
        actors: this.actors,
        assertTarget: (target, exceptInstanceId) =>
          this.assertTarget(input.orgId, target, exceptInstanceId),
      },
      input,
    );
  }

  async enable(input: TriggerInstanceActionInput): Promise<void> {
    const instance = await this.require(input.orgId, input.instanceId);
    assertLiveTriggerInstance(instance);
    await this.assertTarget(input.orgId, parseTarget(instance.targetJson));
    await this.triggers.update(input.orgId, instance.id, { enabled: true });
    try {
      await this.runtime.start({ ...instance, enabled: true });
    } catch (error) {
      await this.triggers.update(input.orgId, instance.id, { enabled: false });
      emitInstanceChanged(
        this.automationEvents,
        input.orgId,
        instance.addonId,
        instance.triggerId,
        'changed',
      );
      throw error;
    }
    emitInstanceChanged(
      this.automationEvents,
      input.orgId,
      instance.addonId,
      instance.triggerId,
      'changed',
    );
  }

  async targetHealth(orgId: string, instance: TriggerInstanceRow): Promise<TriggerTargetHealth> {
    return await triggerTargetHealth(this.threads, orgId, instance);
  }

  async disable(input: TriggerInstanceActionInput): Promise<void> {
    await this.lifecycle.disable(input.orgId, input.instanceId);
  }

  async delete(input: TriggerInstanceActionInput): Promise<void> {
    await this.lifecycle.delete(input.orgId, input.instanceId);
  }

  async patch(
    orgId: string,
    instanceId: string,
    patch: TriggerInstancePatch,
    originThreadId?: string,
  ): Promise<void> {
    const current = await this.require(orgId, instanceId);
    assertLiveTriggerInstance(current);
    const effective: TriggerInstancePatch =
      patch.configJson === undefined
        ? patch
        : { ...patch, configJson: await this.mergedConfigJson(orgId, current, patch.configJson) };
    if (effective.targetJson !== undefined) {
      const descriptor = await this.descriptor(orgId, current.addonId, current.triggerId, false);
      assertScriptsAllowed(descriptor, parseTarget(effective.targetJson));
    }
    const patchedTarget =
      effective.targetJson === undefined
        ? undefined
        : await this.resolveTarget({
            orgId,
            target: parseTarget(effective.targetJson),
            label: effective.label ?? current.label,
            ...(originThreadId === undefined ? {} : { originThreadId }),
            exceptInstanceId: current.id,
          });
    if (
      patchedTarget !== undefined &&
      patchedTarget.kind === 'thread' &&
      !sameWorkspace(workspaceOf(current.targetJson), patchedTarget.workspace)
    ) {
      await applyTargetWorkspace(this.triggerWorkspace, orgId, patchedTarget);
    }
    const disabling = effective.enabled === false && current.enabled;
    const enabling = effective.enabled === true && !current.enabled;
    if (disabling) {
      await this.runtime.stop(current.id, orgId, current.addonId, 'paused');
    }
    await this.assertEnableAllowed(orgId, current, effective, enabling, patchedTarget);
    const nextPatch =
      patchedTarget === undefined
        ? effective
        : { ...effective, targetJson: JSON.stringify(patchedTarget) };
    await this.triggers.update(orgId, current.id, nextPatch);
    const contentChanged =
      effective.label !== undefined ||
      effective.configJson !== undefined ||
      effective.instructions !== undefined ||
      patchedTarget !== undefined;
    await this.resyncAfterPatch(orgId, current, contentChanged, enabling);
    emitInstanceChanged(
      this.automationEvents,
      orgId,
      current.addonId,
      current.triggerId,
      'changed',
    );
  }

  private async resyncAfterPatch(
    orgId: string,
    current: TriggerInstanceRow,
    contentChanged: boolean,
    enabling: boolean,
  ): Promise<void> {
    const resynced = await this.require(orgId, current.id);
    if (!resynced.enabled || (!contentChanged && !enabling)) {
      return;
    }
    try {
      await this.runtime.start(resynced);
    } catch (error) {
      await this.triggers.update(orgId, current.id, { enabled: false });
      await this.runtime.stop(current.id, orgId, current.addonId, 'paused');
      emitInstanceChanged(
        this.automationEvents,
        orgId,
        current.addonId,
        current.triggerId,
        'changed',
      );
      throw error;
    }
  }

  private async assertEnableAllowed(
    orgId: string,
    current: TriggerInstanceRow,
    effective: TriggerInstancePatch,
    enabling: boolean,
    patchedTarget?: TriggerTargetUnion,
  ): Promise<void> {
    if (!enabling || patchedTarget !== undefined) {
      return;
    }
    await this.assertTarget(
      orgId,
      parseTarget(effective.targetJson ?? current.targetJson),
      current.id,
    );
  }

  async archive(input: TriggerInstanceActionInput): Promise<void> {
    await this.lifecycle.archive(input.orgId, input.instanceId);
  }

  async restore(input: TriggerInstanceActionInput): Promise<void> {
    await this.lifecycle.restore(input.orgId, input.instanceId);
  }

  private async require(orgId: string, instanceId: string): Promise<TriggerInstanceRow> {
    const instance = await this.triggers.find(orgId, instanceId);
    if (!instance) {
      throw new AddonException('not_found', 404, `Trigger instance not found: ${instanceId}`);
    }
    return instance;
  }

  private async mergedConfigJson(
    orgId: string,
    instance: TriggerInstanceRow,
    configJson: string,
  ): Promise<string> {
    const parsed = parseTriggerConfigJson(configJson);
    const descriptor = await this.descriptor(orgId, instance.addonId, instance.triggerId, false);
    const config = mergeTriggerConfig(descriptor, configOf(instance), parsed);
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
        workspace: this.triggerWorkspace,
        workflow: this.workflow,
      },
      orgId,
      target,
      exceptInstanceId,
    );
  }
}
