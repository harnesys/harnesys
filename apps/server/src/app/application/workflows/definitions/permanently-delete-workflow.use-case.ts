import { Inject, Injectable } from '@harnesys/brix';
import { ArchiveRetentionStorePort } from '../../../domain/archive/archive-retention.port.ts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import {
  WorkflowConflict,
  WorkflowNotFound,
  WorkflowValidation,
} from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowArchiveCascadeService } from '../archive/workflow-archive-cascade.service.ts';
import { appendWorkflowAudit, requireWorkflowDefinition } from './workflow.helpers.ts';

export interface PermanentlyDeleteWorkflowRequest {
  orgId: string;
  workflowId: string;
  principal: UserPrincipal;
}

/** Permanently deletes an archived workflow definition and its versions/runs. */
@Injectable()
export class PermanentlyDeleteWorkflowUseCase {
  constructor(
    private readonly repository: WorkflowDefinitionRepositoryPort,
    @Inject(ArchiveRetentionStorePort)
    private readonly store: Pick<ArchiveRetentionStorePort, 'purgeArchivedWorkflowDefinition'>,
    private readonly audit: OrgAudit,
    @Inject(WorkflowDefinitionEventsPort)
    private readonly events?: WorkflowDefinitionEventsPort,
    @Inject(WorkflowArchiveCascadeService)
    private readonly cascade?: WorkflowArchiveCascadeService,
  ) {}

  async execute(request: PermanentlyDeleteWorkflowRequest): Promise<void> {
    const current = await requireWorkflowDefinition(
      this.repository,
      request.orgId,
      request.workflowId,
    );
    const archived = current.status === 'archived' || (current.archivedAt ?? null) !== null;
    if (!archived) {
      throw new WorkflowValidation('workflow_not_archived', { workflowId: request.workflowId });
    }
    const activeRunIds =
      (await this.cascade?.activeRunIdsForDefinition(request.orgId, request.workflowId)) ?? [];
    if (activeRunIds.length > 0) {
      throw new WorkflowConflict('workflow_has_active_runs', {
        workflowId: request.workflowId,
        runIds: activeRunIds,
      });
    }
    const deleted = await this.store.purgeArchivedWorkflowDefinition(
      request.orgId,
      request.workflowId,
    );
    if (!deleted) {
      throw new WorkflowNotFound(request.workflowId);
    }
    const now = new Date().toISOString();
    await appendWorkflowAudit(this.audit, {
      orgId: request.orgId,
      actorId: request.principal.userId,
      action: 'workflow_deleted',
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
}
