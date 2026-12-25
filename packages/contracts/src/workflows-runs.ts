import { z } from 'zod';
import { ActorRefSchema } from './actor.ts';
import { OrgIdSchema } from './org-machine.ts';
import {
  WorkflowBudgetSchema,
  WorkflowIdempotencyKeySchema,
  WorkflowNodeIdSchema,
  WorkflowNodeTypeSchema,
  WorkflowPathKeySchema,
} from './workflows-common.ts';
import { WorkflowStepLlmTraceSchema } from './workflows-llm-events.ts';
import { WorkflowSpecSchema } from './workflows-spec.ts';
import {
  WorkflowAttemptStatusSchema,
  WorkflowOutcomeSchema,
  WorkflowRunErrorCodeSchema,
  WorkflowRunErrorSchema,
  WorkflowRunOriginRefSchema,
  WorkflowRunOriginSchema,
  WorkflowRunStatusSchema,
  WorkflowStallReasonSchema,
  WorkflowStepStatusSchema,
  WorkflowStopReasonSchema,
} from './workflows-status.ts';

export const WorkflowRunUsageSchema = z.object({
  usd: z.number().finite().nonnegative().default(0),
  tokens: z.number().int().nonnegative().default(0),
  steps: z.number().int().nonnegative().default(0),
  agentCalls: z.number().int().nonnegative().default(0),
  cacheReadTokens: z.number().int().nonnegative().default(0),
  cacheWriteTokens: z.number().int().nonnegative().default(0),
});
export type WorkflowRunUsage = z.infer<typeof WorkflowRunUsageSchema>;

export const WorkflowRunSchema = z.object({
  id: z.string().uuid(),
  orgId: OrgIdSchema,
  definitionId: z.string().uuid(),
  versionId: z.string().uuid(),
  definitionName: z.string().min(1).optional(),
  versionNumber: z.number().int().positive().optional(),
  currentAmendmentId: z.string().uuid().nullable().optional(),
  origin: WorkflowRunOriginSchema,
  originRef: WorkflowRunOriginRefSchema.optional(),
  initiator: ActorRefSchema.nullable().default(null),
  status: WorkflowRunStatusSchema,
  outcome: WorkflowOutcomeSchema.nullable().default(null),
  inputs: z.unknown(),
  outputs: z.unknown().nullable().optional(),
  verdict: z.string().nullable().optional(),
  budget: WorkflowBudgetSchema.optional(),
  usage: WorkflowRunUsageSchema.default({
    usd: 0,
    tokens: 0,
    steps: 0,
    agentCalls: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  }),
  parentRunId: z.string().uuid().nullable().optional(),
  parentStepPath: WorkflowPathKeySchema.nullable().optional(),
  idempotencyKey: WorkflowIdempotencyKeySchema.nullable().optional(),
  stopReason: WorkflowStopReasonSchema.nullable().optional(),
  errorCode: WorkflowRunErrorCodeSchema.nullable().optional(),
  error: WorkflowRunErrorSchema.nullable().optional(),
  waitingReason: z.string().min(1).nullable().optional(),
  archivedAt: z.string().min(1).nullable().default(null),
  createdAt: z.string().min(1),
  startedAt: z.string().min(1).nullable(),
  settledAt: z.string().min(1).nullable(),
});
export type WorkflowRun = z.infer<typeof WorkflowRunSchema>;

export const WorkflowAttemptSchema = z.object({
  id: z.string().uuid(),
  stepId: z.string().uuid(),
  attempt: z.number().int().positive(),
  status: WorkflowAttemptStatusSchema,
  error: WorkflowRunErrorSchema.nullable().optional(),
  stallReason: WorkflowStallReasonSchema.nullable().optional(),
  childRunId: z.string().uuid().nullable().optional(),
  childThreadId: z.string().uuid().nullable().optional(),
  childWorkflowRunId: z.string().uuid().nullable().optional(),
  scriptRunId: z.string().uuid().nullable().optional(),
  humanTaskId: z.string().uuid().nullable().optional(),
  idempotencyKey: z.string().nullable().optional(),
  costUsd: z.number().finite().nonnegative().default(0),
  tokens: z.number().int().nonnegative().default(0),
  cacheReadTokens: z.number().int().nonnegative().default(0),
  cacheWriteTokens: z.number().int().nonnegative().default(0),
  startedAt: z.string().min(1),
  settledAt: z.string().min(1).nullable(),
  durationMs: z.number().int().nonnegative().nullable().optional(),
  llmTrace: WorkflowStepLlmTraceSchema.optional(),
});
export type WorkflowAttempt = z.infer<typeof WorkflowAttemptSchema>;

export const WorkflowStepSchema = z.object({
  id: z.string().uuid(),
  runId: z.string().uuid(),
  pathKey: WorkflowPathKeySchema,
  nodeId: WorkflowNodeIdSchema,
  nodeType: WorkflowNodeTypeSchema,
  status: WorkflowStepStatusSchema,
  currentAttempt: z.number().int().nonnegative().default(0),
  inputHash: z.string().min(1),
  input: z.unknown().optional(),
  output: z.unknown().nullable().optional(),
  artifactRefs: z.array(z.string().uuid()).default([]),
  attempts: z.array(WorkflowAttemptSchema).optional(),
  error: WorkflowRunErrorSchema.nullable().optional(),
  llmTrace: WorkflowStepLlmTraceSchema.optional(),
  startedAt: z.string().min(1).nullable(),
  settledAt: z.string().min(1).nullable(),
});
export type WorkflowStep = z.infer<typeof WorkflowStepSchema>;

export const WorkflowArtifactSchema = z.object({
  id: z.string().uuid(),
  orgId: OrgIdSchema,
  runId: z.string().uuid(),
  stepId: z.string().uuid().nullable().optional(),
  pathKey: WorkflowPathKeySchema.nullable().optional(),
  name: z.string().min(1).optional(),
  storageRef: z.string().min(1),
  bytes: z.number().int().nonnegative(),
  contentType: z.string().min(1),
  retention: z.string().min(1),
  createdAt: z.string().min(1),
});
export type WorkflowArtifact = z.infer<typeof WorkflowArtifactSchema>;

export const WORKFLOW_EVENT_TYPES = [
  'run.queued',
  'run.started',
  'run.status',
  'run.paused',
  'run.resumed',
  'run.stopped',
  'run.recovered',
  'run.settled',
  'run.error',
  'step.queued',
  'step.started',
  'step.waiting',
  'step.succeeded',
  'step.failed',
  'step.skipped',
  'step.cancelled',
  'step.indeterminate',
  'attempt.started',
  'attempt.succeeded',
  'attempt.failed',
  'attempt.retrying',
  'llm.call.started',
  'llm.call.completed',
  'llm.tool_call.started',
  'llm.tool_call.completed',
  'human.requested',
  'human.responded',
  'human.expired',
  'human.cancelled',
  'artifact.created',
  'amendment.created',
] as const;
export type WorkflowEventType = (typeof WORKFLOW_EVENT_TYPES)[number];
export const WorkflowEventTypeSchema = z.enum(WORKFLOW_EVENT_TYPES);

export const WorkflowEventSchema = z.object({
  id: z.string().uuid(),
  runId: z.string().uuid(),
  seq: z.number().int().positive(),
  type: WorkflowEventTypeSchema,
  payload: z.unknown(),
  createdAt: z.string().min(1),
});
export type WorkflowEvent = z.infer<typeof WorkflowEventSchema>;

export const WorkflowAmendmentPatchOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), path: z.string().min(1), value: z.unknown() }),
  z.object({ op: z.literal('remove'), path: z.string().min(1) }),
  z.object({ op: z.literal('replace'), path: z.string().min(1), value: z.unknown() }),
]);
export type WorkflowAmendmentPatchOp = z.infer<typeof WorkflowAmendmentPatchOpSchema>;

export const WorkflowAmendmentSchema = z.object({
  id: z.string().uuid(),
  runId: z.string().uuid(),
  baseVersionId: z.string().uuid(),
  previousAmendmentId: z.string().uuid().nullable().optional(),
  derivedSpec: WorkflowSpecSchema,
  patch: z.array(WorkflowAmendmentPatchOpSchema).default([]),
  createdBy: ActorRefSchema.nullable().optional(),
  reason: z.string().max(2000).optional(),
  createdAt: z.string().min(1),
});
export type WorkflowAmendment = z.infer<typeof WorkflowAmendmentSchema>;
