import type { MemoryRecord, SemanticScope } from '@harnesys/studio-shared';
import type { MemoryIndexState } from './memory-row';

export type MemoryTab = SemanticScope | 'all' | 'pins';

export const MEMORY_TABS: ReadonlyArray<{ value: MemoryTab; label: string }> = [
  { value: 'pins', label: 'Pins' },
  { value: 'all', label: 'All' },
  { value: 'long', label: 'Long' },
  { value: 'session', label: 'Session' },
];

export function memoryRowsForTab(tab: MemoryTab, allRows: MemoryRecord[]): MemoryRecord[] {
  if (tab === 'pins') {
    return [];
  }
  if (tab === 'all') {
    return allRows;
  }
  return allRows.filter((row) => row.scope === tab);
}

export function indexStateOf(row: MemoryRecord, model: string | null): MemoryIndexState {
  if (row.embeddingModel) {
    return model !== null && row.embeddingModel === model ? 'indexed' : 'stale';
  }
  return row.embeddingError ? 'failed' : 'missing';
}

export function indexHintOf(
  state: MemoryIndexState,
  row: MemoryRecord,
  model: string | null,
): string {
  if (state === 'indexed') {
    return `Indexed for semantic retrieval (${row.embeddingModel})`;
  }
  if (state === 'stale') {
    return row.embeddingModel
      ? `Indexed with an older model (${row.embeddingModel}) — reindex to make it searchable`
      : 'Not indexed for semantic retrieval — reindex to make it searchable';
  }
  if (state === 'failed') {
    return `Embedding failed and was not retried: ${row.embeddingError}`;
  }
  return model === null
    ? 'Not indexed — no embedding model configured'
    : 'Not indexed for semantic retrieval — reindex to make it searchable';
}
