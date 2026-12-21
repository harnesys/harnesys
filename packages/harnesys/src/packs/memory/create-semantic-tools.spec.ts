import { describe, expect, test } from 'bun:test';
import type {
  MemoryRecord,
  MemoryScopeId,
  PinPort,
  PinRecord,
  PinUpsertInput,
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
import { createPinTools } from './create-pin-tools.ts';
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

class FakePinPort implements PinPort {
  readonly pins = new Map<string, PinRecord>();

  list(): Promise<PinRecord[]> {
    return Promise.resolve([...this.pins.values()]);
  }

  upsert(_scope: MemoryScopeId, input: PinUpsertInput): Promise<PinRecord> {
    if (input.key === '') {
      throw new Error('pin key is empty');
    }
    const record: PinRecord = {
      key: input.key,
      text: input.text,
      updatedAt: '2026-01-01T00:00:00.000Z',
      source: input.source,
    };
    this.pins.set(record.key, record);
    return Promise.resolve(record);
  }

  remove(_scope: MemoryScopeId, key: string): Promise<boolean> {
    return Promise.resolve(this.pins.delete(key));
  }

  projectForWindow(): Promise<string> {
    return Promise.resolve('');
  }
}

function semanticTools(port: FakeSemanticPort): ToolDefinition[] {
  return createSemanticTools({ port, resolveScope: () => SCOPE });
}

describe('memory_write batch', () => {
  test('facts batch upserts every entry and returns records with ids', async () => {
    const port = new FakeSemanticPort();
    const write = pick(semanticTools(port), 'memory_write');
    const result = (await write.execute(
      {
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
      write.execute({ scope: 'long', text: 'x', facts: [{ scope: 'long', text: 'y' }] }, CTX),
    ).rejects.toThrow('not both');
    await expect(write.execute({ facts: [] }, CTX)).rejects.toThrow('facts is empty');
    await expect(write.execute({ text: 'no scope' }, CTX)).rejects.toThrow('facts array');
  });

  test('single mode still returns the record', async () => {
    const port = new FakeSemanticPort();
    const write = pick(semanticTools(port), 'memory_write');
    const record = (await write.execute({ scope: 'long', text: 'solo fact' }, CTX)) as MemoryRecord;
    expect(record.id).toBe('fact-1');
  });
});

describe('memory_update batch', () => {
  test('updates batch returns records and per-id failures', async () => {
    const port = new FakeSemanticPort();
    await port.upsert(SCOPE, { scope: 'long', text: 'old', source: 'agent' });
    const update = pick(semanticTools(port), 'memory_update');
    const result = (await update.execute(
      {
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
    const update = pick(semanticTools(new FakeSemanticPort()), 'memory_update');
    await expect(
      update.execute({ id: 'a', text: 'b', updates: [{ id: 'a', text: 'c' }] }, CTX),
    ).rejects.toThrow('not both');
    await expect(update.execute({ updates: [] }, CTX)).rejects.toThrow('updates is empty');
  });
});

describe('memory_delete batch', () => {
  test('ids batch reports deleted and not_found per id', async () => {
    const port = new FakeSemanticPort();
    await port.upsert(SCOPE, { scope: 'long', text: 'one', source: 'agent' });
    await port.upsert(SCOPE, { scope: 'long', text: 'two', source: 'agent' });
    const remove = pick(semanticTools(port), 'memory_delete');
    const result = (await remove.execute({ ids: ['fact-1', 'ghost', 'fact-2'] }, CTX)) as {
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
    const remove = pick(semanticTools(port), 'memory_delete');
    const result = (await remove.execute({ id: 'fact-1' }, CTX)) as {
      deleted: string[];
      not_found: string[];
    };
    expect(result.deleted).toEqual(['fact-1']);
    expect(result.not_found).toEqual([]);
  });

  test('rejects mixed modes and empty batches', async () => {
    const remove = pick(semanticTools(new FakeSemanticPort()), 'memory_delete');
    await expect(remove.execute({ id: 'a', ids: ['b'] }, CTX)).rejects.toThrow('not both');
    await expect(remove.execute({ ids: [] }, CTX)).rejects.toThrow('ids is empty');
    await expect(remove.execute({}, CTX)).rejects.toThrow('ids array');
  });
});

describe('pin batch tools', () => {
  test('pin_set pins batch upserts entries and reports failures', async () => {
    const port = new FakePinPort();
    const set = pick(createPinTools({ port, resolveScope: () => SCOPE }), 'pin_set');
    const result = (await set.execute(
      {
        pins: [
          { key: 'style', text: 'bun only' },
          { key: '', text: 'no key' },
        ],
      },
      CTX,
    )) as { records: PinRecord[]; failed: { index: number; key?: string; error: string }[] };
    expect(result.records.map((pin) => pin.key)).toEqual(['style']);
    expect(result.failed).toEqual([{ index: 1, key: '', error: 'pin key is empty' }]);
  });

  test('pin_remove keys batch reports removed and not_found', async () => {
    const port = new FakePinPort();
    await port.upsert(SCOPE, { key: 'style', text: 'bun only', source: 'agent' });
    const remove = pick(createPinTools({ port, resolveScope: () => SCOPE }), 'pin_remove');
    const result = (await remove.execute({ keys: ['style', 'ghost'] }, CTX)) as {
      removed: string[];
      not_found: string[];
    };
    expect(result.removed).toEqual(['style']);
    expect(result.not_found).toEqual(['ghost']);
  });

  test('pin_list without params keeps the raw array shape', async () => {
    const port = new FakePinPort();
    await port.upsert(SCOPE, { key: 'zeta', text: 'last', source: 'agent' });
    await port.upsert(SCOPE, { key: 'alpha', text: 'first', source: 'agent' });
    const list = pick(createPinTools({ port, resolveScope: () => SCOPE }), 'pin_list');
    const result = (await list.execute({}, CTX)) as PinRecord[];
    expect(Array.isArray(result)).toBe(true);
    expect(result.map((pin) => pin.key)).toEqual(['zeta', 'alpha']);
  });

  test('pin_list with params filters, sorts by key and paginates', async () => {
    const port = new FakePinPort();
    await port.upsert(SCOPE, { key: 'zeta', text: 'BUN only', source: 'agent' });
    await port.upsert(SCOPE, { key: 'alpha', text: 'bun first', source: 'agent' });
    await port.upsert(SCOPE, { key: 'beta', text: 'other', source: 'agent' });
    const list = pick(createPinTools({ port, resolveScope: () => SCOPE }), 'pin_list');
    const first = (await list.execute({ query: 'BUN', limit: 1 }, CTX)) as {
      items: PinRecord[];
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(first.items.map((pin) => pin.key)).toEqual(['alpha']);
    expect(first).toMatchObject({ count: 1, total: 2, offset: 0, limit: 1, nextOffset: 1 });
    const second = (await list.execute({ query: 'bun', limit: 1, offset: 1 }, CTX)) as {
      items: PinRecord[];
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(second.items.map((pin) => pin.key)).toEqual(['zeta']);
    expect(second).toMatchObject({ count: 1, total: 2, offset: 1, limit: 1 });
    expect(second).not.toHaveProperty('nextOffset');
    const sorted = (await list.execute({ offset: 0 }, CTX)) as {
      items: PinRecord[];
      total: number;
    };
    expect(sorted.items.map((pin) => pin.key)).toEqual(['alpha', 'beta', 'zeta']);
    expect(sorted.total).toBe(3);
  });
});
