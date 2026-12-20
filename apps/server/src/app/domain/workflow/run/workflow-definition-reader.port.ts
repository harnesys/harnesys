import type {
  ActorRef,
  WorkflowDefinition,
  WorkflowJsonSchema,
  WorkflowSpec,
  WorkflowVersion,
} from '@harnesys/contracts';

export interface WorkflowResolvedVersion {
  workflowId: string;
  versionId: string;
  versionNumber?: number;
  workflowName?: string;
  spec: WorkflowSpec;
  inputSchema?: WorkflowJsonSchema;
  outputSchema?: WorkflowJsonSchema;
}

export interface WorkflowResolvedDefinition {
  id: string;
  name: string;
  activeVersionId: string | null;
  status: string;
}

export abstract class WorkflowDefinitionReaderPort {
  /** Resolves a published version; omitted versionId selects the active published version. */
  abstract resolvePublishedVersion(
    orgId: string,
    workflowId: string,
    versionId?: string,
  ): Promise<WorkflowResolvedVersion | undefined>;
  /** Loads an exact version record (used by amendments and replay). */
  abstract resolveVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
  ): Promise<WorkflowResolvedVersion | undefined>;
  abstract findDefinition(
    orgId: string,
    workflowId: string,
  ): Promise<WorkflowResolvedDefinition | undefined>;
}

/** Optional writer used by "save amendment as a new version" (SR-DEF implements it). */
export abstract class WorkflowVersionWriterPort {
  abstract saveDraftVersion(input: {
    orgId: string;
    workflowId: string;
    spec: WorkflowSpec;
    sourceRunId: string;
    amendmentId: string;
    actor: ActorRef | null;
    changeNote?: string;
  }): Promise<{
    versionId: string;
    versionNumber?: number;
    definition?: WorkflowDefinition;
    version?: WorkflowVersion;
    versions?: WorkflowVersion[];
  }>;
}
