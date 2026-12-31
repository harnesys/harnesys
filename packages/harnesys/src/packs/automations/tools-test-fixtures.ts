import type {
  EventCatalogEntry,
  TriggerFireLogEntry,
  TriggerScriptRunList,
  TriggerScriptTestResponse,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  AutomationCreateInput,
  AutomationFiresInput,
  AutomationInstance,
  AutomationTriggerKind,
  AutomationUpdateInput,
} from '../../ports/automation-admin.ts';
import { AutomationAdminPort } from '../../ports/automation-admin.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { createAutomationTools } from './tools.ts';

export const ctx = {} as ToolContext;

export function scope(): CapabilityScope {
  return {
    orgId: 'org-1',
    agentId: 'agent-1',
    hostId: 'host-1',
    sourceIds: [],
    threadId: 'thread-1',
  };
}

export class FakeAutomations extends AutomationAdminPort {
  readonly created: AutomationCreateInput[] = [];
  readonly updated: AutomationUpdateInput[] = [];
  readonly removed: string[] = [];
  readonly archived: string[] = [];
  readonly restored: string[] = [];
  readonly enabledCalls: Array<{ instanceId: string; enabled: boolean }> = [];
  readonly firesInputs: AutomationFiresInput[] = [];
  readonly eventsCalls: string[] = [];
  readonly scriptRunsInputs: Array<{ orgId: string; instanceId: string; limit: number }> = [];
  readonly actions: Array<{ instanceId: string; action: string; input?: Record<string, unknown> }> =
    [];

  override async listKinds(): Promise<AutomationTriggerKind[]> {
    return [
      { addonId: 'acme.one', addonTitle: 'One', kind: 'one.feed', title: 'Feed' },
      { addonId: 'acme.two', addonTitle: 'Two', kind: 'two.feed', title: 'Feed' },
    ];
  }

  override async list(): Promise<AutomationInstance[]> {
    return [];
  }

  override async orgContext(): Promise<{ timezone: string }> {
    return { timezone: 'UTC' };
  }

  override async get(): Promise<AutomationInstance | null> {
    return null;
  }

  override async create(_orgId: string, input: AutomationCreateInput): Promise<AutomationInstance> {
    this.created.push(input);
    return instanceOf(input);
  }

  override async update(_orgId: string, input: AutomationUpdateInput): Promise<AutomationInstance> {
    this.updated.push(input);
    return instanceOf({
      addonId: 'acme.one',
      kind: 'one.feed',
      label: input.label ?? 'Feed',
      target: input.target ?? {},
    });
  }

  override async setEnabled(_orgId: string, instanceId: string, enabled: boolean): Promise<void> {
    this.enabledCalls.push({ instanceId, enabled });
  }

  override async archive(_orgId: string, instanceId: string): Promise<void> {
    this.archived.push(instanceId);
  }

  override async restore(_orgId: string, instanceId: string): Promise<void> {
    this.restored.push(instanceId);
  }

  override async remove(_orgId: string, instanceId: string): Promise<void> {
    this.removed.push(instanceId);
  }

  override async action(
    _orgId: string,
    instanceId: string,
    action: string,
    input?: Record<string, unknown>,
  ): Promise<unknown> {
    this.actions.push({ instanceId, action, ...(input === undefined ? {} : { input }) });
    return { ok: true };
  }

  override async scriptRuns(
    orgId: string,
    instanceId: string,
    limit: number,
  ): Promise<TriggerScriptRunList> {
    this.scriptRunsInputs.push({ orgId, instanceId, limit });
    return { items: [] };
  }

  override events(orgId: string): Promise<EventCatalogEntry[]> {
    this.eventsCalls.push(orgId);
    return Promise.resolve([
      { name: 'platform:issues:changed', source: 'platform' },
      {
        name: 'acme.crm:deals:closed',
        source: { addonId: 'acme.crm', available: false },
      },
    ]);
  }

  override fires(_orgId: string, input: AutomationFiresInput): Promise<TriggerFireLogEntry[]> {
    this.firesInputs.push(input);
    return Promise.resolve([
      {
        instanceId: 'org-1/ti-1',
        runKey: 'rk-1',
        outcome: 'fired',
        reason: null,
        runId: 'run-9',
        title: 'Example trigger title',
        summary: 'Example trigger summary',
        firedAt: 1000,
      },
    ]);
  }

  override async testScript(): Promise<TriggerScriptTestResponse> {
    return {
      status: 'ok',
      exitCode: 0,
      durationMs: 1,
      cwd: '/tmp',
      gateVerdict: 'not-applied',
      stdout: '',
      stderr: '',
    };
  }
}

type AutomationTargetKind = 'thread' | 'script' | 'notify' | 'workflow';

function targetKindOf(target: Record<string, unknown>): AutomationTargetKind {
  if (target.kind === 'notify' || target.kind === 'script' || target.kind === 'workflow') {
    return target.kind;
  }
  return 'thread';
}

function instanceOf(input: AutomationCreateInput): AutomationInstance {
  return {
    instanceId: 'ti-1',
    addonId: input.addonId ?? 'platform',
    kind: input.kind ?? 'subscription',
    label: input.label,
    enabled: input.enabled ?? true,
    once: input.once ?? false,
    archivedAt: null,
    instructions: input.instructions ?? '',
    config: input.config ?? {},
    target: input.target,
    targetKind: targetKindOf(input.target),
    createdAt: '',
    updatedAt: '',
  };
}

export function toolsOf(port: AutomationAdminPort): Map<string, ToolDefinition> {
  return new Map(
    createAutomationTools({ automations: port, resolveScope: scope }).map((entry) => [
      entry.name,
      entry,
    ]),
  );
}

export function propertyDescription(
  def: ToolDefinition | undefined,
  name: string,
): string | undefined {
  const input = def?.input as { properties?: Record<string, { description?: string }> } | undefined;
  return input?.properties?.[name]?.description;
}
