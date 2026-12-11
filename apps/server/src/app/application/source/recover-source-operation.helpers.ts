import { existsSync, rmSync } from 'node:fs';
import type { SourcePathJournalEntry } from '../../domain/source/path-lock.ts';

export type JournaledMove = Extract<SourcePathJournalEntry, { kind: 'move' }>;
export type MoveStatus = 'moved' | 'pending' | 'ambiguous';

export interface ClassifiedMove {
  move: JournaledMove;
  status: MoveStatus;
}

export function journalMoves(journal: SourcePathJournalEntry[]): JournaledMove[] {
  return journal.filter((entry): entry is JournaledMove => entry.kind === 'move');
}

export function statusOf(move: JournaledMove): MoveStatus {
  const fromExists = existsSync(move.from);
  const toExists = existsSync(move.to);
  if (!fromExists && toExists) {
    return 'moved';
  }
  if (fromExists && !toExists) {
    return 'pending';
  }
  return 'ambiguous';
}

export function ownsOperation(rowOperationId: string | null, lockOperationId: string): boolean {
  return rowOperationId === null || rowOperationId === lockOperationId;
}

export function removeOwnedPartial(path: string, operationId: string): void {
  const partial = `${path}.harnesys-partial-${operationId}`;
  if (existsSync(partial)) {
    rmSync(partial, { recursive: true, force: true });
  }
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
