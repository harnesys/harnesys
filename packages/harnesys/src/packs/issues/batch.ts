import { agentSourceErrorMessage, isSourceDomainError } from '../agent-source-boundary.ts';

export interface BatchOutcome<TItem, TFailure> {
  done: number;
  items: TItem[];
  failed: TFailure[];
}

function batchErrorMessage(error: unknown): string {
  if (isSourceDomainError(error)) {
    return agentSourceErrorMessage(error);
  }
  return error instanceof Error ? error.message : 'issue tool failed';
}

export async function runBatch<TEntry, TItem, TFailure>(
  entries: readonly TEntry[],
  emptyName: string,
  apply: (entry: TEntry) => Promise<TItem>,
  toFailure: (entry: TEntry, error: string) => TFailure,
): Promise<BatchOutcome<TItem, TFailure>> {
  if (entries.length === 0) {
    throw new Error(`${emptyName} is empty`);
  }
  const items: TItem[] = [];
  const failed: TFailure[] = [];
  for (const entry of entries) {
    try {
      items.push(await apply(entry));
    } catch (error) {
      failed.push(toFailure(entry, batchErrorMessage(error)));
    }
  }
  return { done: items.length, items, failed };
}
