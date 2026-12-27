import { describe, expect, test } from 'bun:test';
import type {
  MemoryRecord,
  MemoryScopeId,
  PinPort,
  PinRecord,
  PinUpsertInput,
  SemanticMemoryPort,
  SemanticTarget,
} from '../../ports/memory.ts';
import { type ToolContext, type ToolDefinition, toolSideEffectFor } from '../../ports/tools.ts';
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

class StubSemanticPort implements SemanticMemoryPort {
  readonly records = new Map<string, MemoryRecord>();
  private seq = 0;

  add(text: string, key?: string): MemoryRecord {
    this.seq += 1;
    const record: MemoryRecord = {
      id: `fact-${String(this.seq)}`,
      scope: 'long',
      text,
      ...(key === undefined ? {} : { key }),
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      source: 'agent',
    };
    this.records.set(record.id, record);
    return record;
  }

  list(): Promise<MemoryRecord[]> {
    return Promise.resolve([...this.records.values()]);
  }

  search(): Promise<MemoryRecord[]> {
    return Promise.resolve([]);
  }

  get(_scopeId: MemoryScopeId, target: SemanticTarget): Promise<MemoryRecord | null> {
    const record = target.id
      ? this.records.get(target.id)
      : [...this.records.values()].find((candidate) => candidate.key === target.key);
    return Promise.resolve(record ?? null);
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

  merge(_scopeId: MemoryScopeId, input: { ids: string[]; key: string; text: string }) {
    const superseded: string[] = [];
    const not_found: string[] = [];
    for (const id of input.ids) {
      if (this.records.delete(id)) {
        superseded.push(id);
      } else {
        not_found.push(id);
      }
    }
    const record = this.add(input.text, input.key);
    return Promise.resolve({ record, superseded, not_found });
  }
}

class StubPinPort implements PinPort {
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

describe('merged memory tool contract', () => {
  test('unknown action names the valid actions', async () => {
    const tools = createSemanticTools({ port: new StubSemanticPort(), resolveScope: () => SCOPE });
    await expect(pick(tools, 'memory_read').execute({ action: 'delete' }, CTX)).rejects.toThrow(
      /unknown action: "delete"; valid actions: search, get, list/,
    );
    await expect(pick(tools, 'memory_write').execute({ action: 'read' }, CTX)).rejects.toThrow(
      /unknown action: "read"; valid actions: write, update, merge, delete/,
    );
    await expect(
      pick(createPinTools({ port: new StubPinPort(), resolveScope: () => SCOPE }), 'pin').execute(
        { action: 'clear' },
        CTX,
      ),
    ).rejects.toThrow(/unknown action: "clear"; valid actions: set, remove, list/);
  });

  test('sideEffect stays read for memory_read and write for writes, with per-action pin override', () => {
    const tools = createSemanticTools({ port: new StubSemanticPort(), resolveScope: () => SCOPE });
    expect(pick(tools, 'memory_read').sideEffect).toBe('read');
    expect(pick(tools, 'memory_write').sideEffect).toBe('write');
    const pin = pick(createPinTools({ port: new StubPinPort(), resolveScope: () => SCOPE }), 'pin');
    expect(pin.sideEffect).toBe('write');
    expect(toolSideEffectFor(pin, { action: 'list' })).toBe('read');
    expect(toolSideEffectFor(pin, { action: 'set' })).toBe('write');
    expect(toolSideEffectFor(pin, { action: 'remove' })).toBe('write');
  });

  test('memory_write merge combines ids into one keyed fact', async () => {
    const port = new StubSemanticPort();
    port.add('one');
    port.add('two');
    const write = pick(createSemanticTools({ port, resolveScope: () => SCOPE }), 'memory_write');
    const result = (await write.execute(
      { action: 'merge', ids: ['fact-1', 'fact-2'], key: 'merged', text: 'both' },
      CTX,
    )) as { record: MemoryRecord; superseded: string[]; not_found: string[] };
    expect(result.record.key).toBe('merged');
    expect(result.record.text).toBe('both');
    expect(result.superseded).toEqual(['fact-1', 'fact-2']);
    expect(result.not_found).toEqual([]);
  });

  test('memory_read get returns full fact and list returns compact rows', async () => {
    const port = new StubSemanticPort();
    port.add('full fact text', 'topic');
    const read = pick(createSemanticTools({ port, resolveScope: () => SCOPE }), 'memory_read');
    const fact = (await read.execute({ action: 'get', key: 'topic' }, CTX)) as MemoryRecord;
    expect(fact.text).toBe('full fact text');
    const listed = (await read.execute({ action: 'list', compact: true }, CTX)) as Array<{
      key?: string;
      firstLine: string;
    }>;
    expect(listed[0]).toEqual(
      expect.objectContaining({ key: 'topic', firstLine: 'full fact text' }),
    );
  });
});

describe('pin tool actions', () => {
  test('pin action set enforces maxItems for new keys but allows updating existing ones', async () => {
    const port = new StubPinPort();
    const set = pick(
      createPinTools({ port, resolveScope: () => SCOPE, maxItems: 1 }),
      'pin',
    ).execute;
    await set({ action: 'set', key: 'one', text: 'first' }, CTX);
    await expect(set({ action: 'set', key: 'two', text: 'second' }, CTX)).rejects.toThrow(
      /pin limit reached: at most 1 pins/,
    );
    await expect(set({ action: 'set', key: 'one', text: 'updated' }, CTX)).resolves.toMatchObject({
      key: 'one',
      text: 'updated',
    });
    const batch = (await set(
      {
        action: 'set',
        pins: [
          { key: 'one', text: 'again' },
          { key: 'two', text: 'new' },
        ],
      },
      CTX,
    )) as { records: Array<{ key: string }>; failed: Array<{ key: string; error: string }> };
    expect(batch.records.map((record) => record.key)).toEqual(['one']);
    expect(batch.failed[0]?.key).toBe('two');
    expect(batch.failed[0]?.error).toMatch(/pin limit reached/);
  });

  test('pin action set upserts a pins batch and reports failures', async () => {
    const port = new StubPinPort();
    const set = pick(createPinTools({ port, resolveScope: () => SCOPE }), 'pin');
    const result = (await set.execute(
      {
        action: 'set',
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

  test('pin action remove reports removed and not_found', async () => {
    const port = new StubPinPort();
    await port.upsert(SCOPE, { key: 'style', text: 'bun only', source: 'agent' });
    const remove = pick(createPinTools({ port, resolveScope: () => SCOPE }), 'pin');
    const result = (await remove.execute({ action: 'remove', keys: ['style', 'ghost'] }, CTX)) as {
      removed: string[];
      not_found: string[];
    };
    expect(result.removed).toEqual(['style']);
    expect(result.not_found).toEqual(['ghost']);
  });

  test('pin action list without params keeps the raw array shape', async () => {
    const port = new StubPinPort();
    await port.upsert(SCOPE, { key: 'zeta', text: 'last', source: 'agent' });
    await port.upsert(SCOPE, { key: 'alpha', text: 'first', source: 'agent' });
    const list = pick(createPinTools({ port, resolveScope: () => SCOPE }), 'pin');
    const result = (await list.execute({ action: 'list' }, CTX)) as PinRecord[];
    expect(Array.isArray(result)).toBe(true);
    expect(result.map((pin) => pin.key)).toEqual(['zeta', 'alpha']);
  });

  test('pin action list with params filters, sorts by key and paginates', async () => {
    const port = new StubPinPort();
    await port.upsert(SCOPE, { key: 'zeta', text: 'BUN only', source: 'agent' });
    await port.upsert(SCOPE, { key: 'alpha', text: 'bun first', source: 'agent' });
    await port.upsert(SCOPE, { key: 'beta', text: 'other', source: 'agent' });
    const list = pick(createPinTools({ port, resolveScope: () => SCOPE }), 'pin');
    const first = (await list.execute({ action: 'list', query: 'BUN', limit: 1 }, CTX)) as {
      items: PinRecord[];
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(first.items.map((pin) => pin.key)).toEqual(['alpha']);
    expect(first).toMatchObject({ count: 1, total: 2, offset: 0, limit: 1, nextOffset: 1 });
    const second = (await list.execute(
      { action: 'list', query: 'bun', limit: 1, offset: 1 },
      CTX,
    )) as {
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
    const sorted = (await list.execute({ action: 'list', offset: 0 }, CTX)) as {
      items: PinRecord[];
      total: number;
    };
    expect(sorted.items.map((pin) => pin.key)).toEqual(['alpha', 'beta', 'zeta']);
    expect(sorted.total).toBe(3);
  });
});
