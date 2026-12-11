import { Injectable } from '@harnesys/brix';
import type { Kysely, Transaction } from 'kysely';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import {
  type AcquireSourcePathLockInput,
  SOURCE_PATH_LOCK_TTL_MS,
  type SourcePathJournalEntry,
  type SourcePathLockKind,
  type SourcePathLockPhase,
  SourcePathLockPort,
  type SourcePathLockRecord,
} from '../../domain/source/path-lock.ts';
import {
  SourceOperationInProgressException,
  SourceOperationLockLostException,
} from '../../domain/source/source-path.error.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

const INITIAL_PHASE: SourcePathLockPhase = 'prepared';

@Injectable()
export class SourcePathLockAdapter extends SourcePathLockPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly orgs: OrgMachineStore,
  ) {
    super();
  }

  async acquire(input: AcquireSourcePathLockInput): Promise<SourcePathLockRecord> {
    let attempt = 0;
    while (true) {
      try {
        return await this.acquireOnce(input);
      } catch (error) {
        if (attempt === 0 && isUniqueViolation(error)) {
          attempt += 1;
          continue;
        }
        throw error;
      }
    }
  }

  private async acquireOnce(input: AcquireSourcePathLockInput): Promise<SourcePathLockRecord> {
    return await orgTransactions().runInTransaction(
      input.orgId,
      () => this.acquireLocked(input),
      'source path lock acquire',
    );
  }

  private async acquireLocked(input: AcquireSourcePathLockInput): Promise<SourcePathLockRecord> {
    const session = await this.provider.openOrg(input.orgId);
    const executor = writeExecutorFor(input.orgId);
    const existing = await rowLocked(
      executor
        .selectFrom('source_path_locks')
        .selectAll()
        .where('org_id', '=', input.orgId)
        .where('host_id', '=', input.hostId),
      session,
    ).executeTakeFirst();
    const expiresAt = expiresAtFrom(input.now);
    if (!existing) {
      await executor
        .insertInto('source_path_locks')
        .values({
          ...lockValues(input, expiresAt),
          phase: INITIAL_PHASE,
          journal_json: '[]',
          acquired_at: input.now,
        })
        .execute();
      return await requireLock(executor, input.orgId, input.hostId);
    }
    if (existing.operation_id === input.operationId) {
      await executor
        .updateTable('source_path_locks')
        .set(lockValues(input, expiresAt))
        .where('org_id', '=', input.orgId)
        .where('host_id', '=', input.hostId)
        .where('operation_id', '=', input.operationId)
        .execute();
      return await requireLock(executor, input.orgId, input.hostId);
    }
    if (existing.expires_at > input.now) {
      throw new SourceOperationInProgressException(
        existing.kind,
        await sourceNameOf(executor, input.orgId, existing.source_id),
        existing.acquired_at,
      );
    }
    await executor
      .updateTable('source_path_locks')
      .set({
        ...lockValues(input, expiresAt),
        phase: INITIAL_PHASE,
        journal_json: '[]',
        acquired_at: input.now,
      })
      .where('org_id', '=', input.orgId)
      .where('host_id', '=', input.hostId)
      .execute();
    return await requireLock(executor, input.orgId, input.hostId);
  }

  async find(orgId: string, hostId: string): Promise<SourcePathLockRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('source_path_locks')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('host_id', '=', hostId)
      .executeTakeFirst();
    return row ? mapLock(row) : null;
  }

  async setPhase(
    orgId: string,
    hostId: string,
    operationId: string,
    phase: SourcePathLockPhase,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('source_path_locks')
          .set({ phase })
          .where('org_id', '=', orgId)
          .where('host_id', '=', hostId)
          .where('operation_id', '=', operationId)
          .returning('operation_id')
          .executeTakeFirst();
        if (!row) {
          throw new SourceOperationLockLostException(operationId);
        }
      },
      'source path lock phase',
    );
  }

  async appendJournal(
    orgId: string,
    hostId: string,
    operationId: string,
    entry: SourcePathJournalEntry,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const existing = await rowLocked(
          executor
            .selectFrom('source_path_locks')
            .select(['journal_json', 'operation_id'])
            .where('org_id', '=', orgId)
            .where('host_id', '=', hostId),
          session,
        ).executeTakeFirst();
        if (!existing || existing.operation_id !== operationId) {
          throw new SourceOperationLockLostException(operationId);
        }
        const journal = [...parseJournal(existing.journal_json), entry];
        await executor
          .updateTable('source_path_locks')
          .set({ journal_json: JSON.stringify(journal) })
          .where('org_id', '=', orgId)
          .where('host_id', '=', hostId)
          .where('operation_id', '=', operationId)
          .execute();
      },
      'source path lock journal',
    );
  }

  async renew(
    orgId: string,
    hostId: string,
    operationId: string,
    now: string,
  ): Promise<SourcePathLockRecord> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('source_path_locks')
          .set({ expires_at: expiresAtFrom(now) })
          .where('org_id', '=', orgId)
          .where('host_id', '=', hostId)
          .where('operation_id', '=', operationId)
          .returningAll()
          .executeTakeFirst();
        if (!row) {
          throw new SourceOperationLockLostException(operationId);
        }
        return mapLock(row);
      },
      'source path lock renew',
    );
  }

  async release(orgId: string, hostId: string, operationId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('source_path_locks')
          .where('org_id', '=', orgId)
          .where('host_id', '=', hostId)
          .where('operation_id', '=', operationId)
          .execute();
      },
      'source path lock release',
    );
  }

  async findExpired(now: string): Promise<SourcePathLockRecord[]> {
    const expired: SourcePathLockRecord[] = [];
    for (const entry of this.orgs.list()) {
      const session = await this.provider.openOrg(entry.orgId);
      const rows = await kyselyExecutorFor(entry.orgId, session)
        .selectFrom('source_path_locks')
        .selectAll()
        .where('expires_at', '<=', now)
        .execute();
      expired.push(...rows.map(mapLock));
    }
    return expired;
  }
}

async function requireLock(
  executor: OrgExecutor,
  orgId: string,
  hostId: string,
): Promise<SourcePathLockRecord> {
  const row = await executor
    .selectFrom('source_path_locks')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('host_id', '=', hostId)
    .executeTakeFirst();
  if (!row) {
    throw new Error(`source path lock missing after acquire: ${orgId}/${hostId}`);
  }
  return mapLock(row);
}

function expiresAtFrom(now: string): string {
  return new Date(Date.parse(now) + SOURCE_PATH_LOCK_TTL_MS).toISOString();
}

function mapLock(row: {
  org_id: string;
  host_id: string;
  operation_id: string;
  kind: string;
  source_id: string | null;
  worktree_id: string | null;
  phase: string;
  journal_json: string;
  acquired_at: string;
  expires_at: string;
}): SourcePathLockRecord {
  return {
    orgId: row.org_id,
    hostId: row.host_id,
    operationId: row.operation_id,
    kind: row.kind as SourcePathLockKind,
    sourceId: row.source_id,
    worktreeId: row.worktree_id,
    phase: row.phase as SourcePathLockPhase,
    journal: parseJournal(row.journal_json),
    acquiredAt: row.acquired_at,
    expiresAt: row.expires_at,
  };
}

function parseJournal(raw: string | null | undefined): SourcePathJournalEntry[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isJournalEntry);
  } catch {
    return [];
  }
}

function isJournalEntry(value: unknown): value is SourcePathJournalEntry {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const entry = value as Record<string, unknown>;
  if (entry.kind === 'move') {
    return typeof entry.from === 'string' && typeof entry.to === 'string';
  }
  if (entry.kind === 'remove' || entry.kind === 'create') {
    return typeof entry.path === 'string';
  }
  return false;
}

function lockValues(input: AcquireSourcePathLockInput, expiresAt: string) {
  return {
    org_id: input.orgId,
    host_id: input.hostId,
    operation_id: input.operationId,
    kind: input.kind,
    source_id: input.sourceId ?? null,
    worktree_id: input.worktreeId ?? null,
    expires_at: expiresAt,
  };
}

async function sourceNameOf(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string | null,
): Promise<string | null> {
  if (!sourceId) {
    return null;
  }
  const row = await executor
    .selectFrom('sources')
    .select('name')
    .where('org_id', '=', orgId)
    .where('id', '=', sourceId)
    .executeTakeFirst();
  return row?.name ?? null;
}
