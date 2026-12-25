import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { toolOperationsFor, toolSideEffectFor } from '../../ports/tools.ts';
import type { FeedsPackPort, FeedsPackPostInput, FeedsPackPostResult } from './port.ts';
import { createFeedTools } from './tools.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  agentName: 'Agent One',
  sourceIds: [],
  threadId: 'thread-1',
};
const CTX: ToolContext = { cwd: '/tmp', paths: { allow: [] } };

class FakeFeeds implements FeedsPackPort {
  listCalls: Array<{ orgId: string; agentId: string }> = [];
  postCalls: FeedsPackPostInput[] = [];
  postError: Error | undefined;

  async listFeeds(input: { orgId: string; agentId: string }) {
    this.listCalls.push(input);
    return {
      items: [
        {
          id: 'feed-1',
          name: 'Agent reports',
          description: 'Summaries',
          visibility: 'org' as const,
        },
      ],
    };
  }

  async post(input: FeedsPackPostInput): Promise<FeedsPackPostResult> {
    this.postCalls.push(input);
    if (this.postError !== undefined) {
      throw this.postError;
    }
    return {
      entryId: 'entry-1',
      created: true,
      deliveredFeedIds: input.feedIds ?? ['feed-1'],
      deliveredFeedCount: (input.feedIds ?? ['feed-1']).length,
      attachmentCount: input.attachments?.length ?? 0,
    };
  }
}

function feedTool(scope: CapabilityScope = SCOPE) {
  const port = new FakeFeeds();
  const tool = createFeedTools({ feeds: port, resolveScope: () => scope }).find(
    (entry) => entry.name === 'feed',
  );
  if (tool === undefined) {
    throw new Error('feed tool missing');
  }
  return { tool, port };
}

describe('feed tool', () => {
  test('list and post forward scope and parameters', async () => {
    const { tool, port } = feedTool();
    expect(await tool.execute({ action: 'list' }, CTX)).toEqual({
      items: [{ id: 'feed-1', name: 'Agent reports', description: 'Summaries', visibility: 'org' }],
    });
    expect(port.listCalls).toEqual([{ orgId: 'org-1', agentId: 'agent-1' }]);

    const blocks = [{ type: 'status', label: 'Green', tone: 'success' }];
    expect(
      await tool.execute(
        {
          action: 'post',
          title: '  Daily report  ',
          body: 'All good',
          blocks,
          severity: 'success',
          tags: [' ops ', 'ops'],
          feedIds: ['feed-1', 'feed-1'],
        },
        CTX,
      ),
    ).toEqual({
      entryId: 'entry-1',
      created: true,
      deliveredFeedIds: ['feed-1'],
      deliveredFeedCount: 1,
      attachmentCount: 0,
    });
    expect(port.postCalls).toEqual([
      {
        orgId: 'org-1',
        agentId: 'agent-1',
        agentName: 'Agent One',
        threadId: 'thread-1',
        title: 'Daily report',
        body: 'All good',
        blocks,
        severity: 'success',
        tags: ['ops', 'ops'],
        feedIds: ['feed-1'],
      },
    ]);
  });

  test('title-only post omits body, blocks, severity, tags and feedIds', async () => {
    const { tool, port } = feedTool();
    await tool.execute({ action: 'post', title: 'Note' }, CTX);
    expect(port.postCalls).toEqual([
      {
        orgId: 'org-1',
        agentId: 'agent-1',
        agentName: 'Agent One',
        threadId: 'thread-1',
        title: 'Note',
      },
    ]);
  });

  test('read and write operations follow action', () => {
    const { tool } = feedTool();
    expect(toolSideEffectFor(tool, { action: 'list' })).toBe('read');
    expect(toolOperationsFor(tool, { action: 'list' })).toEqual(['read']);
    expect(toolSideEffectFor(tool, { action: 'post', title: 'Note' })).toBe('write');
    expect(toolOperationsFor(tool, { action: 'post', title: 'Note' })).toEqual(['write']);
    expect(toolOperationsFor(tool, { action: 'bogus' })).toEqual([]);
  });

  test('schema validates action, bounds and enums', () => {
    const { tool } = feedTool();
    expect(validateToolInput(tool.input, { action: 'list' }).ok).toBe(true);
    expect(
      validateToolInput(tool.input, {
        action: 'post',
        title: 'Note',
        body: 'Body',
        blocks: [{ type: 'markdown', text: 'Hi' }, { type: 'divider' }],
        severity: 'warning',
        tags: ['ops'],
        feedIds: ['feed-1'],
      }).ok,
    ).toBe(true);
    expect(validateToolInput(tool.input, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(tool.input, {}).ok).toBe(false);
    expect(validateToolInput(tool.input, { action: 'post' }).ok).toBe(true);
    expect(validateToolInput(tool.input, { action: 'post', title: '' }).ok).toBe(false);
    expect(validateToolInput(tool.input, { action: 'post', title: 'x'.repeat(201) }).ok).toBe(
      false,
    );
    expect(
      validateToolInput(tool.input, { action: 'post', title: 'Note', severity: 'fatal' }).ok,
    ).toBe(false);
    expect(
      validateToolInput(tool.input, {
        action: 'post',
        title: 'Note',
        blocks: [{ type: 'bogus' }],
      }).ok,
    ).toBe(false);
    expect(
      validateToolInput(tool.input, {
        action: 'post',
        title: 'Note',
        tags: Array.from({ length: 31 }, (_, index) => `t${index}`),
      }).ok,
    ).toBe(false);
    expect(validateToolInput(tool.input, { action: 'post', title: 'Note', feedIds: [] }).ok).toBe(
      false,
    );
    expect(validateToolInput(tool.input, { action: 'list', extra: true }).ok).toBe(false);
  });

  test('handler rejects invalid actions and fields with actionable errors', async () => {
    const { tool, port } = feedTool();
    expect(await tool.execute({ action: 'bogus' }, CTX)).toEqual({
      error: expect.stringContaining('valid actions: list, post'),
    });
    expect(await tool.execute({ action: 'post' }, CTX)).toEqual({
      error: 'action "post" requires title (1..200 characters).',
    });
    expect(await tool.execute({ action: 'post', title: '   ' }, CTX)).toEqual({
      error: 'action "post" requires title (1..200 characters).',
    });
    expect(await tool.execute({ action: 'post', title: 'Note', severity: 'fatal' }, CTX)).toEqual({
      error: 'action "post" field severity must be one of: info, success, warning, error.',
    });
    expect(await tool.execute({ action: 'post', title: 'Note', blocks: 'nope' }, CTX)).toEqual({
      error: expect.stringContaining('field blocks must be an array'),
    });
    expect(
      await tool.execute({ action: 'post', title: 'Note', blocks: [{ type: 'bogus' }] }, CTX),
    ).toEqual({
      error: expect.stringContaining('supported block types'),
    });
    expect(await tool.execute({ action: 'post', title: 'Note', feedIds: [] }, CTX)).toEqual({
      error: expect.stringContaining('must contain at least one shared org feed id'),
    });
    expect(await tool.execute({ action: 'post', title: 'Note', feedIds: [''] }, CTX)).toEqual({
      error: expect.stringContaining('feedIds[0] must be a non-empty shared org feed id'),
    });
    expect(
      await tool.execute({ action: 'post', title: 'Note', tags: ['x'.repeat(81)] }, CTX),
    ).toEqual({
      error: expect.stringContaining('tags[0] must be a non-empty string'),
    });
    expect(port.postCalls).toEqual([]);
    expect(port.listCalls).toEqual([]);
  });

  test('port failures are wrapped as { error }', async () => {
    const { tool, port } = feedTool();
    port.postError = new Error('feeds needs an agent run scope; start it from an agent run');
    expect(await tool.execute({ action: 'post', title: 'Note' }, CTX)).toEqual({
      error: 'feeds needs an agent run scope; start it from an agent run',
    });
  });
});
