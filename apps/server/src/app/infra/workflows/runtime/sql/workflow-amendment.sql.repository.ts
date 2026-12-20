import { Injectable } from '@harnesys/brix';
import type { ActorRef } from '@harnesys/contracts';
import type { WorkflowAmendmentRecord } from '../../../../domain/workflow/run/workflow-run.ts';
import { WorkflowAmendmentRepositoryPort } from '../../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import { OrgTransactionPort } from '../../../../domain/persistence/org-transaction.port.ts';
import { currentTransactionScope } from '../../../../domain/persistence/transaction-context.ts';
import { OrgMachineStore } from '../../../../domain/machine/org-machine-store.port.ts';
import { WorkflowActorRefPort } from '../../../../domain/workflow/definition/workflow-actor.port.ts';
import { PersistenceProvider } from '../../../persistence/persistence-provider.ts';
import { readWorkflowSql, writeWorkflowSql } from './workflow-sql.access.ts';
import {
  amendmentFromRow,
  amendmentInsertValues,
  type WorkflowAmendmentRow,
} from './workflow-aux-sql.mapping.ts';

@Injectable()
export class WorkflowAmendmentSqlRepository extends WorkflowAmendmentRepositoryPort {
  private readonly orgCache = new Map<string, string>();

  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly actors?: WorkflowActorRefPort,
    private readonly orgs?: OrgMachineStore,
  ) {
    super();
  }

  override async find(
    orgId: string,
    amendmentId: string,
  ): Promise<WorkflowAmendmentRecord | undefined> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const row = await executor
        .selectFrom('workflow_run_amendments')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', '=', amendmentId)
        .executeTakeFirst();
      return row === undefined ? undefined : await this.mapRow(orgId, row);
    });
  }

  override async listByRun(orgId: string, runId: string): Promise<WorkflowAmendmentRecord[]> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_run_amendments')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('run_id', '=', runId)
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();
      const records: WorkflowAmendmentRecord[] = [];
      for (const row of rows) {
        records.push(await this.mapRow(orgId, row));
      }
      return records;
    });
  }

  override async insert(
    amendment: WorkflowAmendmentRecord,
    orgId?: string,
  ): Promise<WorkflowAmendmentRecord> {
    const org = await this.resolveOrg(amendment.runId, orgId);
    await writeWorkflowSql(
      this.provider,
      this.transactions,
      org,
      'workflow amendment insert',
      async (executor) => {
        await executor
          .insertInto('workflow_run_amendments')
          .values(amendmentInsertValues(amendment, org))
          .execute();
      },
    );
    return amendment;
  }

  private async mapRow(
    orgId: string,
    row: WorkflowAmendmentRow,
  ): Promise<WorkflowAmendmentRecord> {
    const actorId = row.created_by;
    const createdBy: ActorRef | null =
      actorId === null || this.actors === undefined
        ? null
        : await this.actors.resolveActorRefById(orgId, actorId);
    return amendmentFromRow(row, createdBy);
  }

  private async resolveOrg(runId: string, explicit?: string): Promise<string> {
    if (explicit !== undefined) {
      this.orgCache.set(runId, explicit);
      return explicit;
    }
    const cached = this.orgCache.get(runId);
    if (cached !== undefined) {
      return cached;
    }
    const scopeOrg = currentTransactionScope()?.orgId;
    if (scopeOrg !== undefined) {
      return scopeOrg;
    }
    if (this.orgs !== undefined) {
      for (const entry of this.orgs.list()) {
        const found = await readWorkflowSql(this.provider, entry.orgId, async (executor) => {
          const row = await executor
            .selectFrom('workflow_runs')
            .select('org_id')
            .where('id', '=', runId)
            .executeTakeFirst();
          return row?.org_id;
        });
        if (found !== undefined) {
          this.orgCache.set(runId, found);
          return found;
        }
      }
    }
    throw new Error(`workflow run org not found for amendment run ${runId}`);
  }
}
