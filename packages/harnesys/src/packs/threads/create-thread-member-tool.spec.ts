import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ThreadSummary, ThreadsPort } from '../../ports/threads.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { createThreadTools } from './create-thread-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};
const ctx: ToolContext = { cwd: '/tmp', paths: { allow: [] }, agentId: 'agent-1' };

class FakeThreads implements ThreadsPort {
  memberCalls: Array<{ action: 'add' | 'remove'; threadId: string; agentId: string }> = [];

  list() {
    return Promise.resolve([]);
  }
  history() {
    return Promise.resolve({ messages: [], hasMore: false, oldestSeq: null });
  }
  search() {
    return Promise.resolve({ hits: [], hasMore: false });
  }
  tail() {
    return Promise.resolve([]);
  }
  private summary(): ThreadSummary {
    return {
      id: 'thread-9',
      title: 'group',
      kind: 'group',
      agentId: 'agent-1',
      agentName: 'coder',
      members: [],
    };
  }
  addAgent(_scope: CapabilityScope, threadId: string, agentId: string) {
    this.memberCalls.push({ action: 'add', threadId, agentId });
    return Promise.resolve(this.summary());
  }
  removeAgent(_scope: CapabilityScope, threadId: string, agentId: string) {
    this.memberCalls.push({ action: 'remove', threadId, agentId });
    return Promise.resolve(this.summary());
  }
}

function memberTool(port: ThreadsPort) {
  const tool = createThreadTools({ threads: port, resolveScope: () => scope }).find(
    (entry) => entry.name === 'threads_member',
  );
  if (tool === undefined) {
    throw new Error('threads_member missing');
  }
  return tool;
}

describe('threads_member', () => {
  test('adds and removes agents by action and defaults to this chat', async () => {
    const port = new FakeThreads();
    const tool = memberTool(port);
    expect(tool.sideEffect).toBe('write');
    expect(tool.operations).toEqual(['write']);
    const added = await tool.execute({ action: 'add', agentId: 'agent-2' }, ctx);
    expect(added).toMatchObject({ added: 'agent-2', thread: { id: 'thread-9' } });
    const removed = await tool.execute(
      { action: 'remove', threadId: 'thread-9', agentId: 'agent-2' },
      ctx,
    );
    expect(removed).toMatchObject({ removed: 'agent-2', thread: { id: 'thread-9' } });
    expect(port.memberCalls).toEqual([
      { action: 'add', threadId: 'thread-1', agentId: 'agent-2' },
      { action: 'remove', threadId: 'thread-9', agentId: 'agent-2' },
    ]);
  });

  test('schema and handler reject missing fields and unknown actions', async () => {
    const tool = memberTool(new FakeThreads());
    expect(validateToolInput(tool.input, { action: 'add', agentId: 'agent-2' }).ok).toBe(true);
    expect(validateToolInput(tool.input, { action: 'remove', agentId: 'agent-2' }).ok).toBe(true);
    expect(validateToolInput(tool.input, { action: 'add' }).ok).toBe(false);
    expect(validateToolInput(tool.input, { agentId: 'agent-2' }).ok).toBe(false);
    expect(validateToolInput(tool.input, { action: 'bogus', agentId: 'agent-2' }).ok).toBe(false);
    expect(await tool.execute({ action: 'bogus', agentId: 'agent-2' }, ctx)).toEqual({
      error:
        'unknown action: "bogus"; valid actions: add, remove. Use action "add" to add an agent to a group thread, or "remove" to remove one.',
    });
  });
});
