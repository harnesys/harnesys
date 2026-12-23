import { Inject, Injectable } from '@harnesys/brix';
import type { WorkflowDefinition } from '@harnesys/contracts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowArchiveCascadeService } from '../archive/workflow-archive-cascade.service.ts';
import { appendWorkflowAudit, requireWorkflowDefinition } from './workflow.helpers.ts';

export interface DeleteWorkflowRequest {
  orgId: string;
  workflowId: string;
  principal: UserPrincipal;
}

/**
 * Soft-deletes a workflow by archiving its definition. Versions, runs and
 * trigger references stay intact; unfinished runs are left running (not
 * hidden), terminal runs/threads are archived, and the definition cannot
 * start new runs.
 */
@Injectable()
export class DeleteWorkflowUseCase {
  constructor(
    private readonly repository: WorkflowDefinitionRepositoryPort,
    private readonly audit: OrgAudit,
    @Inject(WorkflowDefinitionEventsPort)
    private readonly events?: WorkflowDefinitionEventsPort,
    @Inject(WorkflowArchiveCascadeService)
    private readonly cascade?: WorkflowArchiveCascadeService,
  ) {}

  async execute(request: DeleteWorkflowRequest): Promise<WorkflowDefinition> {
    const current = await requireWorkflowDefinition(
      this.repository,
      request.orgId,
      request.workflowId,
    );
    if (current.status === 'archived' && (current.archivedAt ?? null) !== null) {
      return current;
    }
    const wasArchived = current.status === 'archived';
    const now = new Date().toISOString();
    const definition = await this.repository.updateDefinition(request.orgId, request.workflowId, {
      status: 'archived',
      archivedAt: current.archivedAt ?? now,
      updatedAt: now,
    });
    await this.cascade?.archiveDefinition(request.orgId, request.workflowId, now);
    if (!wasArchived) {
      await appendWorkflowAudit(this.audit, {
        orgId: request.orgId,
        actorId: request.principal.userId,
        action: 'workflow_archived',
        resource: request.workflowId,
        at: now,
      });
      this.events?.emit({
        type: 'definition',
        action: 'deleted',
        orgId: request.orgId,
        workflowId: request.workflowId,
        at: now,
      });
    }
    return definition;
  }
}
