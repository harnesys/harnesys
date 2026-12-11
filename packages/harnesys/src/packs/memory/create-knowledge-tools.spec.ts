import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { KnowledgePort, KnowledgeSourceRef } from '../../ports/memory.ts';
import { createKnowledgeTools } from './create-knowledge-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: ['src-shared', 'src-other'],
  threadId: 'thread-1',
};

const SHARED: KnowledgeSourceRef = {
  name: 'Design Docs',
  path: '/srv/design',
  pathUnavailable: null,
  indexed: true,
};
const OTHER: KnowledgeSourceRef = {
  name: 'Other',
  path: '/srv/other',
  pathUnavailable: null,
  indexed: false,
};

function fakePort(
  corpus: KnowledgeSourceRef[],
): KnowledgePort & { calls: { sourcePath?: string }[] } {
  const calls: { sourcePath?: string }[] = [];
  return {
    calls,
    corpus: () => Promise.resolve(corpus),
    search: (input) => {
      calls.push({ sourcePath: input.sourcePath });
      return Promise.resolve([]);
    },
  };
}

const ctx = { cwd: '/tmp', paths: { allow: [] }, agentId: 'agent-1' };

async function searchOf(port: KnowledgePort) {
  const tool = createKnowledgeTools({ port, resolveScope: () => scope }).find(
    (entry) => entry.name === 'knowledge_search',
  );
  if (tool === undefined) {
    throw new Error('knowledge_search missing');
  }
  return tool;
}

describe('knowledge tools source scope', () => {
  test('explicit source path outside scope is reported as not shared', async () => {
    const port = fakePort([SHARED]);
    const search = await searchOf(port);
    const result = (await search.execute({ query: 'q', sourcePath: '/srv/private' }, ctx)) as {
      code?: string;
      message?: string;
    };
    expect(result.code).toBe('KNOWLEDGE_SOURCE_NOT_SHARED');
    expect(result.message).toContain('/srv/private');
    expect(result.message).toContain('"Design Docs" (/srv/design)');
    expect(port.calls).toEqual([]);
  });

  test('empty scope answers with setup steps, never an empty list', async () => {
    const port = fakePort([]);
    const search = await searchOf(port);
    const result = (await search.execute({ query: 'q' }, ctx)) as {
      code?: string;
      message?: string;
    };
    expect(result.code).toBe('KNOWLEDGE_NOT_CONFIGURED');
    expect(result.message).toContain('Sources page');
    expect(port.calls).toEqual([]);
  });

  test('shared but not indexed answers with reindex steps instead of []', async () => {
    const port = fakePort([OTHER]);
    const search = await searchOf(port);
    const result = (await search.execute({ query: 'q' }, ctx)) as {
      code?: string;
      message?: string;
    };
    expect(result.code).toBe('KNOWLEDGE_SOURCE_NOT_INDEXED');
    expect(result.message).toContain('"Other" (/srv/other)');
    expect(result.message).toContain('reindex');
    expect(port.calls).toEqual([]);
  });

  test('explicit shared source without an index names that source path', async () => {
    const port = fakePort([OTHER]);
    const search = await searchOf(port);
    const result = (await search.execute({ query: 'q', sourcePath: '/srv/other' }, ctx)) as {
      code?: string;
      message?: string;
    };
    expect(result.code).toBe('KNOWLEDGE_SOURCE_NOT_INDEXED');
    expect(result.message).toContain('/srv/other');
    expect(port.calls).toEqual([]);
  });

  test('explicit indexed source path passes through', async () => {
    const port = fakePort([SHARED, OTHER]);
    const search = await searchOf(port);
    await search.execute({ query: 'q', sourcePath: '/srv/design/' }, ctx);
    expect(port.calls).toEqual([{ sourcePath: '/srv/design' }]);
  });

  test('fallback uses the first indexed shared source', async () => {
    const port = fakePort([OTHER, { ...SHARED, indexed: true }]);
    const search = await searchOf(port);
    await search.execute({ query: 'q' }, ctx);
    expect(port.calls).toEqual([{ sourcePath: '/srv/design' }]);
  });

  test('indexed source with no matches still returns an empty list', async () => {
    const port = fakePort([SHARED]);
    const search = await searchOf(port);
    const result = await search.execute({ query: 'no-such-topic' }, ctx);
    expect(result).toEqual([]);
  });
});
