import type { StorageMode } from '../../domain/persistence/storage-mode.ts';

interface RowLockable<Q> {
  forUpdate(): Q;
}

export function rowLocked<Q extends RowLockable<Q>>(query: Q, mode: StorageMode): Q {
  return mode === 'postgres' ? query.forUpdate() : query;
}
