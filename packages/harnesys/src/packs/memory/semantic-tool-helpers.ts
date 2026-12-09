import type {
  MemoryRecord,
  MemoryScopeId,
  SemanticMemoryPort,
  SemanticScope,
  SemanticTarget,
  SemanticUpsertInput,
} from '../../ports/memory.ts';
import { failureMessage } from './batch.ts';
import type {
  MemoryDeleteFailure,
  MemoryDeleteInput,
  MemoryDeleteResult,
  MemoryDeleteTarget,
  MemoryUpdateEntry,
  MemoryUpdateFailure,
  MemoryWriteEntry,
  MemoryWriteFailure,
} from './semantic-tool-inputs.ts';
import { memoryEmbeddingState } from './summary.ts';

export function decorate(record: MemoryRecord): MemoryRecord {
  return { ...record, embeddingState: record.embeddingState ?? memoryEmbeddingState(record) };
}

export function upsertInput(scopeId: MemoryScopeId, entry: MemoryWriteEntry): SemanticUpsertInput {
  return {
    scope: entry.scope,
    text: entry.text,
    key: entry.key,
    threadId: scopeId.threadId,
    source: 'agent',
    ...(entry.supersedes === undefined ? {} : { supersedes: entry.supersedes }),
  };
}

export function requireText(text: string): void {
  if (text.trim() === '') {
    throw new Error('fact text is empty');
  }
}

export function targetOf(entry: {
  id?: string;
  key?: string;
  scope?: SemanticScope;
}): SemanticTarget {
  const hasId = entry.id !== undefined && entry.id !== '';
  const hasKey = entry.key !== undefined && entry.key !== '';
  if (hasId === hasKey) {
    throw new Error('Provide exactly one of id or key');
  }
  return {
    ...(hasId ? { id: entry.id } : { key: entry.key }),
    ...(entry.scope === undefined ? {} : { scope: entry.scope }),
  };
}

export function refOf(entry: { id?: string; key?: string }): string {
  return entry.id ?? entry.key ?? '';
}

function idTargets(parsed: MemoryDeleteInput): MemoryDeleteTarget[] {
  if (parsed.id !== undefined && parsed.ids !== undefined) {
    throw new Error('Provide either id or ids, not both');
  }
  if (parsed.ids !== undefined) {
    if (parsed.ids.length === 0) {
      throw new Error('ids is empty');
    }
    return parsed.ids.map((id) => ({ ref: id, target: { id } }));
  }
  if (parsed.id !== undefined) {
    return [{ ref: parsed.id, target: { id: parsed.id } }];
  }
  return [];
}

function keyTargets(parsed: MemoryDeleteInput): MemoryDeleteTarget[] {
  if (parsed.key !== undefined && parsed.keys !== undefined) {
    throw new Error('Provide either key or keys, not both');
  }
  const scope = parsed.scope === undefined ? {} : { scope: parsed.scope };
  if (parsed.keys !== undefined) {
    if (parsed.keys.length === 0) {
      throw new Error('keys is empty');
    }
    return parsed.keys.map((key) => ({ ref: key, target: { key, ...scope } }));
  }
  if (parsed.key !== undefined) {
    return [{ ref: parsed.key, target: { key: parsed.key, ...scope } }];
  }
  return [];
}

export function deleteRefsOf(parsed: MemoryDeleteInput): MemoryDeleteTarget[] {
  const idMode = parsed.id !== undefined || parsed.ids !== undefined;
  const keyMode = parsed.key !== undefined || parsed.keys !== undefined;
  if (idMode && keyMode) {
    throw new Error('Provide either ids or keys, not both');
  }
  const targets = idMode ? idTargets(parsed) : keyTargets(parsed);
  if (targets.length === 0) {
    throw new Error('Provide an id or ids array, or a key or keys array');
  }
  return targets;
}

export async function writeBatch(
  port: SemanticMemoryPort,
  scopeId: MemoryScopeId,
  facts: MemoryWriteEntry[],
): Promise<{ records: MemoryRecord[]; failed: MemoryWriteFailure[] }> {
  if (facts.length === 0) {
    throw new Error('facts is empty');
  }
  const records: MemoryRecord[] = [];
  const failed: MemoryWriteFailure[] = [];
  for (const [index, fact] of facts.entries()) {
    try {
      requireText(fact.text);
      records.push(decorate(await port.upsert(scopeId, upsertInput(scopeId, fact))));
    } catch (error) {
      failed.push({ index, key: fact.key, error: failureMessage(error) });
    }
  }
  return { records, failed };
}

export async function updateBatch(
  port: SemanticMemoryPort,
  scopeId: MemoryScopeId,
  updates: MemoryUpdateEntry[],
): Promise<{ records: MemoryRecord[]; failed: MemoryUpdateFailure[] }> {
  if (updates.length === 0) {
    throw new Error('updates is empty');
  }
  const records: MemoryRecord[] = [];
  const failed: MemoryUpdateFailure[] = [];
  for (const update of updates) {
    try {
      requireText(update.text);
      const record = await port.update(scopeId, { ...targetOf(update), text: update.text });
      records.push(decorate(record));
    } catch (error) {
      failed.push({ ref: refOf(update), error: failureMessage(error) });
    }
  }
  return { records, failed };
}

export async function deleteBatch(
  port: SemanticMemoryPort,
  scopeId: MemoryScopeId,
  targets: MemoryDeleteTarget[],
  purge: boolean,
): Promise<MemoryDeleteResult> {
  const deleted: string[] = [];
  const not_found: string[] = [];
  const failed: MemoryDeleteFailure[] = [];
  for (const { ref, target } of targets) {
    try {
      if (await port.remove(scopeId, { ...target, purge })) {
        deleted.push(ref);
      } else {
        not_found.push(ref);
      }
    } catch (error) {
      failed.push({ ref, error: failureMessage(error) });
    }
  }
  return { mode: purge ? 'purge' : 'archive', deleted, not_found, failed };
}
