import { DEFAULT_MEMORY_POLICY, type MemoryPolicy } from '@harnesys/contracts';
import type {
  DuplicateCandidate,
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
  MemoryWriteInput,
} from './semantic-tool-inputs.ts';
import { memoryEmbeddingState } from './summary.ts';

export function decorate(record: MemoryRecord): MemoryRecord {
  return { ...record, embeddingState: record.embeddingState ?? memoryEmbeddingState(record) };
}

export function normalizeKey(key: string | undefined): string | undefined {
  if (key === undefined) {
    return undefined;
  }
  const trimmed = key.trim();
  return trimmed === '' ? undefined : trimmed;
}

export function validateImportance(value: unknown): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 10) {
    throw new Error('importance must be an integer between 0 and 10');
  }
  return value;
}

function policyNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' ? value : fallback;
}

function policyFlag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function dedupeModeOf(
  policy: MemoryPolicy | undefined,
): 'off' | 'warn' | 'require-supersede' {
  const mode = policy?.writeDedupeMode;
  if (mode === 'off' || mode === 'warn' || mode === 'require-supersede') {
    return mode;
  }
  return DEFAULT_MEMORY_POLICY.writeDedupeMode;
}

export function requireLongKeyOf(
  scope: SemanticScope,
  key: string | undefined,
  policy: MemoryPolicy | undefined,
): void {
  const required = policyFlag(policy?.requireLongKey, DEFAULT_MEMORY_POLICY.requireLongKey);
  if (required && scope === 'long' && key === undefined) {
    throw new Error(
      'long-scope memory requires a non-empty key; use a short stable key, e.g. <topic>-<slug>',
    );
  }
}

export function upsertInput(scopeId: MemoryScopeId, entry: MemoryWriteEntry): SemanticUpsertInput {
  const key = normalizeKey(entry.key);
  return {
    scope: entry.scope,
    text: entry.text,
    ...(key === undefined ? {} : { key }),
    threadId: scopeId.threadId,
    source: 'agent',
    ...(entry.supersedes === undefined ? {} : { supersedes: entry.supersedes }),
    ...(entry.importance === undefined ? {} : { importance: entry.importance }),
  };
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export async function nearDuplicatesOf(
  port: SemanticMemoryPort,
  scopeId: MemoryScopeId,
  entry: MemoryWriteEntry,
  key: string | undefined,
  policy: MemoryPolicy | undefined,
): Promise<DuplicateCandidate[]> {
  const mode = dedupeModeOf(policy);
  if (mode === 'off' || port.findNearDuplicates === undefined) {
    return [];
  }
  const threshold = policyNumber(
    policy?.writeDedupeThreshold,
    DEFAULT_MEMORY_POLICY.writeDedupeThreshold,
  );
  const found = await port.findNearDuplicates(scopeId, {
    text: entry.text,
    scope: entry.scope,
    ...(scopeId.threadId === undefined ? {} : { threadId: scopeId.threadId }),
    threshold,
    ...(key === undefined ? {} : { excludeKey: key }),
    ...(entry.supersedes === undefined ? {} : { excludeIds: entry.supersedes }),
    limit: 3,
  });
  return found.slice(0, 3).map((candidate) => ({
    id: candidate.id,
    ...(candidate.key === undefined ? {} : { key: candidate.key }),
    similarity: round4(candidate.similarity),
    firstLine: candidate.firstLine,
  }));
}

export function duplicateErrorOf(duplicates: DuplicateCandidate[]): Error {
  const candidates = duplicates
    .map(
      (candidate) =>
        `${candidate.id}${candidate.key === undefined ? '' : ` (${candidate.key})`} similarity ${String(candidate.similarity)}: ${candidate.firstLine}`,
    )
    .join('; ');
  const ids = duplicates.map((candidate) => candidate.id).join(', ');
  return new Error(
    `near-duplicate memory found: ${candidates}. Call memory_write action "write" with supersedes: [${ids}], or use memory_write action "update" / action "merge".`,
  );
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

export async function writeSingle(
  port: SemanticMemoryPort,
  scopeId: MemoryScopeId,
  input: MemoryWriteInput,
  policy?: MemoryPolicy,
): Promise<MemoryRecord & { duplicates?: DuplicateCandidate[] }> {
  if (input.scope === undefined || input.text === undefined) {
    throw new Error('Provide scope and text, or a facts array');
  }
  requireText(input.text);
  const key = normalizeKey(input.key);
  requireLongKeyOf(input.scope, key, policy);
  const importance = validateImportance(input.importance);
  const entry = {
    scope: input.scope,
    text: input.text,
    ...(key === undefined ? {} : { key }),
    ...(input.supersedes === undefined ? {} : { supersedes: input.supersedes }),
    ...(importance === undefined ? {} : { importance }),
  };
  const duplicates = await nearDuplicatesOf(port, scopeId, entry, key, policy);
  if (dedupeModeOf(policy) === 'require-supersede' && duplicates.length > 0) {
    throw duplicateErrorOf(duplicates);
  }
  const record = decorate(await port.upsert(scopeId, upsertInput(scopeId, entry)));
  return duplicates.length > 0 ? { ...record, duplicates } : record;
}

export async function writeBatch(
  port: SemanticMemoryPort,
  scopeId: MemoryScopeId,
  facts: MemoryWriteEntry[],
  policy?: MemoryPolicy,
): Promise<{
  records: Array<MemoryRecord & { duplicates?: DuplicateCandidate[] }>;
  failed: MemoryWriteFailure[];
}> {
  if (facts.length === 0) {
    throw new Error('facts is empty');
  }
  const mode = dedupeModeOf(policy);
  const records: Array<MemoryRecord & { duplicates?: DuplicateCandidate[] }> = [];
  const failed: MemoryWriteFailure[] = [];
  for (const [index, fact] of facts.entries()) {
    try {
      requireText(fact.text);
      const key = normalizeKey(fact.key);
      requireLongKeyOf(fact.scope, key, policy);
      validateImportance(fact.importance);
      const duplicates = await nearDuplicatesOf(port, scopeId, fact, key, policy);
      if (mode === 'require-supersede' && duplicates.length > 0) {
        throw duplicateErrorOf(duplicates);
      }
      const record = decorate(await port.upsert(scopeId, upsertInput(scopeId, fact)));
      records.push(duplicates.length > 0 ? { ...record, duplicates } : record);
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
      const importance = validateImportance(update.importance);
      const record = await port.update(scopeId, {
        ...targetOf(update),
        text: update.text,
        ...(importance === undefined ? {} : { importance }),
      });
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
