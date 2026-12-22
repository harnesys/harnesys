export type WorkflowDefinitionArchiveStatus = 'draft' | 'active' | 'archived';

/**
 * Narrow persistence seam kept for compatibility. The pack now delegates
 * archive/restore to `SetWorkflowArchiveUseCase`, which manages status,
 * `archivedAt`, cascades and audit/events. This adapter also stamps
 * `archived_at` when called directly.
 */
export abstract class WorkflowDefinitionArchivePort {
  abstract setStatus(
    orgId: string,
    workflowId: string,
    status: WorkflowDefinitionArchiveStatus,
    updatedAt: string,
    archivedAt?: string | null,
  ): Promise<void>;
}
