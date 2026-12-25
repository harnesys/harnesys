import { describe, expect, test } from 'bun:test';
import type {
  MemoryRecord,
  MemoryScopeId,
  SemanticListQuery,
  SemanticMemoryPort,
  SemanticMergeInput,
  SemanticMergeResult,
  SemanticRemoveInput,
  SemanticSearchInput,
  SemanticTarget,
  SemanticUpdateInput,
  SemanticUpsertInput,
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

class FakeSemanticPort implements SemanticMemoryPort {
  readonly records = new Map<string, MemoryRecord>();
  private seq = 0;

  list(_scopeId: MemoryScopeId, _query: SemanticListQuery): Promise<MemoryRecord[]> {
    return Promise.resolve([...this.records.values()]);
  }

  search(_scopeId: MemoryScopeId, input: SemanticSearchInput): Promise<MemoryRecord[]> {
    return Promise.resolve([...this.records.values()].slice(0, input.topK));
  }

  get(_scopeId: MemoryScopeId, target: SemanticTarget): Promise<MemoryRecord | null> {
    const record = target.id
      ? this.records.get(target.id)
      : [...this.records.values()].find((candidate) => candidate.key === target.key);
    return Promise.resolve(record ?? null);
  }

  upsert(_scopeId: MemoryScopeId, input: SemanticUpsertInput): Promise<MemoryRecord> {
    if (input.text === '') {
      throw new Error('fact text is empty');
    }
    const existing = input.key
      ? [...this.records.values()].find(
          (record) => record.scope === input.scope && record.key === input.key,
        )
      : undefined;
    if (existing) {
      existing.text = input.text;
      return Promise.resolve(existing);
    }
    this.seq += 1;
    const record: MemoryRecord = {
      id: `fact-${String(this.seq)}`,
      scope: input.scope,
      text: input.text,
      key: input.key,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      source: input.source,
    };
    this.records.set(record.id, record);
    return Promise.resolve(record);
  }

  update(_scopeId: MemoryScopeId, input: SemanticUpdateInput): Promise<MemoryRecord> {
    const record = input.id
      ? this.records.get(input.id)
      : [...this.records.values()].find((candidate) => candidate.key === input.key);
    if (!record) {
      throw new Error(
        `memory fact ${input.id ?? input.key} not found for agent ${SCOPE.agentName}`,
      );
    }
    record.text = input.text;
    return Promise.resolve(record);
  }

  remove(_scopeId: MemoryScopeId, input: SemanticRemoveInput): Promise<boolean> {
    const record = input.id
      ? this.records.get(input.id)
      : [...this.records.values()].find((candidate) => candidate.key === input.key);
    if (record === undefined) {
      return Promise.resolve(false);
    }
    return Promise.resolve(this.records.delete(record.id));
  }

  merge(_scopeId: MemoryScopeId, input: SemanticMergeInput): Promise<SemanticMergeResult> {
    const not_found = input.ids.filter((id) => !this.records.has(id));
    const superseded = input.ids.filter((id) => this.records.has(id));
    for (const id of superseded) {
      this.records.delete(id);
    }
    this.seq += 1;
    const record: MemoryRecord = {
      id: `fact-${String(this.seq)}`,
      scope: 'long',
      text: input.text,
      key: input.key,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      source: 'agent',
    };
    this.records.set(record.id, record);
    return Promise.resolve({ record, superseded, not_found });
  }
}

function semanticTools(port: FakeSemanticPort): ToolDefinition[] {
  return createSemanticTools({ port, resolveScope: () => SCOPE });
}

describe('memory_write action write batch', () => {
  test('facts batch upserts every entry and returns records with ids', async () => {
    const port = new FakeSemanticPort();
    const write = pick(semanticTools(port), 'memory_write');
    const result = (await write.execute(
      {
        action: 'write',
        facts: [
          { scope: 'long', text: 'User prefers bun', key: 'runtime' },
          { scope: 'session', text: 'Project is Harnesys' },
        ],
      },
      CTX,
    )) as { records: MemoryRecord[]; failed: unknown[] };
    expect(result.records.map((record) => record.id)).toEqual(['fact-1', 'fact-2']);
    expect(result.failed).toEqual([]);
    expect(port.records.size).toBe(2);
  });

  test('facts batch collects per-entry failures and keeps successes', async () => {
    const port = new FakeSemanticPort();
    const write = pick(semanticTools(port), 'memory_write');
    const result = (await write.execute(
      {
        action: 'write',
        facts: [
          { scope: 'long', text: 'ok one' },
          { scope: 'long', text: '', key: 'bad-key' },
          { scope: 'long', text: 'ok two' },
        ],
      },
      CTX,
    )) as { records: MemoryRecord[]; failed: { index: number; key?: string; error: string }[] };
    expect(result.records).toHaveLength(2);
    expect(result.failed).toEqual([{ index: 1, key: 'bad-key', error: 'fact text is empty' }]);
  });

  test('rejects mixed modes and empty batches', async () => {
    const write = pick(semanticTools(new FakeSemanticPort()), 'memory_write');
    await expect(
      write.execute(
        { action: 'write', scope: 'long', text: 'x', facts: [{ scope: 'long', text: 'y' }] },
        CTX,
      ),
    ).rejects.toThrow('not both');
    await expect(write.execute({ action: 'write', facts: [] }, CTX)).rejects.toThrow(
      'facts is empty',
    );
    await expect(write.execute({ action: 'write', text: 'no scope' }, CTX)).rejects.toThrow(
      'facts array',
    );
  });

  test('single mode still returns the record', async () => {
    const port = new FakeSemanticPort();
    const write = pick(semanticTools(port), 'memory_write');
    const record = (await write.execute(
      { action: 'write', scope: 'long', text: 'solo fact' },
      CTX,
    )) as MemoryRecord;
    expect(record.id).toBe('fact-1');
  });
});

describe('memory_write action update batch', () => {
  test('updates batch returns records and per-id failures', async () => {
    const port = new FakeSemanticPort();
    await port.upsert(SCOPE, { scope: 'long', text: 'old', source: 'agent' });
    const update = pick(semanticTools(port), 'memory_write');
    const result = (await update.execute(
      {
        action: 'update',
        updates: [
          { id: 'fact-1', text: 'new' },
          { id: 'missing', text: 'nope' },
        ],
      },
      CTX,
    )) as { records: MemoryRecord[]; failed: { ref: string; error: string }[] };
    expect(result.records).toHaveLength(1);
    expect(result.records[0]?.text).toBe('new');
    expect(result.failed[0]?.ref).toBe('missing');
  });

  test('rejects mixed modes and empty batches', async () => {
    const update = pick(semanticTools(new FakeSemanticPort()), 'memory_write');
    await expect(
      update.execute(
        { action: 'update', id: 'a', text: 'b', updates: [{ id: 'a', text: 'c' }] },
        CTX,
      ),
    ).rejects.toThrow('not both');
    await expect(update.execute({ action: 'update', updates: [] }, CTX)).rejects.toThrow(
      'updates is empty',
    );
  });
});

describe('memory_write action delete batch', () => {
  test('ids batch reports deleted and not_found per id', async () => {
    const port = new FakeSemanticPort();
    await port.upsert(SCOPE, { scope: 'long', text: 'one', source: 'agent' });
    await port.upsert(SCOPE, { scope: 'long', text: 'two', source: 'agent' });
    const remove = pick(semanticTools(port), 'memory_write');
    const result = (await remove.execute(
      { action: 'delete', ids: ['fact-1', 'ghost', 'fact-2'] },
      CTX,
    )) as {
      deleted: string[];
      not_found: string[];
      failed: unknown[];
    };
    expect(result.deleted).toEqual(['fact-1', 'fact-2']);
    expect(result.not_found).toEqual(['ghost']);
    expect(result.failed).toEqual([]);
    expect(port.records.size).toBe(0);
  });

  test('single id returns the batch shape', async () => {
    const port = new FakeSemanticPort();
    await port.upsert(SCOPE, { scope: 'long', text: 'one', source: 'agent' });
    const remove = pick(semanticTools(port), 'memory_write');
    const result = (await remove.execute({ action: 'delete', id: 'fact-1' }, CTX)) as {
      deleted: string[];
      not_found: string[];
    };
    expect(result.deleted).toEqual(['fact-1']);
    expect(result.not_found).toEqual([]);
  });

  test('rejects mixed modes and empty batches', async () => {
    const remove = pick(semanticTools(new FakeSemanticPort()), 'memory_write');
    await expect(remove.execute({ action: 'delete', id: 'a', ids: ['b'] }, CTX)).rejects.toThrow(
      'not both',
    );
    await expect(remove.execute({ action: 'delete', ids: [] }, CTX)).rejects.toThrow(
      'ids is empty',
    );
    await expect(remove.execute({ action: 'delete' }, CTX)).rejects.toThrow('ids array');
  });
});
