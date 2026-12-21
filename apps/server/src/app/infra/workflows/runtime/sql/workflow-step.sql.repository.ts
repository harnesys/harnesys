import { Injectable } from '@harnesys/brix';
import { OrgMachineStore } from '../../../../domain/machine/org-machine-store.port.ts';
import { OrgTransactionPort } from '../../../../domain/persistence/org-transaction.port.ts';
import {
  WorkflowRunConflictException,
  WorkflowRunNotFoundException,
} from '../../../../domain/workflow/run/workflow-run.errors.ts';
import type {
  WorkflowAttemptPatch,
  WorkflowAttemptRecord,
  WorkflowStepPatch,
  WorkflowStepRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';
import { WorkflowStepRepositoryPort } from '../../../../domain/workflow/run/workflow-step-repository.port.ts';
import { isUniqueViolation } from '../../../persistence/db-constraint.ts';
import { PersistenceProvider } from '../../../persistence/persistence-provider.ts';
import {
  attemptFromRow,
  attemptInsertValues,
  attemptPatchValues,
} from './workflow-attempt-sql.mapping.ts';
import { readWorkflowSql, writeWorkflowSql } from './workflow-sql.access.ts';
import { WorkflowSqlOrgLookup } from './workflow-sql.org-lookup.ts';
import { stepFromRow, stepInsertValues, stepPatchValues } from './workflow-step-sql.mapping.ts';

const TERMINAL_RUN_STATUSES = ['completed', 'failed', 'cancelled', 'timeout'];

@Injectable()
export class WorkflowStepSqlRepository extends WorkflowStepRepositoryPort {
  private readonly orgLookup: WorkflowSqlOrgLookup;

  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    orgs?: OrgMachineStore,
  ) {
    super();
    this.orgLookup = new WorkflowSqlOrgLookup(provider, orgs);
  }

  override async listByRun(runId: string, orgId?: string): Promise<WorkflowStepRecord[]> {
    const org = await this.orgLookup.runOrg(runId, orgId);
    return await readWorkflowSql(this.provider, org, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_steps')
        .selectAll()
        .where('run_id', '=', runId)
        .orderBy('path_key', 'asc')
        .execute();
      for (const row of rows) {
        this.orgLookup.remember(`step:${row.id}`, row.org_id);
      }
      return rows.map(stepFromRow);
    });
  }

  override async find(
    runId: string,
    pathKey: string,
    orgId?: string,
  ): Promise<WorkflowStepRecord | undefined> {
    const org = await this.orgLookup.runOrg(runId, orgId);
    return await readWorkflowSql(this.provider, org, async (executor) => {
      const row = await executor
        .selectFrom('workflow_steps')
        .selectAll()
        .where('run_id', '=', runId)
        .where('path_key', '=', pathKey)
        .executeTakeFirst();
      if (row !== undefined) {
        this.orgLookup.remember(`step:${row.id}`, row.org_id);
      }
      return row === undefined ? undefined : stepFromRow(row);
    });
  }

  override async findById(stepId: string, orgId?: string): Promise<WorkflowStepRecord | undefined> {
    const org = await this.orgLookup.stepOrg(stepId, orgId);
    if (org === undefined) {
      return undefined;
    }
    return await readWorkflowSql(this.provider, org, async (executor) => {
      const row = await executor
        .selectFrom('workflow_steps')
        .selectAll()
        .where('id', '=', stepId)
        .executeTakeFirst();
      return row === undefined ? undefined : stepFromRow(row);
    });
  }

  override async insert(step: WorkflowStepRecord, orgId?: string): Promise<WorkflowStepRecord> {
    const org = await this.orgLookup.orgForNewStep(step, orgId);
    try {
      return await writeWorkflowSql(
        this.provider,
        this.transactions,
        org,
        'workflow step insert',
        async (executor) => {
          const row = await executor
            .insertInto('workflow_steps')
            .values(stepInsertValues(step, org))
            .returningAll()
            .executeTakeFirstOrThrow();
          this.orgLookup.remember(`step:${row.id}`, row.org_id);
          this.orgLookup.remember(`run:${row.run_id}`, row.org_id);
          return stepFromRow(row);
        },
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new WorkflowRunConflictException(
          `duplicate workflow step path key: ${step.pathKey}`,
          {
            runId: step.runId,
            pathKey: step.pathKey,
          },
        );
      }
      throw error;
    }
  }

  override async update(
    runId: string,
    pathKey: string,
    patch: WorkflowStepPatch,
    orgId?: string,
  ): Promise<WorkflowStepRecord | undefined> {
    const org = await this.orgLookup.runOrg(runId, orgId);
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      org,
      'workflow step update',
      async (executor) => {
        const current = await executor
          .selectFrom('workflow_steps')
          .selectAll()
          .where('run_id', '=', runId)
          .where('path_key', '=', pathKey)
          .executeTakeFirst();
        if (current === undefined) {
          return undefined;
        }
        const values = stepPatchValues(current, patch);
        if (Object.keys(values).length === 0) {
          return stepFromRow(current);
        }
        const row = await executor
          .updateTable('workflow_steps')
          .set(values)
          .where('run_id', '=', runId)
          .where('path_key', '=', pathKey)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? undefined : stepFromRow(row);
      },
    );
  }

  override async updateById(
    stepId: string,
    patch: WorkflowStepPatch,
    orgId?: string,
  ): Promise<WorkflowStepRecord | undefined> {
    const org = await this.orgLookup.stepOrg(stepId, orgId);
    if (org === undefined) {
      return undefined;
    }
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      org,
      'workflow step update by id',
      async (executor) => {
        const current = await executor
          .selectFrom('workflow_steps')
          .selectAll()
          .where('id', '=', stepId)
          .executeTakeFirst();
        if (current === undefined) {
          return undefined;
        }
        const values = stepPatchValues(current, patch);
        if (Object.keys(values).length === 0) {
          return stepFromRow(current);
        }
        const row = await executor
          .updateTable('workflow_steps')
          .set(values)
          .where('id', '=', stepId)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? undefined : stepFromRow(row);
      },
    );
  }

  override async listAttempts(stepId: string, orgId?: string): Promise<WorkflowAttemptRecord[]> {
    const org = await this.orgLookup.stepOrg(stepId, orgId);
    if (org === undefined) {
      return [];
    }
    return await readWorkflowSql(this.provider, org, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_step_attempts')
        .selectAll()
        .where('step_id', '=', stepId)
        .orderBy('attempt', 'asc')
        .execute();
      return rows.map(attemptFromRow);
    });
  }

  override async findAttempt(
    stepId: string,
    attempt: number,
    orgId?: string,
  ): Promise<WorkflowAttemptRecord | undefined> {
    const org = await this.orgLookup.stepOrg(stepId, orgId);
    if (org === undefined) {
      return undefined;
    }
    return await readWorkflowSql(this.provider, org, async (executor) => {
      const row = await executor
        .selectFrom('workflow_step_attempts')
        .selectAll()
        .where('step_id', '=', stepId)
        .where('attempt', '=', attempt)
        .executeTakeFirst();
      return row === undefined ? undefined : attemptFromRow(row);
    });
  }

  override async insertAttempt(
    attempt: WorkflowAttemptRecord,
    orgId?: string,
  ): Promise<WorkflowAttemptRecord> {
    const org = await this.orgLookup.stepOrg(attempt.stepId, orgId);
    if (org === undefined) {
      throw new WorkflowRunNotFoundException(attempt.stepId);
    }
    try {
      return await writeWorkflowSql(
        this.provider,
        this.transactions,
        org,
        'workflow attempt insert',
        async (executor) => {
          const row = await executor
            .insertInto('workflow_step_attempts')
            .values(attemptInsertValues(attempt, org))
            .returningAll()
            .executeTakeFirstOrThrow();
          return attemptFromRow(row);
        },
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new WorkflowRunConflictException(
          `duplicate workflow attempt ${attempt.attempt} for step ${attempt.stepId}`,
          { stepId: attempt.stepId, attempt: attempt.attempt },
        );
      }
      throw error;
    }
  }

  override async updateAttempt(
    stepId: string,
    attempt: number,
    patch: WorkflowAttemptPatch,
    orgId?: string,
  ): Promise<WorkflowAttemptRecord | undefined> {
    const org = await this.orgLookup.stepOrg(stepId, orgId);
    if (org === undefined) {
      return undefined;
    }
    return await writeWorkflowSql(
      this.provider,
      this.transactions,
      org,
      'workflow attempt update',
      async (executor) => {
        const values = attemptPatchValues(patch);
        if (Object.keys(values).length === 0) {
          const current = await executor
            .selectFrom('workflow_step_attempts')
            .selectAll()
            .where('step_id', '=', stepId)
            .where('attempt', '=', attempt)
            .executeTakeFirst();
          return current === undefined ? undefined : attemptFromRow(current);
        }
        const row = await executor
          .updateTable('workflow_step_attempts')
          .set(values)
          .where('step_id', '=', stepId)
          .where('attempt', '=', attempt)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? undefined : attemptFromRow(row);
      },
    );
  }

  override async countActiveAgentAttempts(orgId: string): Promise<number> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const row = await executor
        .selectFrom('workflow_step_attempts')
        .innerJoin('workflow_steps', 'workflow_steps.id', 'workflow_step_attempts.step_id')
        .innerJoin('workflow_runs', 'workflow_runs.id', 'workflow_steps.run_id')
        .select((eb) => eb.fn.countAll<number>().as('count'))
        .where('workflow_runs.org_id', '=', orgId)
        .where('workflow_steps.node_type', '=', 'agent')
        .where('workflow_step_attempts.status', '=', 'running')
        .where('workflow_runs.status', 'not in', TERMINAL_RUN_STATUSES)
        .executeTakeFirst();
      return Number(row?.count ?? 0);
    });
  }

  override async listRunningAttempts(orgId: string): Promise<WorkflowAttemptRecord[]> {
    return await readWorkflowSql(this.provider, orgId, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_step_attempts')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('status', '=', 'running')
        .orderBy('started_at', 'asc')
        .orderBy('id', 'asc')
        .execute();
      return rows.map(attemptFromRow);
    });
  }
}
