export interface ArchiveInboxPurgeCounts {
  notifications: number;
  approvals: number;
}

/**
 * Narrow persistence seam for archive retention cleanup.
 *
 * Listing methods must only return records whose archived timestamp is older
 * than the given ISO cutoff. Mutating methods perform the low-level hard
 * deletes (and child cleanup) for kinds that have no existing domain delete
 * use case.
 */
export abstract class ArchiveRetentionStorePort {
  abstract listArchivedThreadIds(orgId: string, cutoff: string): Promise<string[]>;
  abstract listArchivedIssueIds(orgId: string, cutoff: string): Promise<string[]>;
  abstract listArchivedBoardIds(orgId: string, cutoff: string): Promise<string[]>;
  abstract listArchivedEvalBenchIds(orgId: string, cutoff: string): Promise<string[]>;
  abstract listArchivedDashboardIds(orgId: string, cutoff: string): Promise<string[]>;
  abstract listArchivedTriggerInstanceIds(orgId: string, cutoff: string): Promise<string[]>;

  abstract purgeArchivedInbox(orgId: string, cutoff: string): Promise<ArchiveInboxPurgeCounts>;

  /** Hard-deletes archived workflow definitions and their versions/runs/children. */
  abstract purgeArchivedWorkflowDefinitions(orgId: string, cutoff: string): Promise<number>;

  /** Hard-deletes an archived workflow definition by id (and versions/runs/children). */
  abstract purgeArchivedWorkflowDefinition(orgId: string, workflowId: string): Promise<boolean>;

  /** Hard-deletes archived workflow runs and their steps/attempts/events/artifacts. */
  abstract purgeArchivedWorkflowRuns(orgId: string, cutoff: string): Promise<number>;

  /** Hard-deletes one archived workflow run by id and its steps/attempts/events/artifacts. */
  abstract purgeArchivedWorkflowRun(orgId: string, runId: string): Promise<boolean>;

  /** Removes trigger fire/script-run/pending-post rows for a deleted trigger instance. */
  abstract purgeTriggerInstanceArtifacts(orgId: string, instanceId: string): Promise<void>;
}
