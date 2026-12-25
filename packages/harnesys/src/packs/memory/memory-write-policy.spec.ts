import { describe, expect, test } from 'bun:test';
import type { MemoryPolicy } from '@harnesys/contracts';
import type {
  DuplicateCandidate,
  MemoryRecord,
  MemoryScopeId,
  NearDuplicateQuery,
  SemanticGetOptions,
  SemanticMemoryPort,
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

class FakeWritePort implements SemanticMemoryPort {
  readonly records = new Map<string, MemoryRecord>();
  readonly upsertCalls: SemanticUpsertInput[] = [];
  readonly duplicateCalls: NearDuplicateQuery[] = [];
  duplicates: DuplicateCandidate[] = [];
  duplicateWhenContains?: string;
  private seq = 0;

  list(): Promise<MemoryRecord[]> {
    return Promise.resolve([...this.records.values()]);
  }

  search(_scopeId: MemoryScopeId, _input: SemanticSearchInput): Promise<MemoryRecord[]> {
    return Promise.resolve([]);
  }

  get(
    _scopeId: MemoryScopeId,
    target: SemanticTarget,
    _options?: SemanticGetOptions,
  ): Promise<MemoryRecord | null> {
    const record = target.id
      ? this.records.get(target.id)
      : [...this.records.values()].find((candidate) => candidate.key === target.key);
    return Promise.resolve(record ?? null);
  }

  findNearDuplicates(
    _scopeId: MemoryScopeId,
    input: NearDuplicateQuery,
  ): Promise<DuplicateCandidate[]> {
    this.duplicateCalls.push(input);
    if (
      this.duplicateWhenContains !== undefined &&
      !input.text.includes(this.duplicateWhenContains)
    ) {
      return Promise.resolve([]);
    }
    const candidates = this.duplicates.filter((candidate) => {
      if (input.excludeIds?.includes(candidate.id) === true) {
        return false;
      }
      return input.excludeKey === undefined || candidate.key !== input.excludeKey;
    });
    return Promise.resolve(candidates);
  }

  upsert(_scopeId: MemoryScopeId, input: SemanticUpsertInput): Promise<MemoryRecord> {
    this.upsertCalls.push(input);
    const existing = input.key
      ? [...this.records.values()].find(
          (record) => record.scope === input.scope && record.key === input.key,
        )
      : undefined;
    if (existing) {
      existing.text = input.text;
      existing.importance = input.importance ?? existing.importance;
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
      importance: input.importance ?? 5,
    };
    this.records.set(record.id, record);
    return Promise.resolve(record);
  }

  update(_scopeId: MemoryScopeId, input: SemanticUpdateInput): Promise<MemoryRecord> {
    const record = input.id
      ? this.records.get(input.id)
      : [...this.records.values()].find((candidate) => candidate.key === input.key);
    if (!record) {
      throw new Error('not found');
    }
    record.text = input.text;
    record.importance = input.importance ?? record.importance;
    return Promise.resolve(record);
  }

  remove(): Promise<boolean> {
    return Promise.resolve(false);
  }

  merge(): Promise<never> {
    throw new Error('not used');
  }
}

function toolsOf(port: FakeWritePort, policy?: MemoryPolicy): ToolDefinition[] {
  return createSemanticTools({ port, resolveScope: () => SCOPE, policy });
}

describe('memory_write write action key discipline and importance', () => {
  test('requireLongKey rejects long writes without a non-empty key', async () => {
    const port = new FakeWritePort();
    const write = pick(toolsOf(port, { requireLongKey: true }), 'memory_write');
    await expect(
      write.execute({ action: 'write', scope: 'long', text: 'no key' }, CTX),
    ).rejects.toThrow('key');
    await expect(
      write.execute({ action: 'write', scope: 'long', text: 'blank key', key: '   ' }, CTX),
    ).rejects.toThrow('key');
    await expect(
      write.execute({ action: 'write', scope: 'session', text: 'session ok' }, CTX),
    ).resolves.toBeDefined();
    await expect(
      write.execute({ action: 'write', scope: 'long', text: 'long ok', key: ' topic-slug ' }, CTX),
    ).resolves.toBeDefined();
    expect(port.upsertCalls[1]?.key).toBe('topic-slug');
  });

  test('importance is written, updated and validated', async () => {
    const port = new FakeWritePort();
    const tools = toolsOf(port);
    const write = pick(tools, 'memory_write');
    const saved = (await write.execute(
      { action: 'write', scope: 'long', text: 'important', importance: 8 },
      CTX,
    )) as MemoryRecord;
    expect(saved.importance).toBe(8);
    expect(port.upsertCalls[0]?.importance).toBe(8);
    await expect(
      write.execute({ action: 'write', scope: 'long', text: 'bad', importance: 11 }, CTX),
    ).rejects.toThrow('importance');
    await expect(
      write.execute({ action: 'write', scope: 'long', text: 'bad', importance: 1.5 }, CTX),
    ).rejects.toThrow('importance');

    const update = pick(tools, 'memory_write');
    const updated = (await update.execute(
      { action: 'update', id: saved.id, text: 'important', importance: 3 },
      CTX,
    )) as MemoryRecord;
    expect(updated.importance).toBe(3);
    const batch = (await write.execute(
      {
        action: 'write',
        facts: [
          { scope: 'long', text: 'ok', importance: 6 },
          { scope: 'long', text: 'bad', importance: 99 },
        ],
      },
      CTX,
    )) as { records: MemoryRecord[]; failed: { index: number }[] };
    expect(batch.records[0]?.importance).toBe(6);
    expect(batch.failed.map((entry) => entry.index)).toEqual([1]);
  });
});

describe('memory_write write action near-duplicate control', () => {
  const duplicate: DuplicateCandidate = {
    id: 'fact-1',
    key: 'deploy',
    similarity: 0.123456,
    firstLine: 'deploy uses kubernetes',
  };

  test('warn returns duplicates and still writes', async () => {
    const port = new FakeWritePort();
    port.duplicates = [duplicate];
    const write = pick(toolsOf(port, { writeDedupeMode: 'warn' }), 'memory_write');
    const result = (await write.execute(
      { action: 'write', scope: 'long', text: 'deploy uses k8s' },
      CTX,
    )) as {
      id: string;
      duplicates?: DuplicateCandidate[];
    };
    expect(result.id).toBe('fact-1');
    expect(result.duplicates).toEqual([
      { id: 'fact-1', key: 'deploy', similarity: 0.1235, firstLine: 'deploy uses kubernetes' },
    ]);
    expect(port.records.size).toBe(1);
  });

  test('require-supersede blocks the write and names candidates', async () => {
    const port = new FakeWritePort();
    port.duplicates = [duplicate];
    const write = pick(toolsOf(port, { writeDedupeMode: 'require-supersede' }), 'memory_write');
    await expect(
      write.execute({ action: 'write', scope: 'long', text: 'deploy uses k8s' }, CTX),
    ).rejects.toThrow(/fact-1.*supersedes.*memory_write action "update"/);
    expect(port.records.size).toBe(0);
    expect(port.upsertCalls).toHaveLength(0);
  });

  test('supersedes and key upsert exclude the target row from duplicates', async () => {
    const port = new FakeWritePort();
    port.duplicates = [duplicate];
    await port.upsert(SCOPE, { scope: 'long', text: 'old', key: 'deploy', source: 'agent' });
    const write = pick(toolsOf(port, { writeDedupeMode: 'require-supersede' }), 'memory_write');
    await expect(
      write.execute(
        { action: 'write', scope: 'long', text: 'deploy uses k8s', key: 'deploy' },
        CTX,
      ),
    ).resolves.toBeDefined();
    expect(port.duplicateCalls[0]?.excludeKey).toBe('deploy');
    port.duplicates = [{ ...duplicate, key: 'other' }];
    await expect(
      write.execute(
        { action: 'write', scope: 'long', text: 'deploy uses k8s', supersedes: ['fact-1'] },
        CTX,
      ),
    ).resolves.toBeDefined();
    expect(port.duplicateCalls[1]?.excludeIds).toEqual(['fact-1']);
  });

  test('off skips duplicate checks and batch reports partial success', async () => {
    const port = new FakeWritePort();
    port.duplicates = [duplicate];
    const off = pick(toolsOf(port, { writeDedupeMode: 'off' }), 'memory_write');
    const offResult = (await off.execute(
      { action: 'write', scope: 'long', text: 'deploy uses k8s' },
      CTX,
    )) as {
      duplicates?: DuplicateCandidate[];
    };
    expect(offResult).not.toHaveProperty('duplicates');
    expect(port.duplicateCalls).toHaveLength(0);

    const strict = pick(toolsOf(port, { writeDedupeMode: 'require-supersede' }), 'memory_write');
    port.duplicateWhenContains = 'duplicate';
    const batch = (await strict.execute(
      {
        action: 'write',
        facts: [
          { scope: 'long', text: 'duplicate one' },
          { scope: 'long', text: 'unique one' },
        ],
      },
      CTX,
    )) as { records: MemoryRecord[]; failed: { index: number; error: string }[] };
    expect(batch.records).toHaveLength(1);
    expect(batch.records[0]?.text).toBe('unique one');
    expect(batch.failed[0]?.index).toBe(0);
    expect(batch.failed[0]?.error).toContain('fact-1');
  });
});
