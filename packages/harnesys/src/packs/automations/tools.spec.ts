import { describe, expect, test } from 'bun:test';
import type { EventCatalogEntry, TriggerFireLogEntry } from '@harnesys/contracts';
import type { AutomationTriggerKind } from '../../ports/automation-admin.ts';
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
});
