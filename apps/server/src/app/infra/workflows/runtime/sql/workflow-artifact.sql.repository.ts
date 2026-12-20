import { Injectable } from '@harnesys/brix';
import type { WorkflowArtifactRecord } from '../../../../domain/workflow/run/workflow-run.ts';
import { WorkflowArtifactRepositoryPort } from '../../../../domain/workflow/run/workflow-artifact-repository.port.ts';
import { workflowArtifactExpiredAt } from '../../../../domain/workflow/run/workflow-artifact-retention.ts';
import { OrgTransactionPort } from '../../../../domain/persistence/org-transaction.port.ts';
import { OrgMachineStore } from '../../../../domain/machine/org-machine-store.port.ts';
import { PersistenceProvider } from '../../../persistence/persistence-provider.ts';
import { readWorkflowSql, writeWorkflowSql } from './workflow-sql.access.ts';
import {
  artifactFromRow,
  artifactInsertValues,
  type WorkflowArtifactRow,
} from './workflow-aux-sql.mapping.ts';

@Injectable()
export class WorkflowArtifactSqlRepository extends WorkflowArtifactRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly orgs: OrgMachineStore,
  ) {
    super();
  }

  override async insert(artifact: WorkflowArtifactRecord): Promise<WorkflowArtifactRecord> {
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      artifact.orgId,
      'workflow artifact insert',
      async (executor) => {
        const row = await executor
          .insertInto('workflow_artifacts')
          .values(artifactInsertValues(artifact))
          .returningAll()
          .executeTakeFirstOrThrow();
        return artifactFromRow(row);
      },
    );
  }

  override async find(
    orgId: string,
    artifactId: string,
  ): Promise<WorkflowArtifactRecord | undefined> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const row = await executor
        .selectFrom('workflow_artifacts')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', '=', artifactId)
        .executeTakeFirst();
      return row === undefined ? undefined : artifactFromRow(row);
    });
  }

  override async listByRun(orgId: string, runId: string): Promise<WorkflowArtifactRecord[]> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_artifacts')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('run_id', '=', runId)
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();
      return rows.map(artifactFromRow);
    });
  }

  override async listExpired(
    nowIso: string,
    limit = 100,
  ): Promise<WorkflowArtifactRecord[]> {
    const expired: WorkflowArtifactRecord[] = [];
    for (const entry of this.orgs.list()) {
      if (expired.length >= limit) {
        break;
      }
      const rows = await readWorkflowSql(this.provider, entry.orgId, async (executor) => {
        return await executor
          .selectFrom('workflow_artifacts')
          .selectAll()
          .where('org_id', '=', entry.orgId)
          .orderBy('created_at', 'asc')
          .execute();
      });
      for (const row of rows) {
        const record = artifactFromRow(row);
        if (workflowArtifactExpiredAt(record) <= nowIso) {
          expired.push(record);
          if (expired.length >= limit) {
            break;
          }
        }
      }
    }
    return expired;
  }

  override async delete(orgId: string, artifactId: string): Promise<boolean> {
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      orgId,
      'workflow artifact delete',
      async (executor) => {
        const row = await executor
          .deleteFrom('workflow_artifacts')
          .where('org_id', '=', orgId)
          .where('id', '=', artifactId)
          .returning('id')
          .executeTakeFirst();
        return row !== undefined;
      },
    );
  }
}

export type { WorkflowArtifactRow };
