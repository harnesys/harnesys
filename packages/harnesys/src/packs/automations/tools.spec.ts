import { describe, expect, test } from 'bun:test';
import type { EventCatalogEntry, TriggerFireLogEntry } from '@harnesys/contracts';
import { validateToolInput } from '../../application/tool-registry.ts';
import type {
  AutomationInstance,
  AutomationListOptions,
  AutomationTriggerKind,
} from '../../ports/automation-admin.ts';
import { GATE_ARMS_SHAPE } from './gate-shape.ts';
import { automationsCapability } from './index.ts';
import { createAutomationTools } from './tools.ts';
import {
  ctx,
  FakeAutomations,
  propertyDescription,
  scope,
  toolsOf,
} from './tools-test-fixtures.ts';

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

  test('kind list paginates and compacts filtered kinds', async () => {
    const kind = (overrides: Partial<AutomationTriggerKind>): AutomationTriggerKind => ({
      addonId: 'acme.one',
      addonTitle: 'One',
      kind: 'one.a',
      title: 'A',
      ...overrides,
    });
    class KindPort extends FakeAutomations {
      override async listKinds(): Promise<AutomationTriggerKind[]> {
        return [
          kind({
            description: 'desc a',
            configFields: [{ name: 'q' }],
            connection: 'conn',
            standard: { supported: true },
            limits: { max: 1 },
            actions: [{ id: 'act', title: 'Action' }],
          }),
          kind({ kind: 'one.b', title: 'B' }),
          kind({ addonId: 'acme.two', addonTitle: 'Two', kind: 'two.a', title: 'C' }),
        ];
      }
    }
    const list = toolsOf(new KindPort()).get('automation_kind_list');
    interface Out {
      items: AutomationTriggerKind[];
      org: { timezone: string };
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    }
    const run = async (input: object) => (await list?.execute(input, ctx)) as Out;
    const first = await run({ addonId: 'acme.one', limit: 1 });
    expect(first.items.map((entry) => entry.kind)).toEqual(['one.a']);
    expect(first.items[0]?.configFields).toEqual([{ name: 'q' }]);
    expect(first).toMatchObject({
      org: { timezone: 'UTC' },
      count: 1,
      total: 2,
      offset: 0,
      limit: 1,
      nextOffset: 1,
    });
    const second = await run({ addonId: 'acme.one', limit: 1, offset: 1 });
    expect(second.items.map((entry) => entry.kind)).toEqual(['one.b']);
    expect(second).toMatchObject({ count: 1, total: 2, offset: 1, limit: 1 });
    expect(second.nextOffset).toBeUndefined();
    const defaults = await run({});
    expect(defaults).toMatchObject({ count: 3, total: 3, offset: 0, limit: 50 });
    const compactFirst = await run({ compact: true, limit: 1 });
    expect(compactFirst.items[0]).toEqual({
      addonId: 'acme.one',
      addonTitle: 'One',
      kind: 'one.a',
      title: 'A',
      description: 'desc a',
    });
    const compactSecond = await run({ compact: true, limit: 1, offset: 1 });
    expect(compactSecond.items[0]).toEqual({
      addonId: 'acme.one',
      addonTitle: 'One',
      kind: 'one.b',
      title: 'B',
    });
  });

  test('automation_list paginates, filters archived and compacts delivery warnings', async () => {
    const instance = (
      instanceId: string,
      label: string,
      target: Record<string, unknown>,
    ): AutomationInstance => ({
      instanceId,
      addonId: 'acme.one',
      kind: 'one.feed',
      label,
      enabled: true,
      once: false,
      archivedAt: null,
      instructions: `instructions ${instanceId}`,
      config: { query: instanceId },
      target,
      targetKind: 'thread',
      channel: null,
      actions: [{ id: 'act', title: 'Action' }],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    const live = [
      instance('i1', 'One', { threadId: 'thread-1', agentId: 'agent-1' }),
      instance('i2', 'Two', { threadId: 'thread-9', agentId: 'agent-9' }),
      instance('i3', 'Three', { threadId: 'thread-3', agentId: 'agent-3' }),
    ];
    const archived = [instance('a1', 'Archived', { threadId: 'thread-1', agentId: 'agent-1' })];
    class ListPort extends FakeAutomations {
      lastOptions?: AutomationListOptions;
      override async list(
        _orgId?: string,
        options?: AutomationListOptions,
      ): Promise<AutomationInstance[]> {
        this.lastOptions = options;
        return options?.archived === true ? archived : live;
      }
    }
    const port = new ListPort();
    const list = toolsOf(port).get('automation_list');
    interface Out {
      items: Array<Record<string, unknown>>;
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    }
    const run = async (input: object) => (await list?.execute(input, ctx)) as Out;
    const page = await run({ limit: 1, offset: 1 });
    expect(page.items.map((row) => row.instanceId)).toEqual(['i2']);
    expect(page.items[0]?.instructions).toBe('instructions i2');
    expect(page.items[0]?.config).toEqual({ query: 'i2' });
    expect(page.items[0]?.delivery).toMatchObject({ kind: 'thread', threadId: 'thread-9' });
    const warning = (page.items[0]?.delivery as { warning?: string } | undefined)?.warning;
    expect(warning).toContain('not you in this chat');
    expect(page).toMatchObject({ count: 1, total: 3, offset: 1, limit: 1, nextOffset: 2 });
    const last = await run({ limit: 2, offset: 1 });
    expect(last.items.map((row) => row.instanceId)).toEqual(['i2', 'i3']);
    expect(last).toMatchObject({ count: 2, total: 3, offset: 1, limit: 2 });
    expect(last.nextOffset).toBeUndefined();
    const defaults = await run({});
    expect(defaults).toMatchObject({ count: 3, total: 3, offset: 0, limit: 50 });
    const arch = await run({ archived: true });
    expect(port.lastOptions).toEqual({ archived: true });
    expect(arch.items.map((row) => row.instanceId)).toEqual(['a1']);
    const compact = await run({ compact: true, limit: 2 });
    expect(compact.items[0]).toEqual({
      instanceId: 'i1',
      addonId: 'acme.one',
      kind: 'one.feed',
      label: 'One',
      enabled: true,
      once: false,
      archivedAt: null,
      targetKind: 'thread',
      delivery: {
        kind: 'thread',
        threadId: 'thread-1',
        agentId: 'agent-1',
        runsInThisThread: true,
        runsThisAgent: true,
      },
    });
    const compactWarning = (compact.items[1]?.delivery as { warning?: string } | undefined)
      ?.warning;
    expect(compactWarning).toContain('not you in this chat');
  });

  test('automation list schemas accept pagination/compact and reject unknown or invalid params', () => {
    const tools = toolsOf(new FakeAutomations());
    for (const name of ['automation_kind_list', 'automation_list']) {
      const tool = tools.get(name);
      if (!tool) {
        throw new Error(`${name} missing`);
      }
      expect(validateToolInput(tool.input, { compact: true, limit: 10, offset: 0 }).ok).toBe(true);
      expect(validateToolInput(tool.input, { unknown: true }).ok).toBe(false);
      expect(validateToolInput(tool.input, { compact: 'yes' }).ok).toBe(false);
      expect(validateToolInput(tool.input, { limit: 0 }).ok).toBe(false);
      expect(validateToolInput(tool.input, { limit: 201 }).ok).toBe(false);
      expect(validateToolInput(tool.input, { offset: -1 }).ok).toBe(false);
    }
  });
});
