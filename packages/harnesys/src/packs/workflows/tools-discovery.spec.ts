import { describe, expect, test } from 'bun:test';
import {
  ctx,
  FakePort,
  toolOf,
  VERSION_ID,
  WORKFLOW_ID,
  workflowDefinition,
  workflowVersion,
} from './tools-test-fixtures.ts';

describe('workflow discovery tools', () => {
  test('workflow_def action list returns summary rows by default and full definitions with detail:true', async () => {
    const port = new FakePort();
    const version = workflowVersion();
    port.workflowItems = [
      workflowDefinition({
        activeVersionId: VERSION_ID,
        draftVersionId: VERSION_ID,
        latestVersionNumber: 1,
        versionCount: 1,
        runCount: 2,
        activeVersion: version,
        draft: version,
      }),
    ];
    const tool = toolOf(port, 'workflow_def');

    const summary = (await tool.execute({ action: 'list' }, ctx)) as {
      items: Array<Record<string, unknown>>;
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(summary.count).toBe(1);
    expect(summary.total).toBe(1);
    expect(summary.offset).toBe(0);
    expect(summary.limit).toBe(50);
    expect(summary.nextOffset).toBeUndefined();
    expect(summary.items).toHaveLength(1);
    const row = summary.items[0] ?? {};
    expect(row).not.toHaveProperty('activeVersion');
    expect(row).not.toHaveProperty('draft');
    expect(row.id).toBe(WORKFLOW_ID);
    expect(row.slug).toBe('audit');
    expect(row.name).toBe('Audit');
    expect(row.activeVersionId).toBe(VERSION_ID);
    expect(row.draftVersionId).toBe(VERSION_ID);
    expect(row.latestVersionNumber).toBe(1);
    expect(row.versionCount).toBe(1);
    expect(row.runCount).toBe(2);
    expect(row.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(row.updatedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(JSON.stringify(summary)).not.toContain('"spec"');

    const detailed = (await tool.execute({ action: 'list', detail: true }, ctx)) as {
      items: Array<Record<string, unknown>>;
    };
    expect(detailed.items).toHaveLength(1);
    expect(detailed.items[0]?.activeVersion).toBeDefined();
    expect(detailed.items[0]?.draft).toBeDefined();
    expect(JSON.stringify(detailed)).toContain('"spec"');
  });

  test('workflow_def action list sorts, paginates with total/nextOffset, and rejects invalid args', async () => {
    const port = new FakePort();
    const base = {
      slug: 'audit',
      description: '',
      tags: [],
      status: 'draft' as const,
      activeVersionId: null,
    };
    port.workflowItems = [
      workflowDefinition({
        ...base,
        id: '22222222-2222-4222-8222-222222222223',
        name: 'Charlie',
        createdAt: '2026-01-03T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
      workflowDefinition({
        ...base,
        id: '22222222-2222-4222-8222-222222222222',
        name: 'alpha',
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      }),
      workflowDefinition({
        ...base,
        id: '22222222-2222-4222-8222-222222222221',
        name: 'Bravo',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    ];
    const tool = toolOf(port, 'workflow_def');

    const firstPage = (await tool.execute(
      { action: 'list', sort: 'name_asc', limit: 2, offset: 0 },
      ctx,
    )) as {
      items: Array<{ id: string; name: string }>;
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(firstPage.items.map((item) => item.name)).toEqual(['alpha', 'Bravo']);
    expect(firstPage.count).toBe(2);
    expect(firstPage.total).toBe(3);
    expect(firstPage.offset).toBe(0);
    expect(firstPage.limit).toBe(2);
    expect(firstPage.nextOffset).toBe(2);

    const secondPage = (await tool.execute(
      { action: 'list', sort: 'name_asc', limit: 2, offset: 2 },
      ctx,
    )) as {
      items: Array<{ id: string; name: string }>;
      count: number;
      total: number;
      nextOffset?: number;
    };
    expect(secondPage.items.map((item) => item.name)).toEqual(['Charlie']);
    expect(secondPage.count).toBe(1);
    expect(secondPage.total).toBe(3);
    expect(secondPage.nextOffset).toBeUndefined();

    const updatedDefault = (await tool.execute({ action: 'list' }, ctx)) as {
      items: Array<{ id: string }>;
    };
    expect(updatedDefault.items.map((item) => item.id)).toEqual([
      '22222222-2222-4222-8222-222222222222',
      // Tie on updatedAt is broken deterministically by id ascending.
      '22222222-2222-4222-8222-222222222221',
      '22222222-2222-4222-8222-222222222223',
    ]);

    const createdDesc = (await tool.execute({ action: 'list', sort: 'created_desc' }, ctx)) as {
      items: Array<{ name: string }>;
    };
    expect(createdDesc.items.map((item) => item.name)).toEqual(['Charlie', 'alpha', 'Bravo']);

    const beforeInvalid = port.calls.length;
    const badLimit = (await tool.execute({ action: 'list', limit: 0 }, ctx)) as { code: string };
    expect(badLimit.code).toBe('workflow_input_invalid');
    const badMax = (await tool.execute({ action: 'list', limit: 201 }, ctx)) as { code: string };
    expect(badMax.code).toBe('workflow_input_invalid');
    const badSort = (await tool.execute({ action: 'list', sort: 'bogus' }, ctx)) as {
      code: string;
    };
    expect(badSort.code).toBe('workflow_input_invalid');
    const badOffset = (await tool.execute({ action: 'list', offset: -1 }, ctx)) as { code: string };
    expect(badOffset.code).toBe('workflow_input_invalid');
    expect(port.calls.length).toBe(beforeInvalid);
  });
});
