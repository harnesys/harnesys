import { Injectable } from '@harnesys/brix';
import type { ActorRef } from '@harnesys/contracts';
import type { WorkflowHumanTaskRecord } from '../../../../domain/workflow/run/workflow-run.ts';
import {
  type WorkflowHumanTaskAnswerInput,
  type WorkflowHumanTaskListFilter,
  type WorkflowHumanTaskPatch,
  WorkflowHumanTaskRepositoryPort,
} from '../../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import { OrgTransactionPort } from '../../../../domain/persistence/org-transaction.port.ts';
import { currentTransactionScope } from '../../../../domain/persistence/transaction-context.ts';
import { OrgMachineStore } from '../../../../domain/machine/org-machine-store.port.ts';
import { WorkflowActorRefPort } from '../../../../domain/workflow/definition/workflow-actor.port.ts';
import { PersistenceProvider } from '../../../persistence/persistence-provider.ts';
import type { WorkflowSqlExecutor } from './workflow-sql.access.ts';
import { readWorkflowSql, writeWorkflowSql } from './workflow-sql.access.ts';
import {
  humanTaskFromRow,
  humanTaskInsertValues,
  humanTaskPatchValues,
  type WorkflowHumanTaskRow,
} from './workflow-aux-sql.mapping.ts';

@Injectable()
export class WorkflowHumanTaskSqlRepository extends WorkflowHumanTaskRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly actors?: WorkflowActorRefPort,
    private readonly orgs?: OrgMachineStore,
  ) {
    super();
  }

  override async insert(task: WorkflowHumanTaskRecord): Promise<WorkflowHumanTaskRecord> {
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      task.orgId,
      'workflow human task insert',
      async (executor) => {
        const row = await executor
          .insertInto('workflow_human_tasks')
          .values(humanTaskInsertValues(task))
          .returningAll()
          .executeTakeFirstOrThrow();
        return await this.mapRow(executor, row);
      },
    );
  }

  override async find(
    orgId: string,
    taskId: string,
  ): Promise<WorkflowHumanTaskRecord | undefined> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const row = await executor
        .selectFrom('workflow_human_tasks')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', '=', taskId)
        .executeTakeFirst();
      return row === undefined ? undefined : await this.mapRow(executor, row);
    });
  }

  override async findById(taskId: string): Promise<WorkflowHumanTaskRecord | undefined> {
    let orgId = currentTransactionScope()?.orgId;
    if (orgId === undefined) {
      for (const entry of this.orgs?.list() ?? []) {
        const found = await readWorkflowSql(this.provider, entry.orgId, async (executor) => {
          const row = await executor
            .selectFrom('workflow_human_tasks')
            .select('org_id')
            .where('id', '=', taskId)
            .executeTakeFirst();
          return row?.org_id;
        });
        if (found !== undefined) {
          orgId = found;
          break;
        }
      }
    }
    return orgId === undefined ? undefined : await this.find(orgId, taskId);
  }

  override async list(
    orgId: string,
    filter: WorkflowHumanTaskListFilter,
  ): Promise<WorkflowHumanTaskRecord[]> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      let query = executor
        .selectFrom('workflow_human_tasks')
        .selectAll('workflow_human_tasks')
        .where('workflow_human_tasks.org_id', '=', orgId);
      if (filter.workflowId !== undefined) {
        query = query
          .innerJoin('workflow_runs', 'workflow_runs.id', 'workflow_human_tasks.run_id')
          .where('workflow_runs.definition_id', '=', filter.workflowId);
      }
      if (filter.status !== undefined) {
        query = query.where('workflow_human_tasks.status', '=', filter.status);
      }
      if (filter.runId !== undefined) {
        query = query.where('workflow_human_tasks.run_id', '=', filter.runId);
      }
      const rows = await query
        .orderBy('workflow_human_tasks.created_at', 'desc')
        .orderBy('workflow_human_tasks.id', 'desc')
        .limit(filter.limit)
        .execute();
      return await this.mapRows(executor, rows);
    });
  }

  override async listByRun(orgId: string, runId: string): Promise<WorkflowHumanTaskRecord[]> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_human_tasks')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('run_id', '=', runId)
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();
      return await this.mapRows(executor, rows);
    });
  }

  override async listPendingWithDeadline(
    orgId: string,
    beforeIso: string,
  ): Promise<WorkflowHumanTaskRecord[]> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_human_tasks')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('status', '=', 'pending')
        .where('deadline_at', 'is not', null)
        .where('deadline_at', '<=', beforeIso)
        .orderBy('deadline_at', 'asc')
        .execute();
      return await this.mapRows(executor, rows);
    });
  }

  override async update(
    orgId: string,
    taskId: string,
    patch: WorkflowHumanTaskPatch,
  ): Promise<WorkflowHumanTaskRecord | undefined> {
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      orgId,
      'workflow human task update',
      async (executor) => {
        const values = humanTaskPatchValues(patch);
        if (Object.keys(values).length === 0) {
          const current = await executor
            .selectFrom('workflow_human_tasks')
            .selectAll()
            .where('org_id', '=', orgId)
            .where('id', '=', taskId)
            .executeTakeFirst();
          return current === undefined ? undefined : await this.mapRow(executor, current);
        }
        const row = await executor
          .updateTable('workflow_human_tasks')
          .set(values)
          .where('org_id', '=', orgId)
          .where('id', '=', taskId)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? undefined : await this.mapRow(executor, row);
      },
    );
  }

  override async answerIfPending(
    orgId: string,
    taskId: string,
    answer: WorkflowHumanTaskAnswerInput,
  ): Promise<WorkflowHumanTaskRecord | undefined> {
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      orgId,
      'workflow human task answer',
      async (executor) => {
        const row = await executor
          .updateTable('workflow_human_tasks')
          .set({
            status: answer.status,
            response_json: JSON.stringify(answer.response ?? null),
            responded_by: answer.respondedBy?.id ?? null,
            answered_at: answer.answeredAt,
          })
          .where('org_id', '=', orgId)
          .where('id', '=', taskId)
          .where('status', '=', 'pending')
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? undefined : await this.mapRow(executor, row);
      },
    );
  }

  private async mapRows(
    executor: WorkflowSqlExecutor,
    rows: WorkflowHumanTaskRow[],
  ): Promise<WorkflowHumanTaskRecord[]> {
    const records: WorkflowHumanTaskRecord[] = [];
    for (const row of rows) {
      records.push(await this.mapRow(executor, row));
    }
    return records;
  }

  private async mapRow(
    executor: WorkflowSqlExecutor,
    row: WorkflowHumanTaskRow,
  ): Promise<WorkflowHumanTaskRecord> {
    const respondedBy = await this.resolveActor(executor, row.org_id, row.responded_by);
    return humanTaskFromRow(row, respondedBy);
  }

  private async resolveActor(
    _executor: WorkflowSqlExecutor,
    orgId: string,
    actorId: string | null,
  ): Promise<ActorRef | null> {
    if (actorId === null || this.actors === undefined) {
      return null;
    }
    return await this.actors.resolveActorRefById(orgId, actorId);
  }
}
