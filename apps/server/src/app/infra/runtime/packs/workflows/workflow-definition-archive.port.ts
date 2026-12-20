export type WorkflowDefinitionArchiveStatus = 'draft' | 'active' | 'archived';

/**
 * Narrow persistence seam for `workflow_archive` while SR-DEF has no archive
 * use-case/repository method. The SQL adapter flips `workflow_definitions.status`;
 * the pack adapter re-reads the definition through `GetWorkflowUseCase` and
 * writes the audit row. Move into the SR-DEF repository/use-case when available.
 */
export abstract class WorkflowDefinitionArchivePort {
  abstract setStatus(
    orgId: string,
    workflowId: string,
    status: WorkflowDefinitionArchiveStatus,
    updatedAt: string,
  ): Promise<void>;
}
