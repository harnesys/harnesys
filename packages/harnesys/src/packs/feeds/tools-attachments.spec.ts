import { describe, expect, test } from 'bun:test';
import { FEED_ATTACHMENT_MAX_BYTES } from '@harnesys/contracts';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolContext } from '../../ports/tools.ts';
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
  postCalls: FeedsPackPostInput[] = [];

  async listFeeds() {
    return { items: [] };
  }

  async post(input: FeedsPackPostInput): Promise<FeedsPackPostResult> {
    this.postCalls.push(input);
    return {
      entryId: 'entry-1',
      created: true,
      deliveredFeedIds: input.feedIds ?? ['feed-1'],
      deliveredFeedCount: (input.feedIds ?? ['feed-1']).length,
      attachmentCount: input.attachments?.length ?? 0,
    };
  }
}

function feedTool() {
  const port = new FakeFeeds();
  const tool = createFeedTools({ feeds: port, resolveScope: () => SCOPE }).find(
    (entry) => entry.name === 'feed',
  );
  if (tool === undefined) {
    throw new Error('feed tool missing');
  }
  return { tool, port };
}

describe('feed tool attachments', () => {
  test('post forwards inline base64 and workflow artifact attachments', async () => {
    const { tool, port } = feedTool();
    const attachments = [
      { name: ' chart.png ', mediaType: ' image/png ', dataBase64: 'aGVsbG8=' },
      { artifactId: ' artifact-1 ', name: 'report.json' },
      { artifactId: 'artifact-2', mediaType: 'application/json' },
    ];
    const result = await tool.execute({ action: 'post', title: 'Report', attachments }, CTX);
    expect(result).toEqual({
      entryId: 'entry-1',
      created: true,
      deliveredFeedIds: ['feed-1'],
      deliveredFeedCount: 1,
      attachmentCount: 3,
    });
    expect(port.postCalls[0]?.attachments).toEqual([
      { name: 'chart.png', mediaType: 'image/png', dataBase64: 'aGVsbG8=' },
      { artifactId: 'artifact-1', name: 'report.json' },
      { artifactId: 'artifact-2', mediaType: 'application/json' },
    ]);
  });

  test('schema accepts attachment shapes and rejects bounds and extra fields', () => {
    const { tool } = feedTool();
    expect(
      validateToolInput(tool.input, {
        action: 'post',
        title: 'Note',
        attachments: [
          { name: 'chart.png', mediaType: 'image/png', dataBase64: 'aGVsbG8=' },
          { artifactId: 'artifact-1' },
        ],
      }).ok,
    ).toBe(true);
    expect(
      validateToolInput(tool.input, {
        action: 'post',
        title: 'Note',
        attachments: Array.from({ length: 11 }, (_, index) => ({
          artifactId: `artifact-${index}`,
        })),
      }).ok,
    ).toBe(false);
    expect(
      validateToolInput(tool.input, {
        action: 'post',
        title: 'Note',
        attachments: [{ name: 'x', dataBase64: 'aGk=', extra: true }],
      }).ok,
    ).toBe(false);
    expect(
      validateToolInput(tool.input, {
        action: 'post',
        title: 'Note',
        attachments: [{}],
      }).ok,
    ).toBe(false);
  });

  test('handler rejects invalid attachment fields with actionable paths', async () => {
    const { tool, port } = feedTool();
    expect(await tool.execute({ action: 'post', title: 'Note', attachments: 'nope' }, CTX)).toEqual(
      {
        error: expect.stringContaining('field attachments must be an array'),
      },
    );
    expect(
      await tool.execute(
        {
          action: 'post',
          title: 'Note',
          attachments: Array.from({ length: 11 }, (_, index) => ({
            artifactId: `artifact-${index}`,
          })),
        },
        CTX,
      ),
    ).toEqual({
      error: expect.stringContaining('allows at most 10 attachments'),
    });
    expect(await tool.execute({ action: 'post', title: 'Note', attachments: [{}] }, CTX)).toEqual({
      error: expect.stringContaining('attachments.0 must set either dataBase64'),
    });
    expect(
      await tool.execute(
        {
          action: 'post',
          title: 'Note',
          attachments: [{ name: 'x', dataBase64: 'aGk=', artifactId: 'a' }],
        },
        CTX,
      ),
    ).toEqual({
      error: expect.stringContaining('attachments.0 must set either dataBase64'),
    });
    expect(
      await tool.execute(
        {
          action: 'post',
          title: 'Note',
          attachments: [{ dataBase64: 'aGk=' }],
        },
        CTX,
      ),
    ).toEqual({
      error: expect.stringContaining('attachments.0.name is required'),
    });
    expect(
      await tool.execute(
        {
          action: 'post',
          title: 'Note',
          attachments: [{ name: 'x', dataBase64: 'not base64!' }],
        },
        CTX,
      ),
    ).toEqual({
      error: expect.stringContaining('attachments.0.dataBase64 must be strict base64'),
    });
    expect(
      await tool.execute(
        {
          action: 'post',
          title: 'Note',
          attachments: [{ name: 'x', dataBase64: '' }],
        },
        CTX,
      ),
    ).toEqual({
      error: expect.stringContaining('attachments.0.dataBase64'),
    });
    expect(
      await tool.execute(
        {
          action: 'post',
          title: 'Note',
          attachments: [
            {
              name: 'big.bin',
              dataBase64: Buffer.alloc(FEED_ATTACHMENT_MAX_BYTES + 1, 1).toString('base64'),
            },
          ],
        },
        CTX,
      ),
    ).toEqual({
      error: expect.stringContaining('attachments.0.dataBase64 decoded attachment is'),
    });
    expect(
      await tool.execute(
        {
          action: 'post',
          title: 'Note',
          attachments: [{ artifactId: '   ' }],
        },
        CTX,
      ),
    ).toEqual({
      error: expect.stringContaining(
        'attachments.0.artifactId must be a non-empty workflow artifact id',
      ),
    });
    expect(port.postCalls).toEqual([]);
  });
});
