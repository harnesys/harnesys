import { describe, expect, test } from 'bun:test';
import type { WorkspaceRef } from '@harnesys/contracts';
import { SPAWN_ITEM_LIMIT } from '../../constants.ts';
import type { RunToolControl, ToolContext } from '../../ports/tools.ts';
import { legacySpawnAgentTool, SPAWN_TOOL_DESCRIPTION } from './spawn-agents-tool.ts';

const PATHS: Record<string, { path: string; sourceId: string }> = {
  '/srv/src-a': { path: '/srv/src-a', sourceId: 'src-a' },
};

const deps = {
  agents: {
    list: async () => [{ id: 'child', name: 'child', role: 'explore', instructions: 'do it' }],
    get: async () => null,
    create: async () => {
      throw new Error('not used');
    },
    resolveSourcePaths: async (_scope: unknown, paths: readonly string[]) =>
      paths.map((path) => PATHS[path] ?? { path, sourceId: 'missing' }),
    resolveWorkspace: async (
      _scope: unknown,
      input: { kind: string; path?: string },
    ): Promise<WorkspaceRef> =>
      input.kind === 'folder'
        ? { kind: 'folder', path: input.path ?? '', hostId: 'host-1' }
        : { kind: 'thread' },
  },
  resolveScope: () => ({
    orgId: 'org-1',
    agentId: 'agent-1',
    hostId: 'host-1',
    sourceIds: [],
    threadId: 'thread-1',
  }),
};

const RUN_CONTROL: RunToolControl = {
  status: async () => [],
  send: async () => ({ ok: true }),
  stop: async () => ({ ok: true }),
};

const ctx = { runControl: RUN_CONTROL, threadId: 'thread-1' } as ToolContext;

function call(agentId: string): {
  agentId: string;
  input: string;
  budget: { maxSteps: number };
  workspace: { kind: 'folder'; path: string };
} {
  return {
    agentId,
    input: 'do it',
    budget: { maxSteps: 10 },
    workspace: { kind: 'folder', path: '/tmp/child-workspace' },
  };
}

function resolvedCall<T extends { workspace: { kind: string; path: string } }>(input: T) {
  return { ...input, workspace: { ...input.workspace, hostId: 'host-1' } };
}

describe('agents_spawn_legacy tool', () => {
  test('declares the item limit in the schema', () => {
    const tool = legacySpawnAgentTool(deps);
    const schema = tool.input as {
      properties: { calls: { maxItems?: number } };
    };
    expect(schema.properties.calls.maxItems).toBe(SPAWN_ITEM_LIMIT);
  });

  test('rejects more calls than the limit', async () => {
    const tool = legacySpawnAgentTool(deps);
    const raw = {
      calls: Array.from({ length: SPAWN_ITEM_LIMIT + 1 }, () => call('child')),
    };
    const out = await tool.execute(raw, ctx);
    expect(out).toEqual({ error: `calls exceed limit ${SPAWN_ITEM_LIMIT}` });
  });

  test('accepts calls within the limit', async () => {
    const tool = legacySpawnAgentTool(deps);
    const raw = { calls: [call('child'), call('child')] };
    const out = await tool.execute(raw, ctx);
    expect(out).toEqual({ calls: raw.calls.map(resolvedCall) });
  });

  test('accepts a JSON-encoded calls string', async () => {
    const tool = legacySpawnAgentTool(deps);
    const calls = [call('child'), call('child')];
    const out = await tool.execute({ calls: JSON.stringify(calls) }, ctx);
    expect(out).toEqual({ calls: calls.map(resolvedCall) });
  });

  test('rejects a string that does not decode to an array', async () => {
    const tool = legacySpawnAgentTool(deps);
    const out = await tool.execute({ calls: '{"agentId":"child"}' }, ctx);
    expect(out).toEqual({ error: 'calls must be an array of call objects' });
  });

  test('accepts the messages form of the child input', async () => {
    const tool = legacySpawnAgentTool(deps);
    const raw = {
      calls: [
        {
          agentId: 'child',
          input: { messages: [{ role: 'user', content: 'do it' }] },
          budget: { maxSteps: 10 },
          workspace: { kind: 'folder', path: '/tmp/child-workspace' },
        },
      ],
    };
    const out = await tool.execute(raw, ctx);
    expect(out).toEqual({ calls: raw.calls.map(resolvedCall) });
  });

  test('rejects a guessed input shape instead of handing the child nothing', async () => {
    const tool = legacySpawnAgentTool(deps);
    const guessed = { calls: [{ agentId: 'child', input: { $text: 'do it' } }] };
    const out = await tool.execute(guessed, ctx);
    expect(out).toEqual({
      error: 'calls[0].input must be a string or { messages: [{ role, content }] }',
    });
  });

  test('rejects a messages object that is not an array', async () => {
    const tool = legacySpawnAgentTool(deps);
    const guessed = {
      calls: [{ agentId: 'child', input: { messages: { item: { role: 'user', content: 'x' } } } }],
    };
    const out = await tool.execute(guessed, ctx);
    expect(out).toEqual({
      error: 'calls[0].input must be a string or { messages: [{ role, content }] }',
    });
  });

  test('rejects a message without content', async () => {
    const tool = legacySpawnAgentTool(deps);
    const raw = { calls: [{ agentId: 'child', input: { messages: [{ role: 'user' }] } }] };
    const out = await tool.execute(raw, ctx);
    expect(out).toEqual({ error: 'calls[0].input.messages[0].content must be a non-empty string' });
  });

  test('accepts a permissions grant and echoes it in the calls', async () => {
    const tool = legacySpawnAgentTool(deps);
    const raw = {
      calls: [
        {
          agentId: 'child',
          input: 'do it',
          budget: { maxSteps: 10 },
          workspace: { kind: 'folder', path: '/tmp/child-workspace' },
          permissions: { 'tool:write_file': 'allow' },
        },
      ],
    };
    const out = await tool.execute(raw, ctx);
    expect(out).toEqual({ calls: raw.calls.map(resolvedCall) });
  });

  test('rejects an invalid permission gate value', async () => {
    const tool = legacySpawnAgentTool(deps);
    const raw = {
      calls: [
        {
          agentId: 'child',
          input: 'do it',
          budget: { maxSteps: 10 },
          permissions: { 'tool:write_file': 'maybe' },
        },
      ],
    };
    const out = await tool.execute(raw, ctx);
    expect(out).toEqual({ error: 'calls[0].permissions.tool:write_file must be allow|ask|deny' });
  });

  test('rejects legacy operation keys in permissions', async () => {
    const tool = legacySpawnAgentTool(deps);
    const raw = {
      calls: [
        {
          agentId: 'child',
          input: 'do it',
          budget: { maxSteps: 10 },
          permissions: { 'fs.write': 'allow' },
        },
      ],
    };
    const out = await tool.execute(raw, ctx);
    expect(out).toEqual({
      error:
        'calls[0].permissions.fs.write must be a tool permission key (tool:<toolName> or tool:<toolName>:<action>)',
    });
  });

  test('rejects non-object permissions', async () => {
    const tool = legacySpawnAgentTool(deps);
    const raw = {
      calls: [{ agentId: 'child', input: 'do it', budget: { maxSteps: 10 }, permissions: 'allow' }],
    };
    const out = await tool.execute(raw, ctx);
    expect(out).toEqual({ error: 'calls[0].permissions must be an object' });
  });

  test('rejects a call without an explicit budget', async () => {
    const tool = legacySpawnAgentTool(deps);
    const raw = { calls: [{ agentId: 'child', input: 'do it' }] };
    const out = await tool.execute(raw, ctx);
    expect(String((out as { error?: string }).error ?? '')).toContain(
      'calls[0].budget is required',
    );
  });

  test('denies spawning in a placed run without run control', async () => {
    const tool = legacySpawnAgentTool(deps);
    const out = await tool.execute({ calls: [call('child')] }, {} as ToolContext);
    expect(String((out as { error?: string }).error ?? '')).toContain(
      'agents_spawn_legacy is unavailable in this run',
    );
    expect(String((out as { error?: string }).error ?? '')).toContain('placed on a fleet worker');
  });

  test('resolves workspace and source paths to internal refs', async () => {
    const tool = legacySpawnAgentTool({
      ...deps,
      resolveScope: () => ({
        orgId: 'org-1',
        agentId: 'agent-1',
        hostId: 'host-1',
        sourceIds: ['src-a'],
        threadId: 'thread-1',
      }),
    });
    const raw = {
      calls: [
        {
          agentId: 'child',
          input: 'do it',
          budget: { maxSteps: 10 },
          workspace: { kind: 'folder', path: '/tmp/child-workspace' },
          sourcePaths: ['/srv/src-a'],
          sourceLevels: { '/srv/src-a': 'read' },
        },
      ],
    };
    const out = await tool.execute(raw, ctx);
    expect(out).toEqual({
      calls: [
        {
          agentId: 'child',
          input: 'do it',
          budget: { maxSteps: 10 },
          workspace: { kind: 'folder', path: '/tmp/child-workspace', hostId: 'host-1' },
          sourceIds: ['src-a'],
          sourceLevels: { 'src-a': 'read' },
        },
      ],
    });
  });

  test('rejects a source path outside this run shared sources', async () => {
    const tool = legacySpawnAgentTool({
      ...deps,
      resolveScope: () => ({
        orgId: 'org-1',
        agentId: 'agent-1',
        hostId: 'host-1',
        sourceIds: ['src-a'],
        threadId: 'thread-1',
      }),
    });
    const raw = {
      calls: [{ ...call('child'), sourcePaths: ['/srv/src-b'] }],
    };
    const out = await tool.execute(raw, ctx);
    expect((out as { error?: string }).error).toContain('is not shared with this run');
  });

  test('rejects malformed workspace and source fields with coded errors', async () => {
    const tool = legacySpawnAgentTool({
      ...deps,
      resolveScope: () => ({
        orgId: 'org-1',
        agentId: 'agent-1',
        hostId: 'host-1',
        sourceIds: ['src-a'],
        threadId: 'thread-1',
      }),
    });
    const badWorkspace = {
      calls: [{ ...call('child'), workspace: { kind: 'folder' } }],
    };
    expect(((await tool.execute(badWorkspace, ctx)) as { error?: string }).error).toContain(
      'spawn_workspace_invalid',
    );
    const badLevel = {
      calls: [{ ...call('child'), sourceLevels: { 'src-a': 'write' } }],
    };
    expect(((await tool.execute(badLevel, ctx)) as { error?: string }).error).toContain(
      'spawn_source_levels_invalid',
    );
  });

  test('spawn budget schema accepts only maxSteps and rejects policy', async () => {
    const tool = legacySpawnAgentTool(deps);
    const schema = tool.input as {
      properties: {
        calls: {
          items: {
            properties: {
              budget: { properties: Record<string, unknown>; additionalProperties?: boolean };
            };
          };
        };
      };
    };
    const budget = schema.properties.calls.items.properties.budget;
    expect(Object.keys(budget.properties)).toEqual(['maxSteps']);
    expect(budget.additionalProperties).toBe(false);
    const out = await tool.execute(
      { calls: [{ ...call('child'), budget: { maxSteps: 10, policy: 'error' } }] },
      ctx,
    );
    expect(out).toEqual({
      error: 'calls[0].budget.policy is not allowed for spawns: cap children by maxSteps only',
    });
  });

  test('the spawn schema has no background flag and the description has no agents_wait', () => {
    const tool = legacySpawnAgentTool(deps);
    const schema = tool.input as {
      properties: { calls: { items: { properties: Record<string, unknown> } } };
    };
    expect(Object.keys(schema.properties.calls.items.properties)).not.toInclude('background');
    expect(tool.description).not.toContain('agents_wait');
    expect(tool.description).toContain('returns immediately');
  });

  test('description routes the parent to steering and forbids waiting or polling', () => {
    const description = legacySpawnAgentTool(deps).description;
    expect(description).toBe(SPAWN_TOOL_DESCRIPTION);
    expect(description).toContain('steering message');
    expect(description).toContain('Never wait, sleep or poll for a child');
    expect(description).toContain('agent-creator skill');
  });

  test('declares the delegation guidance section', () => {
    expect(legacySpawnAgentTool(deps).guidance).toEqual(['delegation']);
  });
});
