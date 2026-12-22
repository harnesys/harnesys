import { Injectable } from '@harnesys/brix';
import type { WorkflowRun } from '@harnesys/contracts';
import type { Principal } from '../../../domain/identity/principal.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowRunNotFoundException } from '../../../domain/workflow/run/workflow-run.errors.ts';
import { isTerminalRun, toWorkflowRunPublic } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowArchiveCascadeService } from '../archive/workflow-archive-cascade.service.ts';
import { WorkflowActorResolver } from '../runs/workflow-actor.resolver.ts';
import { WorkflowAuditService } from '../runs/workflow-audit.service.ts';
import { WorkflowEventLogService } from '../runs/workflow-event-log.service.ts';

export interface SetWorkflowRunArchiveRequest {
  orgId: string;
  runId: string;
  archived: boolean;
  principal?: Principal;
}

/**
 * Archives or restores one workflow run. Archiving cancels an unfinished run
 * through the standard cancellation path before stamping `archivedAt`, then
 * cascades archived state to the workflow threads spawned by the run.
 */
@Injectable()
export class SetWorkflowRunArchiveUseCase {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly cascade: WorkflowArchiveCascadeService,
    private readonly events: WorkflowEventLogService,
    private readonly actors: WorkflowActorResolver,
    private readonly audit: WorkflowAuditService,
    private readonly clock: WorkflowClockPort,
  ) {}

  async execute(input: SetWorkflowRunArchiveRequest): Promise<{ run: WorkflowRun }> {
    const existing = await this.runs.find(input.orgId, input.runId);
    if (existing === undefined) {
      throw new WorkflowRunNotFoundException(input.runId);
    }
    const alreadySettled = input.archived
      ? (existing.archivedAt ?? null) !== null && isTerminalRun(existing)
      : (existing.archivedAt ?? null) === null;
    if (alreadySettled) {
      return { run: toWorkflowRunPublic(existing) };
    }
    const now = new Date(this.clock.nowMs()).toISOString();
    const updated = input.archived
      ? await this.cascade.archiveRun(input.orgId, input.runId, now)
      : await this.cascade.unarchiveRun(input.orgId, input.runId, now);
    if (updated === undefined) {
      throw new WorkflowRunNotFoundException(input.runId);
    }
    await this.recordAudit(input);
    this.events.emitRun(updated, 'updated');
    return { run: toWorkflowRunPublic(updated) };
  }

  private async recordAudit(input: SetWorkflowRunArchiveRequest): Promise<void> {
    const actor =
      input.principal?.kind === 'user'
        ? await this.actors.refOfUser(input.orgId, input.principal.userId)
        : null;
    await this.audit.record({
      orgId: input.orgId,
      actor,
      action: input.archived ? 'workflow.run.archive' : 'workflow.run.unarchive',
      resource: `workflow_run:${input.runId}`,
      result: 'ok',
    });
  }
}
