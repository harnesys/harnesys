import { Injectable } from '@harnesys/brix';
import type { EventCatalogEntry, TriggerFireLogEntry } from '@harnesys/contracts';
import { TriggerScriptTestRequestSchema } from '@harnesys/contracts';
import { type JsonObject, schemaValueIssues } from '@harnesys/sdk';
import {
  AutomationAdminPort,
  type AutomationCreateInput,
  type AutomationFiresInput,
  type AutomationInstance,
  type AutomationListOptions,
  type AutomationOrgContext,
  type AutomationScriptTestInput,
  type AutomationTriggerKind,
  type AutomationUpdateInput,
} from 'harnesys';
import { ListTriggerScriptRunsUseCase } from '../../../application/addons/triggers/list-trigger-script-runs.use-case.ts';
import { ManageTriggerInstanceUseCase } from '../../../application/addons/triggers/manage-instance.use-case.ts';
import { TestTriggerScriptUseCase } from '../../../application/addons/triggers/test-trigger-script.use-case.ts';
import { missingTargetWarning } from '../../../application/addons/triggers/trigger-target-health.ts';
import { AddonException } from '../../../domain/addons/errors.ts';
import {
  PLATFORM_SUBSCRIPTION_DESCRIPTOR,
  PLATFORM_TRIGGER_OWNER,
} from '../../../domain/addons/platform-trigger.ts';
import { AddonCallPort } from '../../../domain/addons/ports/addon-call.port.ts';
import { AddonPackageCatalogPort } from '../../../domain/addons/ports/addon-package-catalog.port.ts';
import { BindingRepositoryPort } from '../../../domain/addons/ports/binding-repository.port.ts';
import { OrgAddonRepositoryPort } from '../../../domain/addons/ports/org-addon-repository.port.ts';
import type {
  TriggerInstancePatch,
  TriggerInstanceRow,
} from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import {
  assertScriptsAllowed,
  mergeTriggerConfig,
  normalizeTargetScripts,
} from '../../../domain/addons/trigger-config.ts';
import { EventCatalogPort } from '../../../domain/events/event-catalog.port.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import { actionsOf, kindOf, parseObject, toInstance } from './automation-admin.mapper.ts';
import {
  addonTitleOf,
  assertConnection,
  descriptorsOf,
  findDescriptor,
  requireDescriptor,
} from './automation-descriptor-catalog.ts';

function assertLive(row: TriggerInstanceRow): void {
  if (row.archivedAt !== null) {
    throw new AddonException(
      'invalid_params',
      409,
      `automation is archived: ${row.id}; restore it first (automation_lifecycle action "unarchive")`,
    );
  }
}

@Injectable()
export class AutomationAdminAdapter extends AutomationAdminPort {
  constructor(
    private readonly orgAddons: OrgAddonRepositoryPort,
    private readonly catalog: AddonPackageCatalogPort,
    private readonly bindings: BindingRepositoryPort,
    private readonly triggers: TriggerInstanceRepositoryPort,
    private readonly manage: ManageTriggerInstanceUseCase,
    private readonly scriptRunList: ListTriggerScriptRunsUseCase,
    private readonly scriptTest: TestTriggerScriptUseCase,
    private readonly calls: AddonCallPort,
    private readonly eventCatalog: EventCatalogPort,
    private readonly orgSettings: OrgSettingsPort,
  ) {
    super();
  }

  async orgContext(orgId: string): Promise<AutomationOrgContext> {
    return { timezone: (await this.orgSettings.load(orgId)).timezone };
  }

  async listKinds(orgId: string): Promise<AutomationTriggerKind[]> {
    const kinds: AutomationTriggerKind[] = [];
    for (const row of await this.orgAddons.list(orgId)) {
      if (!row.enabled) {
        continue;
      }
      const addonTitle = addonTitleOf(this.catalog, row.addonId, row.version);
      for (const descriptor of descriptorsOf(this.catalog, row.addonId, row.version)) {
        kinds.push(kindOf(row.addonId, addonTitle, descriptor));
      }
    }
    return kinds;
  }

  async list(orgId: string, options?: AutomationListOptions): Promise<AutomationInstance[]> {
    const rows = await this.triggers.list(orgId, undefined, {
      ...(options?.archived === undefined ? {} : { archived: options.archived }),
    });
    return await Promise.all(rows.map((row) => this.decorate(row)));
  }

  async get(orgId: string, instanceId: string): Promise<AutomationInstance | null> {
    const row = await this.triggers.find(orgId, instanceId);
    return row === null ? null : await this.decorate(row);
  }

  async create(orgId: string, input: AutomationCreateInput): Promise<AutomationInstance> {
    if ((input.addonId === undefined) !== (input.kind === undefined)) {
      throw new AddonException(
        'invalid_params',
        422,
        'addonId and kind must be provided together; omit both to create a platform event subscription',
      );
    }
    const addonId = input.addonId ?? PLATFORM_TRIGGER_OWNER;
    const kind = input.kind ?? PLATFORM_SUBSCRIPTION_DESCRIPTOR.kind;
    const descriptor = await requireDescriptor(
      { orgAddons: this.orgAddons, catalog: this.catalog },
      orgId,
      addonId,
      kind,
    );
    await assertConnection({ bindings: this.bindings }, orgId, addonId, descriptor);
    const target = normalizeTargetScripts(input.target);
    assertScriptsAllowed(descriptor, target);
    const config = mergeTriggerConfig(descriptor, {}, input.config ?? {});
    const created = await this.manage.create({
      orgId,
      addonId,
      triggerId: kind,
      label: input.label,
      config: config as JsonObject,
      ...(input.instructions === undefined ? {} : { instructions: input.instructions }),
      target,
      enabled: input.enabled ?? true,
      once: input.once ?? false,
      ...(input.originThreadId === undefined ? {} : { originThreadId: input.originThreadId }),
      ...(input.clientKey === undefined ? {} : { clientKey: input.clientKey }),
      actor: { kind: 'system', id: 'automations-pack' },
      actorUserId: null,
    });
    const instance = await this.decorate(created);
    return created.deduplicated === true ? { ...instance, deduplicated: true } : instance;
  }

  async update(orgId: string, input: AutomationUpdateInput): Promise<AutomationInstance> {
    const current = await this.require(orgId, input.instanceId);
    assertLive(current);
    const descriptor = await requireDescriptor(
      { orgAddons: this.orgAddons, catalog: this.catalog },
      orgId,
      current.addonId,
      current.triggerId,
    );
    await assertConnection({ bindings: this.bindings }, orgId, current.addonId, descriptor);
    const patch: TriggerInstancePatch = {};
    if (input.label !== undefined) {
      patch.label = input.label;
    }
    if (input.config !== undefined) {
      const config = mergeTriggerConfig(
        descriptor,
        parseObject(current.configJson) ?? {},
        input.config,
      );
      patch.configJson = JSON.stringify(config);
    }
    if (input.instructions !== undefined) {
      patch.instructions = input.instructions;
    }
    if (input.enabled !== undefined) {
      patch.enabled = input.enabled;
    }
    if (input.once !== undefined) {
      patch.once = input.once;
    }
    if (input.target !== undefined) {
      const target = normalizeTargetScripts(
        input.replaceTarget === true
          ? { ...input.target }
          : { ...(parseObject(current.targetJson) ?? {}), ...input.target },
      );
      assertScriptsAllowed(descriptor, target);
      patch.targetJson = JSON.stringify(target);
    }
    await this.manage.patch(orgId, input.instanceId, patch, input.originThreadId);
    return await this.decorate(await this.require(orgId, input.instanceId));
  }

  async setEnabled(orgId: string, instanceId: string, enabled: boolean): Promise<void> {
    await this.require(orgId, instanceId);
    if (enabled) {
      await this.manage.enable({ orgId, instanceId });
      return;
    }
    await this.manage.disable({ orgId, instanceId });
  }

  async remove(orgId: string, instanceId: string): Promise<void> {
    await this.require(orgId, instanceId);
    await this.manage.delete({ orgId, instanceId });
  }

  async archive(orgId: string, instanceId: string): Promise<void> {
    await this.require(orgId, instanceId);
    await this.manage.archive({ orgId, instanceId });
  }

  async restore(orgId: string, instanceId: string): Promise<void> {
    await this.require(orgId, instanceId);
    await this.manage.restore({ orgId, instanceId });
  }

  async action(
    orgId: string,
    instanceId: string,
    actionId: string,
    input?: Record<string, unknown>,
  ): Promise<unknown> {
    const row = await this.require(orgId, instanceId);
    assertLive(row);
    const descriptor = await requireDescriptor(
      { orgAddons: this.orgAddons, catalog: this.catalog },
      orgId,
      row.addonId,
      row.triggerId,
    );
    const action = descriptor.actions?.find((entry) => entry.id === actionId);
    if (action === undefined) {
      throw new AddonException(
        'invalid_params',
        422,
        `unknown action: ${actionId}; available: ${(descriptor.actions ?? [])
          .map((entry) => entry.id)
          .join(', ')}`,
      );
    }
    if (action.inputSchema !== undefined) {
      const issues = schemaValueIssues(input ?? {}, { ...action.inputSchema });
      if (issues.length > 0) {
        throw new AddonException(
          'invalid_params',
          422,
          `action input rejected: ${issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`,
        );
      }
    }
    return this.calls.triggerAction(orgId, row.addonId, {
      instanceId: row.id,
      kind: row.triggerId,
      action: actionId,
      ...(input === undefined ? {} : { input }),
    });
  }

  async scriptRuns(orgId: string, instanceId: string, limit: number) {
    const row = await this.require(orgId, instanceId);
    return await this.scriptRunList.execute({
      orgId,
      addonId: row.addonId,
      instanceId: row.id,
      limit,
    });
  }

  override async fires(orgId: string, input: AutomationFiresInput): Promise<TriggerFireLogEntry[]> {
    return await this.triggers.listFires(orgId, input.instanceId, input.limit ?? 20, {
      ...(input.outcome === undefined ? {} : { outcome: input.outcome }),
      ...(input.sinceMs === undefined ? {} : { sinceMs: input.sinceMs }),
    });
  }

  override async events(orgId: string): Promise<EventCatalogEntry[]> {
    return await this.eventCatalog.list(orgId);
  }

  async testScript(orgId: string, instanceId: string, input: AutomationScriptTestInput) {
    const row = await this.require(orgId, instanceId);
    const body = TriggerScriptTestRequestSchema.parse(input);
    return await this.scriptTest.execute({
      orgId,
      addonId: row.addonId,
      instanceId: row.id,
      body,
    });
  }

  private async require(orgId: string, instanceId: string): Promise<TriggerInstanceRow> {
    const row = await this.triggers.find(orgId, instanceId);
    if (row === null) {
      throw new AddonException('not_found', 404, `Trigger instance not found: ${instanceId}`);
    }
    return row;
  }

  private async decorate(row: TriggerInstanceRow): Promise<AutomationInstance> {
    const instance = toInstance(row);
    const health = await this.manage.targetHealth(row.orgId, row);
    const withTarget =
      health.missing && health.threadId !== null && row.archivedAt === null
        ? {
            ...instance,
            targetMissing: true,
            targetWarning: missingTargetWarning(row.enabled, health.threadId),
          }
        : instance;
    const descriptor = await findDescriptor(
      { orgAddons: this.orgAddons, catalog: this.catalog },
      row.orgId,
      row.addonId,
      row.triggerId,
    );
    const actions = descriptor === null ? [] : actionsOf(descriptor);
    return actions.length === 0 ? withTarget : { ...withTarget, actions };
  }
}
