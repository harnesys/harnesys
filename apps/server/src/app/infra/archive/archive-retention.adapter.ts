import { Injectable } from '@harnesys/brix';
import { sql } from 'kysely';
import {
  type ArchiveInboxPurgeCounts,
  ArchiveRetentionStorePort,
} from '../../domain/archive/archive-retention.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { WorkflowArtifactStorePort } from '../../domain/workflow/run/workflow-artifact-store.port.ts';
import { type OrgExecutor, readExecutorFor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { triggerInstanceKey } from '../org-sqlite/trigger-instance-key.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';

function archivedBefore(cutoff: string) {
  return sql<boolean>`archived_at is not null and archived_at < ${cutoff}`;
}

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

@Injectable()
export class ArchiveRetentionAdapter extends ArchiveRetentionStorePort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly artifacts: WorkflowArtifactStorePort,
  ) {
    super();
  }

  private async readerOf(orgId: string): Promise<{ executor: OrgExecutor; session: OrgSession }> {
    const session = await this.provider.openOrg(orgId);
    return { executor: readExecutorFor(orgId, session), session };
  }

  private async ids(
    orgId: string,
    table: 'threads' | 'issues' | 'issue_boards' | 'eval_benches' | 'dashboards',
    cutoff: string,
  ): Promise<string[]> {
    const { executor } = await this.readerOf(orgId);
    const rows =
      table === 'threads' ||
      table === 'issues' ||
      table === 'issue_boards' ||
      table === 'eval_benches'
        ? await executor
            .selectFrom(table)
            .select('id')
            .where('org_id', '=', orgId)
            .where('archived_at', 'is not', null)
            .where('archived_at', '<', cutoff)
            .execute()
        : await executor
            .selectFrom(table)
            .select('id')
            .where('org_id', '=', orgId)
            .where(archivedBefore(cutoff))
            .execute();
    return rows.map((row) => row.id);
  }

  override listArchivedThreadIds(orgId: string, cutoff: string): Promise<string[]> {
    return this.ids(orgId, 'threads', cutoff);
  }

  override listArchivedIssueIds(orgId: string, cutoff: string): Promise<string[]> {
    return this.ids(orgId, 'issues', cutoff);
  }

  override listArchivedBoardIds(orgId: string, cutoff: string): Promise<string[]> {
    return this.ids(orgId, 'issue_boards', cutoff);
  }

  override listArchivedEvalBenchIds(orgId: string, cutoff: string): Promise<string[]> {
    return this.ids(orgId, 'eval_benches', cutoff);
  }

  override listArchivedDashboardIds(orgId: string, cutoff: string): Promise<string[]> {
    return this.ids(orgId, 'dashboards', cutoff);
  }

  override async listArchivedTriggerInstanceIds(orgId: string, cutoff: string): Promise<string[]> {
    const { executor } = await this.readerOf(orgId);
    const rows = await executor
      .selectFrom('addon_trigger_instances')
      .select('id')
      .where('org_id', '=', orgId)
      .where('archived_at', 'is not', null)
      .where('archived_at', '<', cutoff)
      .execute();
    return rows.map((row) => row.id);
  }

  override async purgeArchivedInbox(
    orgId: string,
    cutoff: string,
  ): Promise<ArchiveInboxPurgeCounts> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const notificationIds = (
          await executor
            .selectFrom('notifications')
            .select('id')
            .where('org_id', '=', orgId)
            .where(archivedBefore(cutoff))
            .execute()
        ).map((row) => row.id);
        let notifications = 0;
        if (notificationIds.length > 0) {
          await executor
            .deleteFrom('notification_delivery_queue')
            .where('org_id', '=', orgId)
            .where('notification_id', 'in', notificationIds)
            .execute();
          const result = await executor
            .deleteFrom('notifications')
            .where('org_id', '=', orgId)
            .where('id', 'in', notificationIds)
            .executeTakeFirst();
          notifications = Number(result.numDeletedRows);
        }
        const approvalIds = (
          await executor
            .selectFrom('approvals')
            .select('id')
            .where('org_id', '=', orgId)
            .where(archivedBefore(cutoff))
            .execute()
        ).map((row) => row.id);
        let approvals = 0;
        if (approvalIds.length > 0) {
          const result = await executor
            .deleteFrom('approvals')
            .where('org_id', '=', orgId)
            .where('id', 'in', approvalIds)
            .executeTakeFirst();
          approvals = Number(result.numDeletedRows);
        }
        return { notifications, approvals };
      },
      'archive retention inbox purge',
    );
  }

  override async purgeArchivedWorkflowDefinitions(orgId: string, cutoff: string): Promise<number> {
    let artifactRefs: string[] = [];
    const deleted = await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const definitionIds = (
          await executor
            .selectFrom('workflow_definitions')
            .select('id')
            .where('org_id', '=', orgId)
            .where(archivedBefore(cutoff))
            .execute()
        ).map((row) => row.id);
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
      'archive retention workflow definitions purge',
    );
    await this.deleteArtifactFiles(orgId, artifactRefs);
    return deleted;
  }

  override async purgeArchivedWorkflowRuns(orgId: string, cutoff: string): Promise<number> {
    let artifactRefs: string[] = [];
    const deleted = await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const runIds = (
          await executor
            .selectFrom('workflow_runs')
            .select('id')
            .where('org_id', '=', orgId)
            .where(archivedBefore(cutoff))
            .execute()
        ).map((row) => row.id);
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
      'archive retention workflow runs purge',
    );
    await this.deleteArtifactFiles(orgId, artifactRefs);
    return deleted;
  }

  private async deleteArtifactFiles(orgId: string, refs: readonly string[]): Promise<void> {
    if (refs.length === 0) {
      return;
    }
    await Promise.allSettled(refs.map((ref) => this.artifacts.delete(orgId, ref)));
  }

  override async purgeTriggerInstanceArtifacts(orgId: string, instanceId: string): Promise<void> {
    const key = triggerInstanceKey(orgId, instanceId);
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        await executor
          .deleteFrom('addon_trigger_fires')
          .where('org_id', '=', orgId)
          .where('instance_id', '=', key)
          .execute();
        await executor
          .deleteFrom('addon_trigger_script_runs')
          .where('org_id', '=', orgId)
          .where('instance_id', '=', key)
          .execute();
        await executor
          .deleteFrom('addon_trigger_pending_posts')
          .where('org_id', '=', orgId)
          .where('instance_id', '=', key)
          .execute();
      },
      'archive retention trigger artifacts purge',
    );
  }
}
