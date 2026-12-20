import type {
  ActorRef,
  BoardTransferWorkflowSnapshot,
  WorkflowBudget,
  WorkflowCapabilities,
  WorkflowJsonSchema,
  WorkflowOutcome,
  WorkflowRun,
  WorkflowRunOriginRef,
  WorkflowRunStatus,
  WorkflowSpec,
} from '@harnesys/contracts';
import { workflowOutcomeOfRunStatus } from '@harnesys/contracts';

/** Published workflow version resolved for board validation, flow metadata and transfer snapshots. */
export interface PublishedWorkflowVersion {
  workflowId: string;
  versionId: string;
  versionNumber: number;
  slug: string;
  name: string;
  description?: string;
  tags: string[];
  spec: WorkflowSpec;
  inputSchema?: WorkflowJsonSchema;
  outputSchema?: WorkflowJsonSchema;
  capabilities: WorkflowCapabilities;
  contentHash: string;
  publishedAt: string;
}

export interface ResolvePublishedWorkflowInput {
  orgId: string;
  workflowId: string;
  /** Pin a published version number; omitted resolves the active published version. */
  versionNumber?: number;
}

/**
 * Read-only lookup implemented by SR-DEF definitions/versions repositories.
 * Returns undefined when the workflow is missing, archived, has no published version,
 * the requested version number is not published, or the definition/version id pair does not exist.
 */
export abstract class WorkflowDefinitionLookupPort {
  abstract resolvePublished(
    input: ResolvePublishedWorkflowInput,
  ): Promise<PublishedWorkflowVersion | undefined>;
  /** Resolve a specific published version id (used by card start with an explicit versionId). */
  resolvePublishedVersion?(_input: {
    orgId: string;
    workflowId: string;
    versionId: string;
  }): Promise<PublishedWorkflowVersion | undefined> {
    return Promise.resolve(undefined);
  }
  /** Definition existence metadata for validation diagnostics. */
  workflowExists?(_orgId: string, _workflowId: string): Promise<boolean> {
    return Promise.resolve(false);
  }
}

export interface WorkflowBoardStartInput {
  orgId: string;
  workflowId: string;
  workflowVersionId: string;
  workflowVersion?: number;
  /** `{ issue: snapshot, args }` for board rules; `{ issue, ...body.inputs }` for card starts. */
  inputs: Record<string, unknown>;
  origin: 'issue' | 'board_rule';
  originRef: WorkflowRunOriginRef;
  idempotencyKey?: string;
  initiator: ActorRef | null;
  budget?: WorkflowBudget;
  /**
   * User confirmation for preflight-confirmed workflows. Card starts forward the card body;
   * board rule starts are owner-configured automation and always pass `true`.
   */
  confirm?: boolean;
  comment?: 'always' | 'on_failure' | 'never';
}

export interface WorkflowBoardRunState {
  runId: string;
  status: WorkflowRunStatus;
  outcome: WorkflowOutcome | null;
  verdict: string | null;
  result: unknown;
  error: string | null;
}

export function workflowRunStateOf(run: WorkflowRun): WorkflowBoardRunState {
  return {
    runId: run.id,
    status: run.status,
    outcome: run.outcome ?? workflowOutcomeOfRunStatus(run.status),
    verdict: run.verdict ?? null,
    result: run.outputs ?? null,
    error: run.error?.message ?? null,
  };
}

export interface WorkflowBoardStartResult {
  run: WorkflowRun;
}

/**
 * SR-RUN adapter contract: starts a durable workflow run (idempotent on idempotencyKey),
 * exposes the durable run for recovery reconciliation and optional cancel for stale gates.
 */
export abstract class WorkflowBoardStartPort {
  abstract start(input: WorkflowBoardStartInput): Promise<WorkflowBoardStartResult>;
  abstract getRun(input: { orgId: string; runId: string }): Promise<WorkflowRun | null>;
  /** Optional lookup for a run whose start response was lost after a crash. */
  findByIdempotencyKey?(_input: {
    orgId: string;
    idempotencyKey: string;
  }): Promise<WorkflowRun | null> {
    return Promise.resolve(null);
  }
  cancel?(_input: { orgId: string; runId: string; reason: string }): Promise<void> {
    return Promise.resolve();
  }
}

/** Platform event/notification pushed by SR-RUN when a workflow run reaches a terminal status. */
export interface WorkflowBoardRunSettledEvent {
  orgId: string;
  runId: string;
  run: WorkflowRun;
}

/** Optional SR-DEF adapter: creates/imports a workflow from an embedded transfer snapshot. */
export abstract class WorkflowBoardTransferImportPort {
  abstract importSnapshot(input: {
    orgId: string;
    snapshot: BoardTransferWorkflowSnapshot;
    slug?: string;
    name?: string;
    actorUserId?: string | null;
  }): Promise<{ workflowId: string; versionId: string; versionNumber: number }>;
}

export function toWorkflowTransferSnapshot(
  version: PublishedWorkflowVersion,
): BoardTransferWorkflowSnapshot {
  return {
    id: version.workflowId,
    slug: version.slug,
    name: version.name,
    ...(version.description === undefined ? {} : { description: version.description }),
    tags: [...version.tags],
    versionId: version.versionId,
    versionNumber: version.versionNumber,
    spec: version.spec,
    capabilities: version.capabilities,
    contentHash: version.contentHash,
    publishedAt: version.publishedAt,
  };
}
