import { describe, expect, test } from 'bun:test';
import type {
  EventCatalogEntry,
  TriggerFireLogEntry,
  TriggerScriptRunList,
  TriggerScriptTestResponse,
} from '@harnesys/contracts';
import type { LlmNote, LlmNoteProvider } from '../../application/llm-notes.ts';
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
  return { orgId: 'org-1', agentId: 'agent-1', sourceIds: [], threadId: 'thread-1' };
}

class FakeAutomations extends AutomationAdminPort {
  readonly created: AutomationCreateInput[] = [];
  readonly updated: AutomationUpdateInput[] = [];
  readonly removed: string[] = [];
  readonly firesInputs: AutomationFiresInput[] = [];
  readonly eventsCalls: string[] = [];
  readonly actions: Array<{ instanceId: string; action: string; input?: Record<string, unknown> }> =
    [];

  override listKinds(): AutomationTriggerKind[] {
    return [
      { addonId: 'acme.one', addonTitle: 'One', kind: 'one.feed', title: 'Feed' },
      { addonId: 'acme.two', addonTitle: 'Two', kind: 'two.feed', title: 'Feed' },
    ];
  }

  override list(): AutomationInstance[] {
    return [];
  }

  override get(): AutomationInstance | null {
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

  override scriptRuns(): TriggerScriptRunList {
    return { items: [] };
  }

  override events(orgId: string): Promise<EventCatalogEntry[]> {
    this.eventsCalls.push(orgId);
    return Promise.resolve([
      { name: 'platform:issues:updated', title: 'Issue updated', source: 'platform' },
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

function instanceOf(input: AutomationCreateInput): AutomationInstance {
  return {
    instanceId: 'ti-1',
    addonId: input.addonId ?? 'platform',
    kind: input.kind ?? 'subscription',
    label: input.label,
    enabled: input.enabled ?? true,
    instructions: input.instructions ?? '',
    config: input.config ?? {},
    target: input.target,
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

const NOTE_CTX = {
  agentId: 'agent-1',
  runId: 'run-1',
  sessionId: 'session-1',
  nodeId: 'node-1',
  steps: 0,
  state: {},
};

function providersOf(notes: LlmNoteProvider | LlmNoteProvider[] | undefined): LlmNoteProvider[] {
  if (notes === undefined) {
    return [];
  }
  return Array.isArray(notes) ? notes : [notes];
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
      { name: 'platform:issues:updated', title: 'Issue updated', source: 'platform' },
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

  test('the automations note gates the load_skill hint on the skills catalog', async () => {
    const output = automationsCapability.create({
      ports: { automations: new FakeAutomations() },
      spec: {},
      scope: scope(),
    });
    const lists = await Promise.all(providersOf(output.notes).map((entry) => entry(NOTE_CTX)));
    const text = lists
      .flat()
      .map((note: LlmNote) => note.text)
      .join('\n');
    expect(text).toContain('When "automations" is listed in your available-skills catalog');
    expect(text).not.toContain('When the automations skill is enabled for you');
  });
});
