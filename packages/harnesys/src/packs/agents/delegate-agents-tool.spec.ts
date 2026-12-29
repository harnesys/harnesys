import { describe, expect, test } from 'bun:test';
import type { RunToolControl, ToolContext } from '../../ports/tools.ts';
import { delegateAgentsTool } from './delegate-agents-tool.ts';

function controlOf(overrides: Partial<RunToolControl> = {}): RunToolControl {
  return {
    status: async () => [],
    send: async () => ({ ok: true }),
    stop: async () => ({ ok: true }),
    delegateSpawn: async (input) => ({
      ok: true,
      threadId: 'child-thread',
      runId: 'child-run',
      agentId: input.targetAgentId,
      agentName: 'Coder',
    }),
    delegateSend: async (input) => ({
      ok: true,
      threadId: input.targetThreadId,
      runId: 'follow-up-run',
    }),
    delegateHistory: async (input) => ({
      ok: true,
      threadId: input.targetThreadId,
      agentId: 'agent-child',
      messages: [{ role: 'assistant', content: 'done' }],
      total: 1,
      hasMore: false,
    }),
    delegateStop: async (input) => ({
      ok: true,
      threadId: input.targetThreadId,
      runId: 'active-run',
    }),
    delegateRetry: async (input) => ({
      ok: true,
      threadId: input.targetThreadId,
      runId: 'retry-run',
      replacedThreadSeq: 2,
    }),
    ...overrides,
  };
}

const ctx = {
  threadId: 'parent-thread',
  runId: 'parent-run',
  agentId: 'agent-parent',
  runControl: controlOf(),
} as ToolContext;

describe('agents_spawn tool', () => {
  test('is registered under the agents_spawn name', () => {
    expect(delegateAgentsTool().name).toBe('agents_spawn');
  });

  test('description steers away from agents_run for thread children', () => {
    expect(delegateAgentsTool().description).toContain('Do not call agents_run for these children');
    expect(delegateAgentsTool().description).toContain('threadId');
  });

  test('spawn forwards the caller context and child brief', async () => {
    const seen: unknown[] = [];
    const tool = delegateAgentsTool();
    const out = await tool.execute(
      { action: 'spawn', agentId: 'agent-coder', text: 'fix the bug', modeId: 'fast' },
      {
        ...ctx,
        runControl: controlOf({
          delegateSpawn: async (input) => {
            seen.push(input);
            return {
              ok: true,
              threadId: 'child-thread',
              runId: 'child-run',
              agentId: input.targetAgentId,
              agentName: 'Coder',
            };
          },
        }),
      },
    );
    expect(seen).toEqual([
      {
        threadId: 'parent-thread',
        runId: 'parent-run',
        agentId: 'agent-parent',
        targetAgentId: 'agent-coder',
        text: 'fix the bug',
        modeId: 'fast',
      },
    ]);
    expect(out).toMatchObject({
      ok: true,
      threadId: 'child-thread',
      runId: 'child-run',
      agentName: 'Coder',
    });
  });

  test('send and history target the child thread and history clamps limit', async () => {
    const sent: unknown[] = [];
    const read: unknown[] = [];
    const control = controlOf({
      delegateSend: async (input) => {
        sent.push(input);
        return { ok: true, threadId: input.targetThreadId, queued: true };
      },
      delegateHistory: async (input) => {
        read.push(input);
        return {
          ok: true,
          threadId: input.targetThreadId,
          agentId: 'agent-child',
          messages: [],
          total: 0,
          hasMore: false,
        };
      },
    });
    const tool = delegateAgentsTool();
    await tool.execute(
      { action: 'send', threadId: 'child-thread', text: 'now add tests' },
      { ...ctx, runControl: control },
    );
    await tool.execute(
      { action: 'history', threadId: 'child-thread', limit: 7 },
      { ...ctx, runControl: control },
    );
    expect(sent).toEqual([
      {
        threadId: 'parent-thread',
        runId: 'parent-run',
        agentId: 'agent-parent',
        targetThreadId: 'child-thread',
        text: 'now add tests',
      },
    ]);
    expect(read).toEqual([
      {
        threadId: 'parent-thread',
        agentId: 'agent-parent',
        targetThreadId: 'child-thread',
        limit: 7,
      },
    ]);
  });

  test('validates action, fields, limit and missing run control', async () => {
    const tool = delegateAgentsTool();
    expect(await tool.execute({ action: 'nope' }, ctx)).toMatchObject({
      error: expect.stringContaining('unknown action'),
    });
    expect(await tool.execute({ action: 'spawn', agentId: 'a' }, ctx)).toEqual({
      error: 'text must be a non-empty string',
    });
    expect(await tool.execute({ action: 'send', threadId: 't', text: ' ' }, ctx)).toEqual({
      error: 'text must be a non-empty string',
    });
    expect(await tool.execute({ action: 'history', threadId: 't', limit: 0 }, ctx)).toEqual({
      error: 'limit must be an integer between 1 and 100',
    });
    expect(
      await tool.execute({ action: 'history', threadId: 't' }, {
        threadId: 'parent-thread',
        agentId: 'a',
      } as ToolContext),
    ).toEqual({ error: 'run control is unavailable in this context' });
  });

  test('stop targets the child thread with the caller context', async () => {
    const stopped: unknown[] = [];
    const tool = delegateAgentsTool();
    const out = await tool.execute(
      { action: 'stop', threadId: 'child-thread' },
      {
        ...ctx,
        runControl: controlOf({
          delegateStop: async (input) => {
            stopped.push(input);
            return { ok: true, threadId: input.targetThreadId, runId: 'active-run' };
          },
        }),
      },
    );
    expect(out).toEqual({ ok: true, threadId: 'child-thread', runId: 'active-run' });
    expect(stopped).toEqual([
      {
        threadId: 'parent-thread',
        runId: 'parent-run',
        agentId: 'agent-parent',
        targetThreadId: 'child-thread',
      },
    ]);
  });

  test('retry replaces the child thread message with caller context', async () => {
    const retried: unknown[] = [];
    const tool = delegateAgentsTool();
    const out = await tool.execute(
      { action: 'retry', threadId: 'child-thread', text: 'do it differently' },
      {
        ...ctx,
        runControl: controlOf({
          delegateRetry: async (input) => {
            retried.push(input);
            return {
              ok: true,
              threadId: input.targetThreadId,
              runId: 'retry-run',
              replacedThreadSeq: 4,
            };
          },
        }),
      },
    );
    expect(out).toEqual({
      ok: true,
      threadId: 'child-thread',
      runId: 'retry-run',
      replacedThreadSeq: 4,
    });
    expect(retried).toEqual([
      {
        threadId: 'parent-thread',
        runId: 'parent-run',
        agentId: 'agent-parent',
        targetThreadId: 'child-thread',
        text: 'do it differently',
      },
    ]);
  });

  test('history is read-only while spawn, send, retry and stop are writes', () => {
    const tool = delegateAgentsTool();
    expect(tool.sideEffectFor?.({ action: 'history' })).toBe('read');
    expect(tool.sideEffectFor?.({ action: 'spawn' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'send' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'retry' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'stop' })).toBe('write');
  });
});
