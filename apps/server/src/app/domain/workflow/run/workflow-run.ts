import type {
  ActorRef,
  WorkflowAmendment,
  WorkflowArtifact,
  WorkflowAttempt,
  WorkflowBudget,
  WorkflowEvent,
  WorkflowHumanTask,
  WorkflowNodeType,
  WorkflowOutcome,
  WorkflowRun,
  WorkflowRunError,
  WorkflowRunErrorCode,
  WorkflowRunOrigin,
  WorkflowRunOriginRef,
  WorkflowRunStatus,
  WorkflowRunUsage,
  WorkflowStep,
  WorkflowStepStatus,
  WorkflowStopReason,
} from '@harnesys/contracts';
import { isTerminalWorkflowRunStatus } from '@harnesys/contracts';

export interface WorkflowRunDefinitionRef {
  id: string;
  orgId: string;
  definitionId: string;
  versionId: string;
}

export interface WorkflowRunRecord {
  id: string;
  orgId: string;
  definitionId: string;
  versionId: string;
  definitionName?: string;
  versionNumber?: number;
  currentAmendmentId: string | null;
  origin: WorkflowRunOrigin;
  originRef?: WorkflowRunOriginRef;
  initiator: ActorRef | null;
  status: WorkflowRunStatus;
  outcome: WorkflowOutcome | null;
  inputs: unknown;
  outputs: unknown | null;
  verdict: string | null;
  budget?: WorkflowBudget;
  usage: WorkflowRunUsage;
  parentRunId: string | null;
  parentStepPath: string | null;
  idempotencyKey: string | null;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  leaseEpoch: number;
  stopReason: WorkflowStopReason | null;
  errorCode: string | null;
  error: WorkflowRunError | null;
  waitingReason: string | null;
  archivedAt: string | null;
  createdAt: string;
  startedAt: string | null;
  settledAt: string | null;
}

export type WorkflowRunPatch = Partial<
  Pick<
    WorkflowRunRecord,
    | 'currentAmendmentId'
    | 'status'
    | 'outcome'
    | 'inputs'
    | 'outputs'
    | 'verdict'
    | 'budget'
    | 'usage'
    | 'stopReason'
    | 'errorCode'
    | 'error'
    | 'waitingReason'
    | 'archivedAt'
    | 'startedAt'
    | 'settledAt'
    | 'definitionName'
    | 'versionNumber'
  >
>;

export interface WorkflowRunListFilter {
  workflowId?: string;
  status?: WorkflowRunStatus;
  origin?: WorkflowRunOrigin;
  rootOnly?: boolean;
  includeArchived?: boolean;
  limit: number;
  cursor?: string;
}

export interface WorkflowRunListPage {
  items: WorkflowRunRecord[];
  nextCursor: string | null;
}

export interface WorkflowLeaseClaimInput {
  orgId: string;
  runId: string;
  owner: string;
  now: string;
  expiresAt: string;
  /** Only claim when the stored epoch matches this value (0 = never leased). */
  expectedEpoch?: number;
}

export interface WorkflowLeaseClaimResult {
  claimed: boolean;
  leaseEpoch: number;
}

export interface WorkflowLeaseRenewInput {
  orgId: string;
  runId: string;
  owner: string;
  epoch: number;
  expiresAt: string;
}

export interface WorkflowLeaseReleaseInput {
  orgId: string;
  runId: string;
  owner: string;
  epoch: number;
  releasedAt: string;
}

export interface WorkflowLeasedUpdateInput {
  orgId: string;
  runId: string;
  owner: string;
  epoch: number;
  patch: WorkflowRunPatch;
  now: string;
}

export interface WorkflowStepRecord {
  id: string;
  runId: string;
  pathKey: string;
  nodeId: string;
  nodeType: WorkflowNodeType;
  status: WorkflowStepStatus;
  currentAttempt: number;
  inputHash: string;
  input?: unknown;
  output?: unknown;
  artifactRefs: string[];
  error: WorkflowRunError | null;
  startedAt: string | null;
  settledAt: string | null;
  /** Explicit retry idempotency key consumed by the next attempt. */
  pendingIdempotencyKey?: string | null;
}

export type WorkflowStepPatch = Partial<
  Pick<
    WorkflowStepRecord,
    | 'status'
    | 'currentAttempt'
    | 'inputHash'
    | 'input'
    | 'output'
    | 'artifactRefs'
    | 'error'
    | 'startedAt'
    | 'settledAt'
    | 'pendingIdempotencyKey'
  >
>;

export type WorkflowAttemptRecord = WorkflowAttempt;
export type WorkflowAttemptPatch = Partial<
  Pick<
    WorkflowAttemptRecord,
    | 'status'
    | 'error'
    | 'stallReason'
    | 'childRunId'
    | 'childThreadId'
    | 'childWorkflowRunId'
    | 'scriptRunId'
    | 'humanTaskId'
    | 'idempotencyKey'
    | 'costUsd'
    | 'tokens'
    | 'cacheReadTokens'
    | 'cacheWriteTokens'
    | 'settledAt'
    | 'durationMs'
  >
>;

export type WorkflowAmendmentRecord = WorkflowAmendment;
export type WorkflowHumanTaskRecord = WorkflowHumanTask;
export type WorkflowArtifactRecord = WorkflowArtifact;
export type WorkflowEventRecord = WorkflowEvent;

export function isTerminalRun(run: Pick<WorkflowRunRecord, 'status'>): boolean {
  return isTerminalWorkflowRunStatus(run.status);
}

export function isRecoverableRunStatus(status: WorkflowRunStatus): boolean {
  return (
    status === 'queued' ||
    status === 'running' ||
    status === 'waiting' ||
    status === 'waiting_capacity' ||
    status === 'paused'
  );
}

export function emptyRunUsage(): WorkflowRunUsage {
  return {
    usd: 0,
    tokens: 0,
    steps: 0,
    agentCalls: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
}

export function toWorkflowRunPublic(record: WorkflowRunRecord): WorkflowRun {
  return {
    id: record.id,
    orgId: record.orgId,
    definitionId: record.definitionId,
    versionId: record.versionId,
    ...(record.definitionName === undefined ? {} : { definitionName: record.definitionName }),
    ...(record.versionNumber === undefined ? {} : { versionNumber: record.versionNumber }),
    currentAmendmentId: record.currentAmendmentId,
    origin: record.origin,
    ...(record.originRef === undefined ? {} : { originRef: record.originRef }),
    initiator: record.initiator,
    status: record.status,
    outcome: record.outcome,
    inputs: record.inputs,
    ...(record.outputs === undefined ? {} : { outputs: record.outputs }),
    verdict: record.verdict,
    ...(record.budget === undefined ? {} : { budget: record.budget }),
    usage: record.usage,
    parentRunId: record.parentRunId,
    parentStepPath: record.parentStepPath,
    idempotencyKey: record.idempotencyKey,
    stopReason: record.stopReason,
    errorCode: record.errorCode as WorkflowRunErrorCode | null,
    error: record.error,
    waitingReason: record.waitingReason,
    archivedAt: record.archivedAt ?? null,
    createdAt: record.createdAt,
    startedAt: record.startedAt,
    settledAt: record.settledAt,
  };
}

export function toWorkflowStepPublic(
  record: WorkflowStepRecord,
  attempts?: readonly WorkflowAttemptRecord[],
): WorkflowStep {
  return {
    id: record.id,
    runId: record.runId,
    pathKey: record.pathKey,
    nodeId: record.nodeId,
    nodeType: record.nodeType,
    status: record.status,
    currentAttempt: record.currentAttempt,
    inputHash: record.inputHash,
    ...(record.input === undefined ? {} : { input: record.input }),
    ...(record.output === undefined ? {} : { output: record.output }),
    artifactRefs: [...record.artifactRefs],
    ...(attempts === undefined ? {} : { attempts: [...attempts] }),
    error: record.error,
    startedAt: record.startedAt,
    settledAt: record.settledAt,
  };
}
