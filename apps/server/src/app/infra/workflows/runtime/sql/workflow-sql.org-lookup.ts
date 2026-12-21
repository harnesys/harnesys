import type { OrgMachineStore } from '../../../../domain/machine/org-machine-store.port.ts';
import { currentTransactionScope } from '../../../../domain/persistence/transaction-context.ts';
import { WorkflowRunNotFoundException } from '../../../../domain/workflow/run/workflow-run.errors.ts';
import type { WorkflowStepRecord } from '../../../../domain/workflow/run/workflow-run.ts';
import type { PersistenceProvider } from '../../../persistence/persistence-provider.ts';
import { readWorkflowSql } from './workflow-sql.access.ts';

/** Resolves the owning org for run/step scoped lookups in the org-scoped tables. */
export class WorkflowSqlOrgLookup {
  private readonly orgCache = new Map<string, string>();

  constructor(
    private readonly provider: PersistenceProvider,
    private readonly orgs?: OrgMachineStore,
  ) {}

  remember(cacheKey: string, orgId: string): void {
    this.orgCache.set(cacheKey, orgId);
  }

  async runOrg(runId: string, explicit?: string): Promise<string> {
    const org = await this.findOrg(explicit, `run:${runId}`, 'workflow_runs', runId);
    if (org === undefined) {
      throw new WorkflowRunNotFoundException(runId);
    }
    return org;
  }

  async orgForNewStep(step: WorkflowStepRecord, explicit?: string): Promise<string> {
    const org = await this.findOrg(explicit, `run:${step.runId}`, 'workflow_runs', step.runId);
    if (org === undefined) {
      throw new WorkflowRunNotFoundException(step.runId);
    }
    return org;
  }

  async stepOrg(stepId: string, explicit?: string): Promise<string | undefined> {
    return await this.findOrg(explicit, `step:${stepId}`, 'workflow_steps', stepId);
  }

  private async findOrg(
    explicit: string | undefined,
    cacheKey: string,
    table: 'workflow_runs' | 'workflow_steps',
    value: string,
  ): Promise<string | undefined> {
    if (explicit !== undefined) {
      this.orgCache.set(cacheKey, explicit);
      return explicit;
    }
    const cached = this.orgCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }
    const scopeOrg = currentTransactionScope()?.orgId;
    if (scopeOrg !== undefined) {
      return scopeOrg;
    }
    for (const entry of this.orgs?.list() ?? []) {
      const found = await readWorkflowSql(this.provider, entry.orgId, async (executor) => {
        const row =
          table === 'workflow_runs'
            ? await executor
                .selectFrom('workflow_runs')
                .select('org_id')
                .where('id', '=', value)
                .executeTakeFirst()
            : await executor
                .selectFrom('workflow_steps')
                .select('org_id')
                .where('id', '=', value)
                .executeTakeFirst();
        return row?.org_id;
      });
      if (found !== undefined) {
        this.orgCache.set(cacheKey, found);
        return found;
      }
    }
    return undefined;
  }
}
