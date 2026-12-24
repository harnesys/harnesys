import type { MemoryEmbeddingState, MemoryRecord, MemorySummary } from '../../ports/memory.ts';

const FIRST_LINE_CHARS = 160;

export function memoryEmbeddingState(
  record: Pick<MemoryRecord, 'embeddingModel' | 'embeddingError'>,
): MemoryEmbeddingState {
  if (record.embeddingModel) {
    return 'indexed';
  }
  return record.embeddingError ? 'failed' : 'missing';
}

export function firstLineOf(text: string, clipChars = FIRST_LINE_CHARS): string {
  const line = text.split(/\r?\n/).find((candidate) => candidate.trim().length > 0) ?? '';
  const trimmed = line.trim();
  return trimmed.length > clipChars ? `${trimmed.slice(0, clipChars)}…` : trimmed;
}

function roundScore(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function memorySummaryOf(record: MemoryRecord): MemorySummary {
  const base = {
    id: record.id,
    scope: record.scope,
    size: record.text.length,
    updatedAt: record.updatedAt,
    accessCount: record.accessCount ?? 0,
    source: record.source,
    embedding: record.embeddingState ?? memoryEmbeddingState(record),
    firstLine: firstLineOf(record.text),
  };
  return {
    ...base,
    ...(record.key === undefined ? {} : { key: record.key }),
    ...(record.promotedAt === null || record.promotedAt === undefined
      ? {}
      : { promoted: true as const }),
    ...(record.archivedAt === null || record.archivedAt === undefined
      ? {}
      : { archivedAt: record.archivedAt }),
    ...(record.supersededBy === null || record.supersededBy === undefined
      ? {}
      : { supersededBy: record.supersededBy }),
    ...(record.score === undefined ? {} : { score: roundScore(record.score) }),
    ...(record.similarity === undefined ? {} : { similarity: roundScore(record.similarity) }),
  };
}
