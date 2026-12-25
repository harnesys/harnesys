import { describe, expect, test } from 'bun:test';
import type { MemoryPolicy } from '@harnesys/contracts';
import type {
  MemoryRecord,
  MemoryScopeId,
  SemanticGetOptions,
  SemanticMemoryPort,
  SemanticSearchInput,
  SemanticTarget,
} from '../../ports/memory.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { createSemanticTools } from './create-semantic-tools.ts';

const SCOPE: MemoryScopeId = { orgId: 'org-1', agentName: 'agent-1', threadId: 'thread-1' };
const CTX: ToolContext = { cwd: '/tmp', paths: { allow: [] } };

function pick(tools: ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((candidate) => candidate.name === name);
  if (!found) {
    throw new Error(`tool ${name} not found`);
  }
  return found;
}

class FakeSearchPort implements SemanticMemoryPort {
  records: MemoryRecord[] = [];
  readonly searchCalls: SemanticSearchInput[] = [];
  readonly getCalls: SemanticGetOptions[] = [];
  hideSearchResults = false;

  list(): Promise<MemoryRecord[]> {
    return Promise.resolve(this.records);
  }

  search(_scopeId: MemoryScopeId, input: SemanticSearchInput): Promise<MemoryRecord[]> {
    this.searchCalls.push(input);
    if (this.hideSearchResults) {
      return Promise.resolve([]);
    }
    return Promise.resolve(
      this.records.slice(0, input.topK).map((record) => ({
        ...record,
        score: 0.123456,
        similarity: 0.987654,
      })),
    );
  }

  get(
    _scopeId: MemoryScopeId,
    target: SemanticTarget,
    options: SemanticGetOptions = {},
  ): Promise<MemoryRecord | null> {
    this.getCalls.push(options);
    const found = this.records.find((record) =>
      target.id === undefined ? record.key === target.key : record.id === target.id,
    );
    return Promise.resolve(found ?? null);
  }

  upsert(): Promise<never> {
    throw new Error('not used');
  }

  update(): Promise<never> {
    throw new Error('not used');
  }

  remove(): Promise<boolean> {
    return Promise.resolve(false);
  }

  merge(): Promise<never> {
    throw new Error('not used');
  }
}

function recordsOf(count: number): MemoryRecord[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `fact-${String(index + 1)}`,
    scope: 'long' as const,
    text: `fact ${String(index)}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    source: 'agent' as const,
  }));
}

function searchTools(port: FakeSearchPort, policy?: MemoryPolicy): ToolDefinition[] {
  return createSemanticTools({ port, resolveScope: () => SCOPE, policy });
}

describe('memory_read search thresholds and output', () => {
  test('uses searchDefaultK and returns rounded score and similarity', async () => {
    const port = new FakeSearchPort();
    port.records = recordsOf(4);
    const plain = (await pick(searchTools(port), 'memory_read').execute(
      { action: 'list', compact: true },
      CTX,
    )) as Array<{ score?: number; similarity?: number }>;
    expect(plain[0]).not.toHaveProperty('score');
    expect(plain[0]).not.toHaveProperty('similarity');
    const search = pick(searchTools(port, { searchDefaultK: 3 }), 'memory_read');
    const result = (await search.execute({ action: 'search', query: 'fact' }, CTX)) as {
      count: number;
      results: Array<{ id: string; score?: number; similarity?: number }>;
    };
    expect(port.searchCalls[0]?.topK).toBe(3);
    expect(result.count).toBe(3);
    expect(result.results[0]?.score).toBe(0.1235);
    expect(result.results[0]?.similarity).toBe(0.9877);
  });

  test('minScore input overrides policy searchMinScore', async () => {
    const port = new FakeSearchPort();
    const search = pick(
      searchTools(port, { searchMinScore: 0.2, searchTopRatio: 0.4 }),
      'memory_read',
    );
    await search.execute({ action: 'search', query: 'anything' }, CTX);
    expect(port.searchCalls[0]).toMatchObject({ minScore: 0.2, topRatio: 0.4 });
    await search.execute({ action: 'search', query: 'anything', minScore: 0.8 }, CTX);
    expect(port.searchCalls[1]).toMatchObject({ minScore: 0.8, topRatio: 0.4 });
  });

  test('empty result carries count 0 and policy-gated hint', async () => {
    const port = new FakeSearchPort();
    port.hideSearchResults = true;
    const withHint = (await pick(searchTools(port), 'memory_read').execute(
      { action: 'search', query: 'nothing' },
      CTX,
    )) as { query: string; count: number; results: unknown[]; hint?: string };
    expect(withHint).toEqual({
      query: 'nothing',
      count: 0,
      results: [],
      hint: 'no relevant memories; try different words',
    });
    const withoutHint = (await pick(
      searchTools(port, { searchEmptyHint: false }),
      'memory_read',
    ).execute({ action: 'search', query: 'nothing' }, CTX)) as { count: number; hint?: string };
    expect(withoutHint.count).toBe(0);
    expect(withoutHint).not.toHaveProperty('hint');
  });

  test('empty search hints when promoted facts match, and list flags them', async () => {
    const port = new FakeSearchPort();
    port.hideSearchResults = true;
    port.records = [
      {
        id: 'fact-promoted',
        scope: 'long',
        key: 'deploy-topic',
        text: 'kubernetes deploys on Tuesdays',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        source: 'agent',
        promotedAt: '2026-12-01T00:00:00.000Z',
      },
    ];
    const result = (await pick(searchTools(port), 'memory_read').execute(
      { action: 'search', query: 'kubernetes' },
      CTX,
    )) as { query: string; count: number; results: unknown[]; hint?: string };
    expect(result).toEqual({
      query: 'kubernetes',
      count: 0,
      results: [],
      hint: 'matching memory was promoted into agent instructions; check the instructions instead',
    });
    const unrelated = (await pick(searchTools(port), 'memory_read').execute(
      { action: 'search', query: 'борщ' },
      CTX,
    )) as { query: string; count: number; results: unknown[]; hint?: string };
    expect(unrelated).toEqual({
      query: 'борщ',
      count: 0,
      results: [],
      hint: 'no relevant memories; try different words',
    });
    const listed = (await pick(searchTools(port), 'memory_read').execute(
      { action: 'list', compact: true, includeArchived: true },
      CTX,
    )) as Array<{ id: string; promoted?: true }>;
    expect(listed).toEqual([expect.objectContaining({ id: 'fact-promoted', promoted: true })]);
  });

  test('access touch flags follow policy for search and get', async () => {
    const port = new FakeSearchPort();
    port.records = recordsOf(1);
    const tools = searchTools(port, { accessTouchOnSearch: true, accessTouchOnGet: false });
    await pick(tools, 'memory_read').execute({ action: 'search', query: 'fact' }, CTX);
    await pick(tools, 'memory_read').execute({ action: 'get', id: 'fact-1' }, CTX);
    expect(port.searchCalls[0]?.touchAccess).toBe(true);
    expect(port.getCalls[0]?.touchAccess).toBe(false);

    const defaultsPort = new FakeSearchPort();
    defaultsPort.records = recordsOf(1);
    const defaults = searchTools(defaultsPort);
    await pick(defaults, 'memory_read').execute({ action: 'search', query: 'fact' }, CTX);
    await pick(defaults, 'memory_read').execute({ action: 'get', id: 'fact-1' }, CTX);
    expect(defaultsPort.searchCalls[0]?.touchAccess).toBe(false);
    expect(defaultsPort.getCalls[0]?.touchAccess).toBe(true);
  });
});
