import { Inject, Injectable } from '@harnesys/brix';
import type { WorkflowDefinition } from '@harnesys/contracts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowArchiveCascadeService } from '../archive/workflow-archive-cascade.service.ts';
import { appendWorkflowAudit, requireWorkflowDefinition } from './workflow.helpers.ts';

export interface SetWorkflowArchiveRequest {
  orgId: string;
  workflowId: string;
  principal: UserPrincipal;
  archived: boolean;
}

export interface SetWorkflowArchiveResult {
  definition: WorkflowDefinition;
  /** Non-terminal runs left running by archive (or still active on restore). */
  activeRunIds: string[];
}

function restoredStatusOf(definition: WorkflowDefinition): 'draft' | 'active' {
  return definition.activeVersionId === null ? 'draft' : 'active';
}

/**
 * Archives or restores a workflow definition. Archiving hides the definition
 * and archives terminal runs/threads; in-flight runs are not stopped and are
 * reported in `activeRunIds`. Restoring clears archived state on those runs
 * and threads without changing run status.
 */
@Injectable()
export class SetWorkflowArchiveUseCase {
  constructor(
    private readonly repository: WorkflowDefinitionRepositoryPort,
    private readonly audit: OrgAudit,
    @Inject(WorkflowDefinitionEventsPort)
    private readonly events?: WorkflowDefinitionEventsPort,
    @Inject(WorkflowArchiveCascadeService)
    private readonly cascade?: WorkflowArchiveCascadeService,
  ) {}

  async execute(request: SetWorkflowArchiveRequest): Promise<WorkflowDefinition> {
    return (await this.executeWithDetails(request)).definition;
  }

  async executeWithDetails(request: SetWorkflowArchiveRequest): Promise<SetWorkflowArchiveResult> {
    const current = await requireWorkflowDefinition(
      this.repository,
      request.orgId,
      request.workflowId,
    );
    const now = new Date().toISOString();
    if (request.archived) {
      return await this.archive(request, current, now);
    }
    return await this.unarchive(request, current, now);
  }

  private async archive(
    request: SetWorkflowArchiveRequest,
    current: WorkflowDefinition,
    now: string,
  ): Promise<SetWorkflowArchiveResult> {
    if (current.status === 'archived' && (current.archivedAt ?? null) !== null) {
      const cascade = await this.cascade?.archiveDefinition(
        request.orgId,
        request.workflowId,
        current.archivedAt ?? now,
      );
      return { definition: current, activeRunIds: cascade?.activeRunIds ?? [] };
    }
    const definition = await this.repository.updateDefinition(request.orgId, request.workflowId, {
      status: 'archived',
      archivedAt: current.archivedAt ?? now,
      updatedAt: now,
    });
    const cascade = await this.cascade?.archiveDefinition(request.orgId, request.workflowId, now);
    await appendWorkflowAudit(this.audit, {
      orgId: request.orgId,
      actorId: request.principal.userId,
      action: 'workflow_archived',
      resource: request.workflowId,
      at: now,
    });
    this.events?.emit({
      type: 'definition',
      action: 'archived',
      orgId: request.orgId,
      workflowId: request.workflowId,
      definition,
      at: now,
    });
    return { definition, activeRunIds: cascade?.activeRunIds ?? [] };
  }

  private async unarchive(
    request: SetWorkflowArchiveRequest,
    current: WorkflowDefinition,
    now: string,
  ): Promise<SetWorkflowArchiveResult> {
    const archived = current.status === 'archived' || (current.archivedAt ?? null) !== null;
    if (!archived) {
      return { definition: current, activeRunIds: [] };
    }
    const definition = await this.repository.updateDefinition(request.orgId, request.workflowId, {
      status: restoredStatusOf(current),
      archivedAt: null,
      updatedAt: now,
    });
    const cascade = await this.cascade?.unarchiveDefinition(request.orgId, request.workflowId, now);
    await appendWorkflowAudit(this.audit, {
      orgId: request.orgId,
      actorId: request.principal.userId,
      action: 'workflow_restored',
      resource: request.workflowId,
      at: now,
    });
    this.events?.emit({
      type: 'definition',
      action: 'restored',
      orgId: request.orgId,
      workflowId: request.workflowId,
      definition,
      at: now,
    });
    return { definition, activeRunIds: cascade?.activeRunIds ?? [] };
  }
}
