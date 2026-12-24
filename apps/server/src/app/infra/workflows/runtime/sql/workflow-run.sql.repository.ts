import { Injectable } from '@harnesys/brix';
import { sql } from 'kysely';
import { OrgTransactionPort } from '../../../../domain/persistence/org-transaction.port.ts';
import { WorkflowRunConflictException } from '../../../../domain/workflow/run/workflow-run.errors.ts';
import type {
  WorkflowLeaseClaimInput,
  WorkflowLeaseClaimResult,
  WorkflowLeasedUpdateInput,
  WorkflowLeaseReleaseInput,
  WorkflowLeaseRenewInput,
  WorkflowRunListFilter,
  WorkflowRunListPage,
  WorkflowRunPatch,
  WorkflowRunRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../../domain/workflow/run/workflow-run-repository.port.ts';
import { isUniqueViolation } from '../../../persistence/db-constraint.ts';
import { PersistenceProvider } from '../../../persistence/persistence-provider.ts';
import { encodeRunCursor, withRunNamesMany } from './workflow-run.sql.enrichment.ts';
import { applyRunListFilters } from './workflow-run.sql.list.ts';
import { readWorkflowSql, writeWorkflowSql } from './workflow-sql.access.ts';
import { runFromRow, runInsertValues, runPatchValues } from './workflow-sql.mapping.ts';

async function withRunNames(
  executor: Parameters<typeof withRunNamesMany>[0],
  orgId: string,
  record: WorkflowRunRecord,
): Promise<WorkflowRunRecord> {
  const [enriched] = await withRunNamesMany(executor, orgId, [record]);
  return enriched ?? record;
}

const RECOVERABLE_STATUSES = ['queued', 'running', 'waiting', 'waiting_capacity'];
const TERMINAL_STATUSES = ['completed', 'failed', 'cancelled', 'timeout'];
const NON_CLAIMABLE_STATUSES = ['paused', ...TERMINAL_STATUSES];

@Injectable()
export class WorkflowRunSqlRepository extends WorkflowRunRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  override async find(orgId: string, runId: string): Promise<WorkflowRunRecord | undefined> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const row = await executor
        .selectFrom('workflow_runs')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', '=', runId)
        .executeTakeFirst();
      if (row === undefined) {
        return undefined;
      }
      return await withRunNames(executor, orgId, runFromRow(row));
    });
  }

  override async findByIdempotencyKey(
    orgId: string,
    idempotencyKey: string,
  ): Promise<WorkflowRunRecord | undefined> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const row = await executor
        .selectFrom('workflow_runs')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('idempotency_key', '=', idempotencyKey)
        .executeTakeFirst();
      if (row === undefined) {
        return undefined;
      }
      return await withRunNames(executor, orgId, runFromRow(row));
    });
  }

  override async insert(record: WorkflowRunRecord): Promise<WorkflowRunRecord> {
    try {
      return await writeWorkflowSql(
        this.provider,
        this.transactions,
        record.orgId,
        'workflow run insert',
        async (executor) => {
          const row = await executor
            .insertInto('workflow_runs')
            .values(runInsertValues(record))
            .returningAll()
            .executeTakeFirstOrThrow();
          const mapped = runFromRow(row);
          return {
            ...mapped,
            ...(record.definitionName === undefined
              ? {}
              : { definitionName: record.definitionName }),
            ...(record.versionNumber === undefined ? {} : { versionNumber: record.versionNumber }),
          };
        },
      );
    } catch (error) {
      if (isUniqueViolation(error) && record.idempotencyKey !== null) {
        throw new WorkflowRunConflictException(
          `workflow run with idempotency key ${record.idempotencyKey} already exists`,
          { idempotencyKey: record.idempotencyKey },
        );
      }
      throw error;
    }
  }

  override async update(
    orgId: string,
    runId: string,
    patch: WorkflowRunPatch,
  ): Promise<WorkflowRunRecord | undefined> {
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      orgId,
      'workflow run update',
      async (executor) => {
        const values = runPatchValues(patch);
        if (Object.keys(values).length === 0) {
          const current = await executor
            .selectFrom('workflow_runs')
            .selectAll()
            .where('org_id', '=', orgId)
            .where('id', '=', runId)
            .executeTakeFirst();
          return current === undefined
            ? undefined
            : await withRunNames(executor, orgId, runFromRow(current));
        }
        const row = await executor
          .updateTable('workflow_runs')
          .set(values)
          .where('org_id', '=', orgId)
          .where('id', '=', runId)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? undefined : await withRunNames(executor, orgId, runFromRow(row));
      },
    );
  }

  override async list(orgId: string, filter: WorkflowRunListFilter): Promise<WorkflowRunListPage> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const baseQuery = executor
        .selectFrom('workflow_runs')
        .selectAll()
        .where('org_id', '=', orgId);
      const query = applyRunListFilters(baseQuery, filter);
      if (query === null) {
        return { items: [], nextCursor: null };
      }
      const rows = await query
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(filter.limit + 1)
        .execute();
      const hasMore = rows.length > filter.limit;
      const page = hasMore ? rows.slice(0, filter.limit) : rows;
      const items = await withRunNamesMany(executor, orgId, page.map(runFromRow));
      const last = page[page.length - 1];
      return {
        items,
        nextCursor: hasMore && last !== undefined ? encodeRunCursor(last) : null,
      };
    });
  }

  override async listByDefinition(
    orgId: string,
    definitionId: string,
  ): Promise<WorkflowRunRecord[]> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_runs')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('definition_id', '=', definitionId)
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();
      return await withRunNamesMany(executor, orgId, rows.map(runFromRow));
    });
  }

  override async listRecoverable(orgId: string, limit = 100): Promise<WorkflowRunRecord[]> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_runs')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('status', 'in', RECOVERABLE_STATUSES)
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .limit(limit)
        .execute();
      return await withRunNamesMany(executor, orgId, rows.map(runFromRow));
    });
  }

  override async listChildRuns(orgId: string, parentRunId: string): Promise<WorkflowRunRecord[]> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_runs')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('parent_run_id', '=', parentRunId)
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();
      return await withRunNamesMany(executor, orgId, rows.map(runFromRow));
    });
  }

  override async claimLease(input: WorkflowLeaseClaimInput): Promise<WorkflowLeaseClaimResult> {
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      input.orgId,
      'workflow run lease claim',
      async (executor) => {
        let query = executor
          .updateTable('workflow_runs')
          .set({
            lease_owner: input.owner,
            lease_expires_at: input.expiresAt,
            lease_epoch: sql<number>`lease_epoch + 1`,
          })
          .where('org_id', '=', input.orgId)
          .where('id', '=', input.runId)
          .where('status', 'not in', NON_CLAIMABLE_STATUSES)
          .where((eb) =>
            eb.or([
              eb('lease_owner', 'is', null),
              eb('lease_expires_at', 'is', null),
              eb('lease_expires_at', '<=', input.now),
            ]),
          );
        if (input.expectedEpoch !== undefined) {
          query = query.where('lease_epoch', '=', input.expectedEpoch);
        }
        const updated = await query.returning(['lease_epoch']).executeTakeFirst();
        if (updated !== undefined) {
          return { claimed: true, leaseEpoch: Number(updated.lease_epoch) };
        }
        const current = await executor
          .selectFrom('workflow_runs')
          .select(['lease_epoch'])
          .where('org_id', '=', input.orgId)
          .where('id', '=', input.runId)
          .executeTakeFirst();
        return { claimed: false, leaseEpoch: Number(current?.lease_epoch ?? 0) };
      },
    );
  }

  override async renewLease(input: WorkflowLeaseRenewInput): Promise<boolean> {
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      input.orgId,
      'workflow run lease renew',
      async (executor) => {
        const row = await executor
          .updateTable('workflow_runs')
          .set({ lease_expires_at: input.expiresAt })
          .where('org_id', '=', input.orgId)
          .where('id', '=', input.runId)
          .where('lease_owner', '=', input.owner)
          .where('lease_epoch', '=', input.epoch)
          .where('status', 'not in', TERMINAL_STATUSES)
          .returning('id')
          .executeTakeFirst();
        return row !== undefined;
      },
    );
  }

  override async releaseLease(input: WorkflowLeaseReleaseInput): Promise<boolean> {
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      input.orgId,
      'workflow run lease release',
      async (executor) => {
        const row = await executor
          .updateTable('workflow_runs')
          .set({ lease_owner: null, lease_expires_at: null })
          .where('org_id', '=', input.orgId)
          .where('id', '=', input.runId)
          .where('lease_owner', '=', input.owner)
          .where('lease_epoch', '=', input.epoch)
          .returning('id')
          .executeTakeFirst();
        return row !== undefined;
      },
    );
  }

  override async updateLeased(
    input: WorkflowLeasedUpdateInput,
  ): Promise<WorkflowRunRecord | undefined> {
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      input.orgId,
      'workflow run leased update',
      async (executor) => {
        const existing = await executor
          .selectFrom('workflow_runs')
          .selectAll()
          .where('org_id', '=', input.orgId)
          .where('id', '=', input.runId)
          .where('lease_owner', '=', input.owner)
          .where('lease_epoch', '=', input.epoch)
          .executeTakeFirst();
        if (existing === undefined || NON_CLAIMABLE_STATUSES.includes(existing.status)) {
          return undefined;
        }
        const values = runPatchValues(input.patch);
        if (Object.keys(values).length === 0) {
          return await withRunNames(executor, input.orgId, runFromRow(existing));
        }
        const row = await executor
          .updateTable('workflow_runs')
          .set(values)
          .where('org_id', '=', input.orgId)
          .where('id', '=', input.runId)
          .where('lease_owner', '=', input.owner)
          .where('lease_epoch', '=', input.epoch)
          .where('status', 'not in', NON_CLAIMABLE_STATUSES)
          .returningAll()
          .executeTakeFirst();
        return row === undefined
          ? undefined
          : await withRunNames(executor, input.orgId, runFromRow(row));
      },
    );
  }
}
