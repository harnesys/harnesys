import { describe, expect, test } from 'bun:test';
import { defaultGateForTool } from '../../application/permissions.ts';
import { validateToolInput } from '../../application/tool-registry.ts';
import { toolActionNames } from '../../domain/tool-actions.ts';
import { toolSideEffectFor } from '../../ports/tools.ts';
import { ctx, FakeAutomations, toolsOf } from './tools-test-fixtures.ts';

describe('automation unified tool', () => {
  test('is one flat action enum with no retired tools removed', async () => {
    const port = new FakeAutomations();
    const tools = toolsOf(port);
    const unified = tools.get('automation');
    if (!unified) {
      throw new Error('automation missing');
    }
    for (const legacy of [
      'automation_kind_list',
      'automation_list',
      'automation_get',
      'automation_create',
      'automation_update',
      'automation_action',
      'automation_lifecycle',
      'automation_logs',
      'automation_script_test',
    ]) {
      expect(tools.has(legacy)).toBe(true);
    }
    const input = unified.input as {
      oneOf?: unknown;
      required?: unknown;
      additionalProperties?: unknown;
      properties: Record<string, Record<string, unknown>>;
    };
    expect(input.oneOf).toBeUndefined();
    expect(input.required).toEqual(['action']);
    expect(input.additionalProperties).toBe(false);
    expect(input.properties.action?.enum).toEqual([
      'kind_list',
      'list',
      'get',
      'create',
      'update',
      'invoke',
      'set_enabled',
      'archive',
      'unarchive',
      'delete',
      'events',
      'fires',
      'script_runs',
      'script_test',
    ]);
    expect(toolActionNames(unified.input)).toEqual(input.properties.action?.enum as string[]);
    expect(validateToolInput(unified.input, { action: 'kind_list', addonId: 'acme.one' }).ok).toBe(
      true,
    );
    expect(
      validateToolInput(unified.input, {
        action: 'create',
        label: 'Feed',
        targetKind: 'current',
      }).ok,
    ).toBe(true);
    expect(
      validateToolInput(unified.input, {
        action: 'fires',
        instanceId: 'ti-1',
        limit: 100,
        outcome: 'failed',
      }).ok,
    ).toBe(true);
    expect(validateToolInput(unified.input, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(unified.input, {}).ok).toBe(false);
    expect(validateToolInput(unified.input, { action: 'kind_list', unknown: true }).ok).toBe(false);
  });

  test('keeps full schema structure and enums but strips field descriptions and points at the skill', () => {
    const tool = toolsOf(new FakeAutomations()).get('automation');
    if (!tool) {
      throw new Error('automation missing');
    }
    const schema = tool.input as {
      properties?: Record<string, Record<string, unknown>>;
      description?: unknown;
    };
    expect(schema.description).toBeUndefined();
    const walk = (value: unknown, path: string): void => {
      if (Array.isArray(value)) {
        for (let index = 0; index < value.length; index += 1) {
          walk(value[index], `${path}[${index}]`);
        }
        return;
      }
      if (value === null || typeof value !== 'object') {
        return;
      }
      for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        expect(key).not.toBe('description');
        walk(entry, `${path}.${key}`);
      }
    };
    walk(schema, 'input');
    expect(schema.properties?.workspace?.oneOf).toBeArray();
    expect(
      (schema.properties?.scripts?.properties as Record<string, unknown> | undefined)?.agent,
    ).toMatchObject({ enum: ['always', 'conditional', 'never'] });
    expect((schema.properties?.items?.items as Record<string, unknown> | undefined)?.type).toBe(
      'object',
    );
    expect(tool.description).toContain('Load the automations skill');
    expect(tool.description).toContain('references/tool-reference.md');
    expect(tool.description.length).toBeLessThan(1200);
  });

  test('read actions allow, writes and deletes ask, delete is destructive', () => {
    const tool = toolsOf(new FakeAutomations()).get('automation');
    if (!tool) {
      throw new Error('automation missing');
    }
    expect(toolSideEffectFor(tool, { action: 'list' })).toBe('read');
    expect(toolSideEffectFor(tool, { action: 'fires' })).toBe('read');
    expect(toolSideEffectFor(tool, { action: 'create', label: 'A', targetKind: 'current' })).toBe(
      'write',
    );
    expect(toolSideEffectFor(tool, { action: 'set_enabled', instanceId: 'ti-1' })).toBe('write');
    expect(toolSideEffectFor(tool, { action: 'delete', instanceId: 'ti-1' })).toBe('destructive');
    for (const action of ['kind_list', 'list', 'get', 'events', 'fires', 'script_runs']) {
      expect(defaultGateForTool(tool, { action, instanceId: 'ti-1' })).toBe('allow');
    }
    for (const action of [
      'create',
      'update',
      'invoke',
      'set_enabled',
      'archive',
      'unarchive',
      'delete',
      'script_test',
    ]) {
      expect(defaultGateForTool(tool, { action, instanceId: 'ti-1' })).toBe('ask');
    }
  });

  test('routes every action to the matching standalone operation', async () => {
    const port = new FakeAutomations();
    const tool = toolsOf(port).get('automation');
    if (!tool) {
      throw new Error('automation missing');
    }
    const kinds = (await tool.execute({ action: 'kind_list', addonId: 'acme.two' }, ctx)) as {
      items: Array<{ kind: string }>;
    };
    expect(kinds.items.map((entry) => entry.kind)).toEqual(['two.feed']);
    const created = (await tool.execute(
      {
        action: 'create',
        addonId: 'acme.one',
        kind: 'one.feed',
        label: 'Feed',
        targetKind: 'current',
        config: { query: 'x' },
      },
      ctx,
    )) as { ok?: boolean; instance?: { label: string } };
    expect(created.ok).toBe(true);
    expect(created.instance?.label).toBe('Feed');
    expect(port.created[0]?.config).toEqual({ query: 'x' });
    await tool.execute({ action: 'update', instanceId: 'ti-1', label: 'Renamed' }, ctx);
    expect(port.updated[0]?.label).toBe('Renamed');
    const action = (await tool.execute(
      { action: 'invoke', instanceId: 'ti-1', operation: 'deliveries', input: { limit: 5 } },
      ctx,
    )) as { action: string; result: unknown };
    expect(action).toEqual({ action: 'deliveries', result: { ok: true } });
    expect(port.actions).toEqual([
      { instanceId: 'ti-1', action: 'deliveries', input: { limit: 5 } },
    ]);
    expect(
      await tool.execute({ action: 'set_enabled', instanceId: 'ti-1', enabled: false }, ctx),
    ).toEqual({ ok: true, instanceId: 'ti-1', enabled: false });
    expect(port.enabledCalls).toEqual([{ instanceId: 'ti-1', enabled: false }]);
    expect(await tool.execute({ action: 'archive', instanceId: 'ti-1' }, ctx)).toEqual({
      ok: true,
      instanceId: 'ti-1',
      archived: true,
    });
    expect(await tool.execute({ action: 'unarchive', instanceId: 'ti-1' }, ctx)).toEqual({
      ok: true,
      instance: null,
      archived: false,
    });
    expect(
      await tool.execute({ action: 'delete', instanceId: 'ti-1', confirm: true }, ctx),
    ).toEqual({ ok: true, instanceId: 'ti-1', deleted: true });
    expect(port.removed).toEqual(['ti-1']);
    const events = (await tool.execute({ action: 'events' }, ctx)) as {
      items: Array<{ name: string }>;
    };
    expect(events.items[0]?.name).toBe('platform:issues:changed');
    const fires = (await tool.execute({ action: 'fires', instanceId: 'ti-1' }, ctx)) as {
      items: unknown[];
    };
    expect(fires.items).toHaveLength(1);
    expect(port.firesInputs[0]).toEqual({ instanceId: 'ti-1', limit: 20 });
    const runs = (await tool.execute(
      { action: 'script_runs', instanceId: 'ti-1', limit: 5 },
      ctx,
    )) as { items: unknown[] };
    expect(runs).toEqual({ items: [] });
    expect(port.scriptRunsInputs).toEqual([{ orgId: 'org-1', instanceId: 'ti-1', limit: 5 }]);
    const scripted = (await tool.execute(
      { action: 'script_test', instanceId: 'ti-1', script: { command: 'true' } },
      ctx,
    )) as { status?: string };
    expect(scripted.status).toBe('ok');
  });

  test('rejects unknown actions, missing fields, extra fields and bad log limits', async () => {
    const tool = toolsOf(new FakeAutomations()).get('automation');
    if (!tool) {
      throw new Error('automation missing');
    }
    const run = async (input: Record<string, unknown>) =>
      (await tool.execute(input, ctx)) as { error?: string };
    expect((await run({ action: 'bogus' })).error).toContain('unknown action: "bogus"');
    expect((await run({ action: 'get' })).error).toContain('requires instanceId');
    expect((await run({ action: 'invoke', instanceId: 'ti-1' })).error).toContain(
      'requires operation',
    );
    expect((await run({ action: 'script_test', instanceId: 'ti-1' })).error).toContain(
      'requires script',
    );
    expect((await run({ action: 'get', instanceId: 'ti-1', label: 'x' })).error).toContain(
      'does not accept label',
    );
    expect((await run({ action: 'kind_list', label: 'x' })).error).toContain(
      'does not accept label',
    );
    expect((await run({ action: 'fires', limit: 101 })).error).toContain('limit must be 1..100');
    expect((await run({ action: 'delete', instanceId: 'ti-1', confirm: false })).error).toContain(
      'confirm=true',
    );
  });
});
