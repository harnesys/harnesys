import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { WorkflowArtifactStorePort } from '../../domain/workflow/run/workflow-artifact-store.port.ts';
import { type OrgExecutor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';

async function deleteWorkflowRunRows(
  executor: OrgExecutor,
  orgId: string,
  runIds: readonly string[],
): Promise<string[]> {
  if (runIds.length === 0) {
    return [];
  }
  const ids = [...runIds];
  await executor
    .deleteFrom('workflow_events')
    .where('org_id', '=', orgId)
    .where('run_id', 'in', ids)
    .execute();
  const artifactRefs = (
    await executor
      .selectFrom('workflow_artifacts')
      .select('storage_ref')
      .where('org_id', '=', orgId)
      .where('run_id', 'in', ids)
      .execute()
  ).map((row) => row.storage_ref);
  await executor
    .deleteFrom('workflow_artifacts')
    .where('org_id', '=', orgId)
    .where('run_id', 'in', ids)
    .execute();
  await executor
    .deleteFrom('workflow_human_tasks')
    .where('org_id', '=', orgId)
    .where('run_id', 'in', ids)
    .execute();
  const stepIds = (
    await executor
      .selectFrom('workflow_steps')
      .select('id')
      .where('org_id', '=', orgId)
      .where('run_id', 'in', ids)
      .execute()
  ).map((row) => row.id);
  if (stepIds.length > 0) {
    await executor
      .deleteFrom('workflow_step_attempts')
      .where('org_id', '=', orgId)
      .where('step_id', 'in', stepIds)
      .execute();
  }
  await executor
    .deleteFrom('workflow_steps')
    .where('org_id', '=', orgId)
    .where('run_id', 'in', ids)
    .execute();
  await executor
    .deleteFrom('workflow_run_amendments')
    .where('org_id', '=', orgId)
    .where('run_id', 'in', ids)
    .execute();
  await executor
    .deleteFrom('workflow_runs')
    .where('org_id', '=', orgId)
    .where('id', 'in', ids)
    .execute();
  return artifactRefs;
}

export class ArchiveWorkflowPurge {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly artifacts: WorkflowArtifactStorePort,
  ) {}

  private async deleteArtifactFiles(orgId: string, refs: readonly string[]): Promise<void> {
    if (refs.length === 0) {
      return;
    }
    await Promise.allSettled(refs.map((ref) => this.artifacts.delete(orgId, ref)));
  }

  private async purgeWorkflowDefinitionsWhere(
    orgId: string,
    selectIds: (executor: OrgExecutor) => Promise<string[]>,
    transactionLabel: string,
  ): Promise<number> {
    let artifactRefs: string[] = [];
    const deleted = await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const definitionIds = await selectIds(executor);
        if (definitionIds.length === 0) {
          return 0;
        }
        const runIds = (
          await executor
            .selectFrom('workflow_runs')
            .select('id')
            .where('org_id', '=', orgId)
            .where('definition_id', 'in', definitionIds)
            .execute()
        ).map((row) => row.id);
        if (runIds.length > 0) {
          await executor
            .deleteFrom('issue_workflow_runs')
            .where('org_id', '=', orgId)
            .where((eb) =>
              eb.or([eb('workflow_id', 'in', definitionIds), eb('run_id', 'in', runIds)]),
            )
            .execute();
        } else {
          await executor
            .deleteFrom('issue_workflow_runs')
            .where('org_id', '=', orgId)
            .where('workflow_id', 'in', definitionIds)
            .execute();
        }
        artifactRefs = await deleteWorkflowRunRows(executor, orgId, runIds);
        await executor
          .deleteFrom('workflow_versions')
          .where('org_id', '=', orgId)
          .where('definition_id', 'in', definitionIds)
          .execute();
        await executor
          .deleteFrom('workflow_definitions')
          .where('org_id', '=', orgId)
          .where('id', 'in', definitionIds)
          .execute();
        return definitionIds.length;
      },
      transactionLabel,
    );
    await this.deleteArtifactFiles(orgId, artifactRefs);
    return deleted;
  }

  async purgeArchivedWorkflowDefinitions(orgId: string, cutoff: string): Promise<number> {
    return await this.purgeWorkflowDefinitionsWhere(
      orgId,
      async (executor) =>
        (
          await executor
            .selectFrom('workflow_definitions')
            .select('id')
            .where('org_id', '=', orgId)
            .where('archived_at', 'is not', null)
            .where('archived_at', '<', cutoff)
            .execute()
        ).map((row) => row.id),
      'archive retention workflow definitions purge',
    );
  }

  async purgeArchivedWorkflowDefinition(orgId: string, workflowId: string): Promise<boolean> {
    const deleted = await this.purgeWorkflowDefinitionsWhere(
      orgId,
      async (executor) =>
        (
          await executor
            .selectFrom('workflow_definitions')
            .select('id')
            .where('org_id', '=', orgId)
            .where('id', '=', workflowId)
            .where('archived_at', 'is not', null)
            .execute()
        ).map((row) => row.id),
      'workflow definition purge',
    );
    return deleted > 0;
  }

  private async purgeWorkflowRunsWhere(
    orgId: string,
    selectIds: (executor: OrgExecutor) => Promise<string[]>,
    transactionLabel: string,
  ): Promise<number> {
    let artifactRefs: string[] = [];
    const deleted = await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const runIds = await selectIds(executor);
        if (runIds.length === 0) {
          return 0;
        }
        await executor
          .deleteFrom('issue_workflow_runs')
          .where('org_id', '=', orgId)
          .where('run_id', 'in', runIds)
          .execute();
        artifactRefs = await deleteWorkflowRunRows(executor, orgId, runIds);
        return runIds.length;
      },
      transactionLabel,
    );
    await this.deleteArtifactFiles(orgId, artifactRefs);
    return deleted;
  }

  async purgeArchivedWorkflowRuns(orgId: string, cutoff: string): Promise<number> {
    return await this.purgeWorkflowRunsWhere(
      orgId,
      async (executor) =>
        (
          await executor
            .selectFrom('workflow_runs')
            .select('id')
            .where('org_id', '=', orgId)
            .where('archived_at', 'is not', null)
            .where('archived_at', '<', cutoff)
            .execute()
        ).map((row) => row.id),
      'archive retention workflow runs purge',
    );
  }

  async purgeArchivedWorkflowRun(orgId: string, runId: string): Promise<boolean> {
    const deleted = await this.purgeWorkflowRunsWhere(
      orgId,
      async (executor) =>
        (
          await executor
            .selectFrom('workflow_runs')
            .select('id')
            .where('org_id', '=', orgId)
            .where('id', '=', runId)
            .where('archived_at', 'is not', null)
            .execute()
        ).map((row) => row.id),
      'workflow run purge',
    );
    return deleted > 0;
  }
}
