import { Injectable } from '@harnesys/brix';
import { OrgMachineStore } from '../../../../domain/machine/org-machine-store.port.ts';
import { OrgTransactionPort } from '../../../../domain/persistence/org-transaction.port.ts';
import { WorkflowArtifactRepositoryPort } from '../../../../domain/workflow/run/workflow-artifact-repository.port.ts';
import {
  workflowArtifactExpiredAt,
  workflowArtifactRetentionMs,
} from '../../../../domain/workflow/run/workflow-artifact-retention.ts';
import type { WorkflowArtifactRecord } from '../../../../domain/workflow/run/workflow-run.ts';
import { PersistenceProvider } from '../../../persistence/persistence-provider.ts';
import {
  artifactFromRow,
  artifactInsertValues,
  type WorkflowArtifactRow,
} from './workflow-aux-sql.mapping.ts';
import { readWorkflowSql, writeWorkflowSql } from './workflow-sql.access.ts';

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

  override async listExpired(nowIso: string, limit = 100): Promise<WorkflowArtifactRecord[]> {
    const nowMs = Date.parse(nowIso);
    if (!Number.isFinite(nowMs) || limit <= 0) {
      return [];
    }
    const expired: WorkflowArtifactRecord[] = [];
    for (const entry of this.orgs.list()) {
      const remaining = limit - expired.length;
      if (remaining <= 0) {
        break;
      }
      const rows = await readWorkflowSql(this.provider, entry.orgId, async (executor) => {
        const retentionRows = await executor
          .selectFrom('workflow_artifacts')
          .select('retention')
          .distinct()
          .where('org_id', '=', entry.orgId)
          .execute();
        const clauses: Array<{ retention: string; cutoffIso: string }> = [];
        for (const row of retentionRows) {
          const retentionMs = workflowArtifactRetentionMs(row.retention);
          if (retentionMs === null) {
            continue;
          }
          clauses.push({
            retention: row.retention,
            cutoffIso: new Date(nowMs - retentionMs).toISOString(),
          });
        }
        if (clauses.length === 0) {
          return [];
        }
        return await executor
          .selectFrom('workflow_artifacts')
          .selectAll()
          .where('org_id', '=', entry.orgId)
          .where((eb) =>
            eb.or(
              clauses.map((clause) =>
                eb.and([
                  eb('retention', '=', clause.retention),
                  eb('created_at', '<=', clause.cutoffIso),
                ]),
              ),
            ),
          )
          .orderBy('created_at', 'asc')
          .limit(remaining)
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
