import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import { OrgMachineStore } from '../../../../domain/machine/org-machine-store.port.ts';
import { OrgTransactionPort } from '../../../../domain/persistence/org-transaction.port.ts';
import { currentTransactionScope } from '../../../../domain/persistence/transaction-context.ts';
import type { WorkflowEventAppendInput } from '../../../../domain/workflow/run/workflow-event-repository.port.ts';
import { WorkflowEventRepositoryPort } from '../../../../domain/workflow/run/workflow-event-repository.port.ts';
import { WorkflowRunNotFoundException } from '../../../../domain/workflow/run/workflow-run.errors.ts';
import type { WorkflowEventRecord } from '../../../../domain/workflow/run/workflow-run.ts';
import { isUniqueViolation } from '../../../persistence/db-constraint.ts';
import { lockRow } from '../../../persistence/org-sql.ts';
import { PersistenceProvider } from '../../../persistence/persistence-provider.ts';
import { eventFromRow, eventInsertValues } from './workflow-aux-sql.mapping.ts';
import { readWorkflowSql, writeWorkflowSql } from './workflow-sql.access.ts';

const APPEND_RETRIES = 3;

@Injectable()
export class WorkflowEventSqlRepository extends WorkflowEventRepositoryPort {
  private readonly runOrgCache = new Map<string, string>();

  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly orgs?: OrgMachineStore,
  ) {
    super();
  }

  override async append(input: WorkflowEventAppendInput): Promise<WorkflowEventRecord> {
    const orgId = await this.resolveOrg(input.runId, input.orgId);
    for (let attempt = 0; attempt < APPEND_RETRIES; attempt += 1) {
      try {
        return await writeWorkflowSql(
          this.provider,
          this.transactions,
          orgId,
          'workflow event append',
          async (executor, session) => {
            const run = await lockRow(
              executor
                .selectFrom('workflow_runs')
                .select(['id', 'org_id'])
                .where('org_id', '=', orgId)
                .where('id', '=', input.runId),
              session,
            ).executeTakeFirst();
            if (run === undefined) {
              throw new WorkflowRunNotFoundException(input.runId);
            }
            const maxRow = await executor
              .selectFrom('workflow_events')
              .select((eb) => eb.fn.max('seq').as('max_seq'))
              .where('run_id', '=', input.runId)
              .executeTakeFirst();
            const seq = Number(maxRow?.max_seq ?? 0) + 1;
            const row = await executor
              .insertInto('workflow_events')
              .values(
                eventInsertValues({
                  id: randomUUID(),
                  orgId: run.org_id,
                  runId: input.runId,
                  seq,
                  type: input.type,
                  payload: input.payload,
                  createdAt: input.createdAt,
                }),
              )
              .returningAll()
              .executeTakeFirstOrThrow();
            return eventFromRow(row);
          },
        );
      } catch (error) {
        if (isUniqueViolation(error) && attempt < APPEND_RETRIES - 1) {
          continue;
        }
        throw error;
      }
    }
    throw new Error(`workflow event append failed after ${APPEND_RETRIES} attempts`);
  }

  override async list(runId: string, orgId?: string): Promise<WorkflowEventRecord[]> {
    const org = await this.resolveOrg(runId, orgId);
    return await readWorkflowSql(this.provider, org, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_events')
        .selectAll()
        .where('run_id', '=', runId)
        .orderBy('seq', 'asc')
        .execute();
      return rows.map(eventFromRow);
    });
  }

  override async listAfter(
    runId: string,
    fromSeq: number,
    limit = 500,
    orgId?: string,
  ): Promise<WorkflowEventRecord[]> {
    const org = await this.resolveOrg(runId, orgId);
    return await readWorkflowSql(this.provider, org, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_events')
        .selectAll()
        .where('run_id', '=', runId)
        .where('seq', '>', fromSeq)
        .orderBy('seq', 'asc')
        .limit(limit)
        .execute();
      return rows.map(eventFromRow);
    });
  }

  override async latestSeq(runId: string, orgId?: string): Promise<number> {
    const org = await this.resolveOrg(runId, orgId);
    return await readWorkflowSql(this.provider, org, async (executor) => {
      const row = await executor
        .selectFrom('workflow_events')
        .select((eb) => eb.fn.max('seq').as('max_seq'))
        .where('run_id', '=', runId)
        .executeTakeFirst();
      return Number(row?.max_seq ?? 0);
    });
  }

  override async find(
    runId: string,
    seq: number,
    orgId?: string,
  ): Promise<WorkflowEventRecord | undefined> {
    const org = await this.resolveOrg(runId, orgId);
    return await readWorkflowSql(this.provider, org, async (executor) => {
      const row = await executor
        .selectFrom('workflow_events')
        .selectAll()
        .where('run_id', '=', runId)
        .where('seq', '=', seq)
        .executeTakeFirst();
      return row === undefined ? undefined : eventFromRow(row);
    });
  }

  private async resolveOrg(runId: string, explicit?: string): Promise<string> {
    if (explicit !== undefined) {
      this.runOrgCache.set(runId, explicit);
      return explicit;
    }
    const cached = this.runOrgCache.get(runId);
    if (cached !== undefined) {
      return cached;
    }
    const scopeOrg = currentTransactionScope()?.orgId;
    if (scopeOrg !== undefined) {
      this.runOrgCache.set(runId, scopeOrg);
      return scopeOrg;
    }
    for (const entry of this.orgs?.list() ?? []) {
      const found = await readWorkflowSql(this.provider, entry.orgId, async (executor) => {
        const row = await executor
          .selectFrom('workflow_runs')
          .select('org_id')
          .where('id', '=', runId)
          .executeTakeFirst();
        return row?.org_id;
      });
      if (found !== undefined) {
        this.runOrgCache.set(runId, found);
        return found;
      }
    }
    throw new WorkflowRunNotFoundException(runId);
  }
}
