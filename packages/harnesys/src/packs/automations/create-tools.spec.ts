import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import { createAutomationTools } from './tools.ts';
import { ctx, FakeAutomations, toolsOf } from './tools-test-fixtures.ts';

describe('automation_create single and batch input', () => {
  test('exposes only automation_create, not the retired create_many name', () => {
    const names = createAutomationTools({
      automations: new FakeAutomations(),
      resolveScope: () => ({
        orgId: 'org-1',
        agentId: 'agent-1',
        hostId: 'host-1',
        sourceIds: [],
        threadId: 'thread-1',
      }),
    }).map((entry) => entry.name);
    expect(names).toContain('automation_create');
    expect(names).not.toContain('automation_create_many');
  });

  test('create schema is one flat input with an items batch and no oneOf', () => {
    const create = toolsOf(new FakeAutomations()).get('automation_create');
    if (!create) {
      throw new Error('automation_create missing');
    }
    const input = create.input as {
      oneOf?: unknown;
      anyOf?: unknown;
      allOf?: unknown;
      required?: unknown;
      properties: Record<string, Record<string, unknown>>;
    };
    expect(input.oneOf).toBeUndefined();
    expect(input.anyOf).toBeUndefined();
    expect(input.allOf).toBeUndefined();
    expect(input.required).toBeUndefined();
    expect(input.properties.items?.type).toBe('array');
    expect(input.properties.items?.minItems).toBe(1);
    expect(input.properties.items?.maxItems).toBe(20);
    expect(validateToolInput(create.input, {}).ok).toBe(false);
    expect(validateToolInput(create.input, { unknown: true }).ok).toBe(false);
    expect(validateToolInput(create.input, { items: [] }).ok).toBe(false);
    expect(
      validateToolInput(create.input, {
        items: Array.from({ length: 21 }, () => ({ label: 'A', targetKind: 'current' })),
      }).ok,
    ).toBe(false);
    expect(validateToolInput(create.input, { label: 'Feed', targetKind: 'current' }).ok).toBe(true);
    expect(
      validateToolInput(create.input, {
        items: [{ label: 'A', targetKind: 'current' }],
      }).ok,
    ).toBe(true);
  });

  test('create batch runs items independently and preserves partial errors', async () => {
    const port = new FakeAutomations();
    const create = toolsOf(port).get('automation_create');
    const out = (await create?.execute(
      {
        items: [
          { addonId: 'acme.one', kind: 'one.feed', label: 'A', targetKind: 'current' },
          { label: 'Broken', targetKind: 'workflow' },
          { addonId: 'acme.one', kind: 'one.feed', label: 'B', targetKind: 'current' },
        ],
      },
      ctx,
    )) as {
      created: number;
      deduplicated: number;
      items: Array<{ ok: boolean; label?: string; error?: string }>;
    };
    expect(out.created).toBe(2);
    expect(out.deduplicated).toBe(0);
    expect(port.created.map((item) => item.label)).toEqual(['A', 'B']);
    expect(out.items[0]).toMatchObject({ ok: true });
    expect(out.items[1]).toMatchObject({ ok: false, label: 'Broken' });
    expect(out.items[1]?.error).toContain('workflowId');
    expect(out.items[2]).toMatchObject({ ok: true });
  });

  test('create batch validates every item before creating any and counts deduplicated items', async () => {
    const port = new FakeAutomations();
    const baseCreate = port.create.bind(port);
    port.create = async (orgId, input) => {
      const instance = await baseCreate(orgId, input);
      return input.clientKey === 'dup' ? { ...instance, deduplicated: true } : instance;
    };
    const create = toolsOf(port).get('automation_create');
    const invalid = (await create?.execute(
      {
        items: [
          { label: 'Good', targetKind: 'current' },
          { label: 'Bad', targetKind: 'current', unknownField: true },
        ],
      },
      ctx,
    )) as { error?: string };
    expect(invalid.error).toContain('items[1]');
    expect(invalid.error).toContain('unknownField');
    expect(port.created).toEqual([]);
    const missingLabel = (await create?.execute(
      { items: [{ label: 'Good', targetKind: 'current' }, { targetKind: 'current' }] },
      ctx,
    )) as { error?: string };
    expect(missingLabel.error).toContain('items[1]');
    expect(missingLabel.error).toContain('label');
    expect(port.created).toEqual([]);
    const out = (await create?.execute(
      {
        items: [
          { label: 'Once', targetKind: 'current', clientKey: 'dup' },
          { label: 'Twice', targetKind: 'current' },
        ],
      },
      ctx,
    )) as {
      created: number;
      deduplicated: number;
      items: Array<{ ok: boolean; deduplicated?: boolean }>;
    };
    expect(out.created).toBe(1);
    expect(out.deduplicated).toBe(1);
    expect(out.items[0]).toMatchObject({ ok: true, deduplicated: true });
    expect(out.items[1]).toMatchObject({ ok: true });
  });

  test('create rejects empty, mixed, and incomplete input with clear errors', async () => {
    const port = new FakeAutomations();
    const create = toolsOf(port).get('automation_create');
    const run = async (input: unknown) =>
      (await create?.execute(input as Record<string, unknown>, ctx)) as { error?: string };
    expect((await run({})).error).toContain('label');
    expect((await run({ label: 'Only label' })).error).toContain('targetKind');
    expect((await run({ targetKind: 'current' })).error).toContain('label');
    expect((await run({ items: [] })).error).toContain('items');
    expect(
      (await run({ items: [{ label: 'A', targetKind: 'current' }], label: 'Mixed' })).error,
    ).toContain('cannot mix items');
    expect((await run({ items: 'nope' })).error).toContain('items');
    expect(port.created).toEqual([]);
  });
});
