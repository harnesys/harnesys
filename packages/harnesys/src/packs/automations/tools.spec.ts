import { describe, expect, test } from 'bun:test';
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
import { GATE_ARMS_SHAPE } from './gate-shape.ts';
import { automationsCapability } from './index.ts';
import { createAutomationTools } from './tools.ts';

const ctx = {} as ToolContext;

function scope(): CapabilityScope {
  return {
    orgId: 'org-1',
    agentId: 'agent-1',
    hostId: 'host-1',
    sourceIds: [],
    threadId: 'thread-1',
  };
}

class FakeAutomations extends AutomationAdminPort {
  readonly created: AutomationCreateInput[] = [];
  readonly updated: AutomationUpdateInput[] = [];
  readonly removed: string[] = [];
  readonly archived: string[] = [];
  readonly restored: string[] = [];
  readonly firesInputs: AutomationFiresInput[] = [];
  readonly eventsCalls: string[] = [];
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

  override async setEnabled(): Promise<void> {}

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

  override async scriptRuns(): Promise<TriggerScriptRunList> {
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

function targetKindOf(target: Record<string, unknown>): AutomationInstance['targetKind'] {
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

function toolsOf(port: AutomationAdminPort): Map<string, ToolDefinition> {
  return new Map(
    createAutomationTools({ automations: port, resolveScope: scope }).map((entry) => [
      entry.name,
      entry,
    ]),
  );
}

function propertyDescription(def: ToolDefinition | undefined, name: string): string | undefined {
  const input = def?.input as { properties?: Record<string, { description?: string }> } | undefined;
  return input?.properties?.[name]?.description;
}

describe('automations pack tools', () => {
  test('declared meta tools match the created tools', () => {
    const created = createAutomationTools({
      automations: new FakeAutomations(),
      resolveScope: scope,
    }).map((entry) => entry.name);
    expect(automationsCapability.meta.tools.map((entry) => entry.name)).toEqual(created);
  });

  test('create defaults to the calling thread and agent and acknowledges scripts', async () => {
    const port = new FakeAutomations();
    const create = toolsOf(port).get('automation_create');
    await create?.execute(
      {
        addonId: 'acme.one',
        kind: 'one.feed',
        label: 'Feed',
        targetKind: 'current',
        config: { query: 'x' },
        scripts: { pre: { script: { command: 'check.sh' } } },
      },
      ctx,
    );
    expect(port.created[0]?.target).toEqual({
      threadId: 'thread-1',
      agentId: 'agent-1',
      scripts: { pre: { script: { command: 'check.sh' } }, acknowledged: true },
    });
    expect(port.created[0]?.config).toEqual({ query: 'x' });
  });

  test('create without addonId and kind sends the platform subscription create', async () => {
    const port = new FakeAutomations();
    const create = toolsOf(port).get('automation_create');
    await create?.execute(
      {
        label: 'Issues watch',
        targetKind: 'current',
        config: { events: 'platform:issues:*', filters: '{"issue.status": "closed"}' },
      },
      ctx,
    );
    expect(port.created[0]).toEqual({
      label: 'Issues watch',
      target: { threadId: 'thread-1', agentId: 'agent-1' },
      config: { events: 'platform:issues:*', filters: '{"issue.status": "closed"}' },
    });
  });

  test('events tool lists the catalog for the org scope', async () => {
    const port = new FakeAutomations();
    const events = toolsOf(port).get('automation_events');
    const out = (await events?.execute({}, ctx)) as { items: EventCatalogEntry[] };
    expect(port.eventsCalls).toEqual(['org-1']);
    expect(out.items).toEqual([
      { name: 'platform:issues:changed', source: 'platform' },
      { name: 'acme.crm:deals:closed', source: { addonId: 'acme.crm', available: false } },
    ]);
  });

  test('fires tool forwards the filter and defaults the limit', async () => {
    const port = new FakeAutomations();
    const fires = toolsOf(port).get('automation_fires');
    const out = (await fires?.execute({ instanceId: 'ti-1' }, ctx)) as {
      items: TriggerFireLogEntry[];
    };
    expect(port.firesInputs).toEqual([{ instanceId: 'ti-1', limit: 20 }]);
    expect(out.items[0]).toMatchObject({
      instanceId: 'org-1/ti-1',
      outcome: 'fired',
      runId: 'run-9',
    });
    await fires?.execute({}, ctx);
    expect(port.firesInputs[1]).toEqual({ limit: 20 });
  });

  test('update with scripts alone sends only the scripts target patch', async () => {
    const port = new FakeAutomations();
    const update = toolsOf(port).get('automation_update');
    await update?.execute(
      { instanceId: 'ti-1', scripts: { post: { script: { command: 'report.sh' } } } },
      ctx,
    );
    expect(port.updated[0]?.target).toEqual({
      scripts: { post: { script: { command: 'report.sh' } }, acknowledged: true },
    });
  });

  test('action forwards the id and input to the add-on', async () => {
    const port = new FakeAutomations();
    const action = toolsOf(port).get('automation_action');
    const out = (await action?.execute(
      { instanceId: 'ti-1', action: 'deliveries', input: { limit: 5 } },
      ctx,
    )) as { action: string; result: unknown };
    expect(port.actions).toEqual([
      { instanceId: 'ti-1', action: 'deliveries', input: { limit: 5 } },
    ]);
    expect(out).toEqual({ action: 'deliveries', result: { ok: true } });
  });

  test('kind list filters by addonId', async () => {
    const list = toolsOf(new FakeAutomations()).get('automation_kind_list');
    const out = (await list?.execute({ addonId: 'acme.two' }, ctx)) as {
      items: AutomationTriggerKind[];
    };
    expect(out.items.map((entry) => entry.kind)).toEqual(['two.feed']);
  });

  test('delete requires confirm', async () => {
    const port = new FakeAutomations();
    const remove = toolsOf(port).get('automation_delete');
    const out = (await remove?.execute({ instanceId: 'ti-1', confirm: false }, ctx)) as {
      error?: string;
    };
    expect(out.error).toContain('confirm=true');
    expect(port.removed).toEqual([]);
  });

  test('scripts schema documents the gate arms and agent modes', () => {
    const tools = toolsOf(new FakeAutomations());
    for (const name of ['automation_create', 'automation_update']) {
      const description = propertyDescription(tools.get(name), 'scripts');
      expect(description).toContain(GATE_ARMS_SHAPE);
      expect(description).toContain('always|conditional|never');
    }
    const gate = propertyDescription(tools.get('automation_script_test'), 'gate');
    expect(gate).toContain(GATE_ARMS_SHAPE);
    expect(gate).toContain('passed|unmatched|not-applied');
  });

  test('create supports a workflow target with optional version and args', async () => {
    const port = new FakeAutomations();
    const create = toolsOf(port).get('automation_create');
    const result = (await create?.execute(
      {
        addonId: 'acme.one',
        kind: 'one.feed',
        label: 'Nightly workflow',
        targetKind: 'workflow',
        workflowId: 'wf-1',
        workflowVersion: 'ver-1',
        args: { repo: '{{payload.repo}}' },
        config: { cron: '0 2 * * *' },
      },
      ctx,
    )) as { delivery: { kind: string } };
    expect(port.created[0]?.target).toEqual({
      kind: 'workflow',
      workflowId: 'wf-1',
      workflowVersion: 'ver-1',
      args: { repo: '{{payload.repo}}' },
    });
    expect(result.delivery.kind).toBe('workflow');
  });

  test('workflow target rejects missing workflowId and conflicting target fields', async () => {
    const port = new FakeAutomations();
    const create = toolsOf(port).get('automation_create');
    const missing = (await create?.execute(
      { label: 'Broken', targetKind: 'workflow' },
      ctx,
    )) as { error?: string };
    expect(missing.error).toContain('workflowId');
    const conflict = (await create?.execute(
      { label: 'Broken', targetKind: 'workflow', workflowId: 'wf-1', threadId: 'thread-2' },
      ctx,
    )) as { error?: string };
    expect(conflict.error).toContain('omit threadId');
    const foreign = (await create?.execute(
      { label: 'Broken', targetKind: 'current', workflowId: 'wf-1' },
      ctx,
    )) as { error?: string };
    expect(foreign.error).toContain('belong to targetKind "workflow"');
    expect(port.created).toHaveLength(0);
  });

  test('update with targetKind workflow replaces the target wholesale', async () => {
    const port = new FakeAutomations();
    const update = toolsOf(port).get('automation_update');
    await update?.execute(
      {
        instanceId: 'ti-1',
        targetKind: 'workflow',
        workflowId: 'wf-1',
        args: { issue: '{{payload.issueId}}' },
      },
      ctx,
    );
    expect(port.updated[0]).toMatchObject({
      target: { kind: 'workflow', workflowId: 'wf-1', args: { issue: '{{payload.issueId}}' } },
      replaceTarget: true,
    });
  });
});
