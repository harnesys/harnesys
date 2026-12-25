import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueTrackerPort } from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueMetaTools } from './create-issue-meta-tools.ts';
import { issuesCapability } from './index.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const OLD_NAMES = ['label_list', 'label_create', 'label_delete'] as const;

interface LabelCall {
  method: string;
  args: unknown[];
}

function labelPort(calls: LabelCall[]): IssueTrackerPort {
  const label = (title: string) => ({
    id: `label-${title}`,
    orgId: 'org-1',
    title,
    color: '#808080',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
  return {
    listLabels: async (...args: unknown[]) => {
      calls.push({ method: 'listLabels', args });
      return [label('dev')];
    },
    createLabel: async (...args: unknown[]) => {
      calls.push({ method: 'createLabel', args });
      const input = args[1] as { title: string; color?: string };
      if (input.title === 'dup') {
        throw new Error('label already exists: dup');
      }
      return { ...label(input.title), ...(input.color ? { color: input.color } : {}) };
    },
    deleteLabel: async (...args: unknown[]) => {
      calls.push({ method: 'deleteLabel', args });
      if (args[1] === 'missing') {
        throw new Error('label not found: missing');
      }
    },
  } as never;
}

function labelTool(calls: LabelCall[] = []): ToolDefinition {
  const tools = createIssueMetaTools({ issues: labelPort(calls), resolveScope: () => scope });
  const found = tools.find((entry) => entry.name === 'label');
  if (!found) {
    throw new Error('label tool missing');
  }
  return found;
}

describe('label action tool', () => {
  test('replaces the three label tools with one flat action schema in code and pack meta', () => {
    const tools = createIssueMetaTools({ issues: {} as never, resolveScope: () => scope });
    const names = tools.map((entry) => entry.name);
    expect(names).toContain('label');
    for (const old of OLD_NAMES) {
      expect(names).not.toContain(old);
      expect(issuesCapability.meta.tools.map((entry) => entry.name)).not.toContain(old);
    }
    expect(issuesCapability.meta.tools.map((entry) => entry.name)).toContain('label');
    const schema = labelTool().input as {
      properties: Record<string, { enum?: string[] }>;
      required?: string[];
    };
    expect(schema).not.toHaveProperty('oneOf');
    expect(schema.properties.action?.enum).toEqual(['list', 'create', 'delete']);
    expect(schema.required).toEqual(['action']);
    for (const field of ['title', 'color', 'labels', 'labelId', 'labelIds', 'confirm']) {
      expect(schema.properties).toHaveProperty(field);
    }
  });

  test('accepts the flat schema and rejects unknown actions and extra fields', () => {
    const tool = labelTool();
    expect(validateToolInput(tool.input, { action: 'list' }).ok).toBe(true);
    expect(validateToolInput(tool.input, { action: 'create', title: 'dev' }).ok).toBe(true);
    expect(
      validateToolInput(tool.input, { action: 'delete', labelId: 'a', confirm: true }).ok,
    ).toBe(true);
    expect(validateToolInput(tool.input, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(tool.input, { action: 'list', bogus: true }).ok).toBe(false);
  });

  test('resolves side effects per action', () => {
    const tool = labelTool();
    expect(tool.sideEffect).toBe('destructive');
    expect(tool.sideEffectFor?.({ action: 'list' })).toBe('read');
    expect(tool.sideEffectFor?.({ action: 'create' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'delete' })).toBe('destructive');
  });

  test('action list returns the labels envelope', async () => {
    const calls: LabelCall[] = [];
    const result = await labelTool(calls).execute({ action: 'list' }, {} as never);
    expect(result).toEqual({
      items: [
        {
          id: 'label-dev',
          orgId: 'org-1',
          title: 'dev',
          color: '#808080',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });
    expect(calls).toEqual([{ method: 'listLabels', args: [scope] }]);
  });

  test('action create supports single and batch forms with the original validation', async () => {
    const calls: LabelCall[] = [];
    const tool = labelTool(calls);

    const single = (await tool.execute(
      { action: 'create', title: 'dev', color: '#ff0000' },
      {} as never,
    )) as { title: string; color: string };
    expect(single).toMatchObject({ title: 'dev', color: '#ff0000' });

    const batch = await tool.execute(
      { action: 'create', labels: [{ title: 'qa' }, { title: 'dup' }] },
      {} as never,
    );
    expect(batch).toEqual({
      created: 1,
      labels: [expect.objectContaining({ title: 'qa' })],
      failed: [{ title: 'dup', error: 'label already exists: dup' }],
    });

    expect(
      await tool.execute({ action: 'create', title: 'x', labels: [{ title: 'y' }] }, {} as never),
    ).toEqual({ error: 'Provide either title or labels, not both' });
    expect(await tool.execute({ action: 'create' }, {} as never)).toEqual({
      error: 'Provide title or a labels array',
    });
  });

  test('action delete requires confirm=true and supports single and batch forms', async () => {
    const calls: LabelCall[] = [];
    const tool = labelTool(calls);

    expect(await tool.execute({ action: 'delete', labelId: 'a' }, {} as never)).toEqual({
      error: 'label action "delete" requires confirm=true',
    });
    expect(calls).toHaveLength(0);

    expect(
      await tool.execute({ action: 'delete', labelId: 'a', confirm: true }, {} as never),
    ).toEqual({ deleted: true });

    expect(
      await tool.execute(
        { action: 'delete', labelIds: ['a', 'missing'], confirm: true },
        {} as never,
      ),
    ).toEqual({
      deleted: 1,
      failed: [{ labelId: 'missing', error: 'label not found: missing' }],
    });

    expect(
      await tool.execute(
        { action: 'delete', labelId: 'a', labelIds: ['b'], confirm: true },
        {} as never,
      ),
    ).toEqual({ error: 'Provide either labelId or labelIds, not both' });
    expect(await tool.execute({ action: 'delete', confirm: true }, {} as never)).toEqual({
      error: 'Provide labelId or a labelIds array',
    });
  });

  test('unknown action returns an error naming the valid actions', async () => {
    const calls: LabelCall[] = [];
    const result = (await labelTool(calls).execute({ action: 'rename' }, {} as never)) as {
      error?: string;
    };
    expect(result.error).toContain('unknown action: "rename"');
    expect(result.error).toContain('list, create, delete');
    expect(calls).toHaveLength(0);
  });
});
