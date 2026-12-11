export const SOURCE_PATH_LOCK_TTL_MS = 60 * 60_000;
export const SOURCE_PATH_LOCK_HEARTBEAT_MS = 15 * 60_000;

export type SourcePathLockKind =
  | 'attach'
  | 'materialize'
  | 'worktree.create'
  | 'worktree.remove'
  | 'switch'
  | 'relocate'
  | 'detach'
  | 'backup'
  | 'provision';

export type SourcePathLockPhase =
  | 'prepared'
  | 'files-moved'
  | 'files-removed'
  | 'db-committed'
  | 'cleaning';

export type SourcePathJournalEntry =
  | { kind: 'move'; from: string; to: string }
  | { kind: 'remove'; path: string }
  | { kind: 'create'; path: string };

export interface SourcePathLockRecord {
  orgId: string;
  hostId: string;
  operationId: string;
  kind: SourcePathLockKind;
  sourceId: string | null;
  worktreeId: string | null;
  phase: SourcePathLockPhase;
  journal: SourcePathJournalEntry[];
  acquiredAt: string;
  expiresAt: string;
}

export interface AcquireSourcePathLockInput {
  orgId: string;
  hostId: string;
  operationId: string;
  kind: SourcePathLockKind;
  sourceId?: string | null;
  worktreeId?: string | null;
  now: string;
}

export abstract class SourcePathLockPort {
  abstract acquire(input: AcquireSourcePathLockInput): Promise<SourcePathLockRecord>;
  abstract find(orgId: string, hostId: string): Promise<SourcePathLockRecord | null>;
  abstract setPhase(
    orgId: string,
    hostId: string,
    operationId: string,
    phase: SourcePathLockPhase,
  ): Promise<void>;
  abstract appendJournal(
    orgId: string,
    hostId: string,
    operationId: string,
    entry: SourcePathJournalEntry,
  ): Promise<void>;
  abstract renew(
    orgId: string,
    hostId: string,
    operationId: string,
    now: string,
  ): Promise<SourcePathLockRecord>;
  abstract release(orgId: string, hostId: string, operationId: string): Promise<void>;
  abstract findExpired(now: string): Promise<SourcePathLockRecord[]>;
}
