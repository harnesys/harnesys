import { Inject, Injectable } from '@harnesys/brix';
import { ArchiveRetentionStorePort } from '../../../domain/archive/archive-retention.port.ts';
import type { Principal } from '../../../domain/identity/principal.ts';
import {
  WorkflowRunConflictException,
  WorkflowRunNotFoundException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import { isTerminalRun } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowActorResolver } from '../runs/workflow-actor.resolver.ts';
import { WorkflowAuditService } from '../runs/workflow-audit.service.ts';

export interface PermanentlyDeleteWorkflowRunRequest {
  orgId: string;
  runId: string;
  principal?: Principal;
}

/** Permanently deletes an archived workflow run with its steps, events and artifacts. */
@Injectable()
export class PermanentlyDeleteWorkflowRunUseCase {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    @Inject(ArchiveRetentionStorePort)
    private readonly store: Pick<ArchiveRetentionStorePort, 'purgeArchivedWorkflowRun'>,
    @Inject(WorkflowAuditService)
    private readonly audit?: WorkflowAuditService,
    @Inject(WorkflowActorResolver)
    private readonly actors?: WorkflowActorResolver,
  ) {}

  async execute(request: PermanentlyDeleteWorkflowRunRequest): Promise<void> {
    const existing = await this.runs.find(request.orgId, request.runId);
    if (existing === undefined) {
      throw new WorkflowRunNotFoundException(request.runId);
    }
    if ((existing.archivedAt ?? null) === null) {
      throw new WorkflowRunConflictException('Only archived runs can be deleted', {
        runId: request.runId,
      });
    }
    if (!isTerminalRun(existing)) {
      throw new WorkflowRunConflictException('Active runs cannot be deleted', {
        runId: request.runId,
      });
    }
    const deleted = await this.store.purgeArchivedWorkflowRun(request.orgId, request.runId);
    if (!deleted) {
      throw new WorkflowRunNotFoundException(request.runId);
    }
    if (this.audit !== undefined) {
      const actor =
        request.principal?.kind === 'user' && this.actors !== undefined
          ? await this.actors.refOfUser(request.orgId, request.principal.userId)
          : null;
      await this.audit.record({
        orgId: request.orgId,
        actor,
        action: 'workflow.run.delete',
        resource: `workflow_run:${request.runId}`,
        result: 'ok',
      });
    }
  }
}
