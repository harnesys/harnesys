import { Inject, Injectable } from '@harnesys/brix';
import type { ThreadRecord } from '../../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { isTerminalRun } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { ThreadBroadcastNotifier } from '../../threads/thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from '../../threads/thread-summary.assembler.ts';
import { WorkflowRunCanceller } from '../control/workflow-run-canceller.ts';

function workflowRunIdOf(thread: ThreadRecord): string | undefined {
  const workflow = thread.metadata.workflow;
  if (workflow === null || typeof workflow !== 'object' || Array.isArray(workflow)) {
    return undefined;
  }
  const runId = (workflow as Record<string, unknown>).runId;
  return typeof runId === 'string' && runId.length > 0 ? runId : undefined;
}

export interface WorkflowDefinitionArchiveCascadeResult {
  activeRunIds: string[];
}

/**
 * Cascades archive/restore state from workflow definitions and runs to their
 * runs and spawned workflow threads.
 *
 * Archiving a definition leaves in-flight (non-terminal) runs running and
 * reports their ids in `activeRunIds`; terminal runs and their linked threads
 * get `archivedAt`. Restoring clears `archivedAt` without changing run status.
 */
@Injectable()
export class WorkflowArchiveCascadeService {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly notifier: ThreadBroadcastNotifier,
    private readonly canceller: WorkflowRunCanceller,
    @Inject(WorkflowStepRepositoryPort)
    private readonly steps?: WorkflowStepRepositoryPort,
  ) {}

  async archiveDefinition(
    orgId: string,
    definitionId: string,
    at: string,
  ): Promise<WorkflowDefinitionArchiveCascadeResult> {
    const runs = await this.runs.listByDefinition(orgId, definitionId);
    const archivedRunIds: string[] = [];
    const activeRunIds: string[] = [];
    for (const run of runs) {
      if (!isTerminalRun(run)) {
        // Archiving a definition must not stop or hide in-flight runs; they
        // keep running with their pinned version until they settle.
        activeRunIds.push(run.id);
        continue;
      }
      await this.archiveRunOnly(run, at);
      archivedRunIds.push(run.id);
    }
    await this.setLinkedThreadsArchived(orgId, archivedRunIds, true, at);
    return { activeRunIds };
  }

  async unarchiveDefinition(
    orgId: string,
    definitionId: string,
    at: string,
  ): Promise<WorkflowDefinitionArchiveCascadeResult> {
    const runs = await this.runs.listByDefinition(orgId, definitionId);
    const activeRunIds: string[] = [];
    for (const run of runs) {
      if (!isTerminalRun(run)) {
        activeRunIds.push(run.id);
      }
      if ((run.archivedAt ?? null) !== null) {
        await this.runs.update(orgId, run.id, { archivedAt: null });
      }
    }
    await this.setLinkedThreadsArchived(
      orgId,
      runs.map((run) => run.id),
      false,
      at,
    );
    return { activeRunIds };
  }

  async activeRunIdsForDefinition(orgId: string, definitionId: string): Promise<string[]> {
    const runs = await this.runs.listByDefinition(orgId, definitionId);
    return runs.filter((run) => !isTerminalRun(run)).map((run) => run.id);
  }

  async archiveRun(
    orgId: string,
    runId: string,
    at: string,
  ): Promise<WorkflowRunRecord | undefined> {
    const run = await this.runs.find(orgId, runId);
    if (run === undefined) {
      return undefined;
    }
    const archived = await this.archiveRunOnly(run, at);
    await this.setLinkedThreadsArchived(orgId, [run.id], true, archived.archivedAt ?? at);
    return archived;
  }

  async unarchiveRun(
    orgId: string,
    runId: string,
    at: string,
  ): Promise<WorkflowRunRecord | undefined> {
    const run = await this.runs.find(orgId, runId);
    if (run === undefined) {
      return undefined;
    }
    let current = run;
    if ((current.archivedAt ?? null) !== null) {
      const updated = await this.runs.update(orgId, run.id, { archivedAt: null });
      if (updated !== undefined) {
        current = updated;
      }
    }
    await this.setLinkedThreadsArchived(orgId, [run.id], false, at);
    return current;
  }

  private async archiveRunOnly(run: WorkflowRunRecord, at: string): Promise<WorkflowRunRecord> {
    let current = run;
    if (!isTerminalRun(current)) {
      current = await this.canceller.cancelRun({
        orgId: current.orgId,
        runId: current.id,
        stopReason: 'user-cancel',
        reason: 'workflow run archived',
      });
    }
    const archivedAt = current.archivedAt ?? at;
    if ((current.archivedAt ?? null) !== archivedAt) {
      const updated = await this.runs.update(current.orgId, current.id, { archivedAt });
      if (updated !== undefined) {
        current = updated;
      }
    }
    return current;
  }

  private async setLinkedThreadsArchived(
    orgId: string,
    runIds: readonly string[],
    archived: boolean,
    at: string,
  ): Promise<void> {
    if (runIds.length === 0) {
      return;
    }
    const threadIds = await this.collectLinkedThreadIds(orgId, runIds);
    for (const threadId of threadIds) {
      const thread = await this.threads.findById(orgId, threadId);
      if (thread === undefined) {
        continue;
      }
      const current = thread.archivedAt ?? null;
      const next = archived ? (current ?? at) : null;
      if (current === next) {
        continue;
      }
      const updated = await this.threads.patch(orgId, threadId, { archivedAt: next });
      const summary = await this.assembler.execute({ orgId, thread: updated });
      await this.notifier.publishSummary(orgId, summary);
    }
  }

  private async collectLinkedThreadIds(
    orgId: string,
    runIds: readonly string[],
  ): Promise<string[]> {
    const ids = new Set<string>();
    await this.addMetadataLinkedThreadIds(orgId, new Set(runIds), ids);
    if (this.steps !== undefined) {
      await this.addAttemptLinkedThreadIds(this.steps, orgId, runIds, ids);
    }
    return [...ids];
  }

  private async addMetadataLinkedThreadIds(
    orgId: string,
    runIdSet: ReadonlySet<string>,
    ids: Set<string>,
  ): Promise<void> {
    for (const thread of await this.threads.listByOrg(orgId)) {
      const runId = workflowRunIdOf(thread);
      if (runId !== undefined && runIdSet.has(runId)) {
        ids.add(thread.id);
      }
    }
  }

  private async addAttemptLinkedThreadIds(
    steps: WorkflowStepRepositoryPort,
    orgId: string,
    runIds: readonly string[],
    ids: Set<string>,
  ): Promise<void> {
    for (const runId of runIds) {
      for (const step of await steps.listByRun(runId, orgId)) {
        for (const attempt of await steps.listAttempts(step.id, orgId)) {
          if (attempt.childThreadId) {
            ids.add(attempt.childThreadId);
          }
        }
      }
    }
  }
}
