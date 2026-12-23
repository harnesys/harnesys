import { z } from 'zod';
import { ScriptCommentModeSchema } from './board-scripts.ts';
import {
  WorkflowBudgetSchema,
  WorkflowIdempotencyKeySchema,
  WorkflowPathKeySchema,
} from './workflows-common.ts';
import { WorkflowDefinitionSchema, WorkflowVersionSchema } from './workflows-definitions.ts';
import { WorkflowHumanTaskSchema } from './workflows-human.ts';
import {
  WorkflowAmendmentPatchOpSchema,
  WorkflowAmendmentSchema,
  WorkflowArtifactSchema,
  WorkflowEventSchema,
  WorkflowRunSchema,
  WorkflowStepSchema,
} from './workflows-runs.ts';
import { WorkflowSpecSchema } from './workflows-spec.ts';
import {
  WorkflowOutcomeSchema,
  WorkflowRunOriginRefSchema,
  WorkflowRunOriginSchema,
  WorkflowRunStatusSchema,
} from './workflows-status.ts';

export const WORKFLOW_RUN_SSE_EVENT = 'workflow-run';

export const WORKFLOW_ARTIFACTS_PATH_SEGMENT = 'workflow-artifacts';

export function workflowArtifactContentPath(orgId: string, artifactId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/${WORKFLOW_ARTIFACTS_PATH_SEGMENT}/${encodeURIComponent(artifactId)}/content`;
}

export const StartWorkflowRunBodySchema = z.object({
  workflowId: z.string().uuid(),
  versionId: z.string().uuid().optional(),
  inputs: z.record(z.string(), z.unknown()).default({}),
  origin: WorkflowRunOriginSchema.optional(),
  originRef: WorkflowRunOriginRefSchema.optional(),
  idempotencyKey: WorkflowIdempotencyKeySchema.optional(),
  budget: WorkflowBudgetSchema.optional(),
  confirm: z
    .boolean()
    .optional()
    .describe(
      'Must be true when preflight confirmationRequired is true or org confirmation policy applies; otherwise start is rejected with confirmation_required or policy_denied.',
    ),
});
export type StartWorkflowRunBody = z.infer<typeof StartWorkflowRunBodySchema>;

export const StartWorkflowRunResponseSchema = z.object({ run: WorkflowRunSchema });
export type StartWorkflowRunResponse = z.infer<typeof StartWorkflowRunResponseSchema>;

export const StartIssueWorkflowRunBodySchema = z.object({
  workflowId: z.string().uuid(),
  versionId: z.string().uuid().optional(),
  inputs: z.record(z.string(), z.unknown()).default({}),
  idempotencyKey: WorkflowIdempotencyKeySchema.optional(),
  budget: WorkflowBudgetSchema.optional(),
  comment: ScriptCommentModeSchema.default('always'),
  confirm: z
    .boolean()
    .optional()
    .describe(
      'Must be true when preflight confirmationRequired is true or org confirmation policy applies; otherwise start is rejected with confirmation_required or policy_denied.',
    ),
});
export type StartIssueWorkflowRunBody = z.infer<typeof StartIssueWorkflowRunBodySchema>;

export const ListWorkflowRunsQuerySchema = z.object({
  workflowId: z.string().uuid().optional(),
  status: WorkflowRunStatusSchema.optional(),
  origin: WorkflowRunOriginSchema.optional(),
  /** When true, lists only top-level runs (excludes child subflow runs). */
  rootOnly: z.enum(['true', 'false']).optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().min(1).optional(),
});
export type ListWorkflowRunsQuery = z.infer<typeof ListWorkflowRunsQuerySchema>;

export const ListWorkflowRunsResponseSchema = z.object({
  items: z.array(WorkflowRunSchema),
  nextCursor: z.string().min(1).nullable().optional(),
});
export type ListWorkflowRunsResponse = z.infer<typeof ListWorkflowRunsResponseSchema>;

export const GetWorkflowRunResponseSchema = z.object({
  run: WorkflowRunSchema,
  steps: z.array(WorkflowStepSchema),
  failedSteps: z
    .array(
      z.object({
        pathKey: z.string().min(1),
        nodeId: z.string().min(1),
        nodeType: z.string().min(1),
        status: z.string().min(1),
        errorCode: z.string().nullable().optional(),
        message: z.string().nullable().optional(),
      }),
    )
    .optional(),
  humanTasks: z.array(WorkflowHumanTaskSchema).default([]),
  amendments: z.array(WorkflowAmendmentSchema).default([]),
  artifacts: z.array(WorkflowArtifactSchema).default([]),
});
export type GetWorkflowRunResponse = z.infer<typeof GetWorkflowRunResponseSchema>;

export const WORKFLOW_RUN_CONTROL_ACTIONS = [
  'pause',
  'resume',
  'stop',
  'cancel',
  'soft-stop',
] as const;
export type WorkflowRunControlAction = (typeof WORKFLOW_RUN_CONTROL_ACTIONS)[number];
export const WorkflowRunControlActionSchema = z.enum(WORKFLOW_RUN_CONTROL_ACTIONS);

export const ControlWorkflowRunBodySchema = z.object({
  action: WorkflowRunControlActionSchema,
  reason: z.string().trim().min(1).max(500).optional(),
});
export type ControlWorkflowRunBody = z.infer<typeof ControlWorkflowRunBodySchema>;

export const ControlWorkflowRunResponseSchema = z.object({ run: WorkflowRunSchema });
export type ControlWorkflowRunResponse = z.infer<typeof ControlWorkflowRunResponseSchema>;

export const RetryWorkflowRunBodySchema = z.object({
  stepPathKey: WorkflowPathKeySchema.optional(),
  input: z.unknown().optional(),
  idempotencyKey: WorkflowIdempotencyKeySchema.optional(),
  reason: z.string().trim().min(1).max(500).optional(),
});
export type RetryWorkflowRunBody = z.infer<typeof RetryWorkflowRunBodySchema>;

export const RetryWorkflowRunResponseSchema = z.object({ run: WorkflowRunSchema });
export type RetryWorkflowRunResponse = z.infer<typeof RetryWorkflowRunResponseSchema>;

export const RetryWorkflowStepBodySchema = z.object({
  input: z.unknown().optional(),
  idempotencyKey: WorkflowIdempotencyKeySchema.optional(),
  restart: z.boolean().optional(),
  reason: z.string().trim().min(1).max(500).optional(),
});
export type RetryWorkflowStepBody = z.infer<typeof RetryWorkflowStepBodySchema>;

export const RetryWorkflowStepResponseSchema = z.object({
  step: WorkflowStepSchema,
  run: WorkflowRunSchema,
});
export type RetryWorkflowStepResponse = z.infer<typeof RetryWorkflowStepResponseSchema>;

export const ListWorkflowAmendmentsResponseSchema = z.object({
  items: z.array(WorkflowAmendmentSchema),
});
export type ListWorkflowAmendmentsResponse = z.infer<typeof ListWorkflowAmendmentsResponseSchema>;

export const CreateWorkflowAmendmentBodySchema = z.object({
  baseVersionId: z.string().uuid(),
  previousAmendmentId: z.string().uuid().optional(),
  derivedSpec: WorkflowSpecSchema,
  patch: z.array(WorkflowAmendmentPatchOpSchema).default([]),
  reason: z.string().max(2000).optional(),
});
export type CreateWorkflowAmendmentBody = z.infer<typeof CreateWorkflowAmendmentBodySchema>;

export const CreateWorkflowAmendmentResponseSchema = z.object({
  amendment: WorkflowAmendmentSchema,
});
export type CreateWorkflowAmendmentResponse = z.infer<typeof CreateWorkflowAmendmentResponseSchema>;

export const SaveAmendmentAsVersionBodySchema = z.object({
  changeNote: z.string().trim().min(1).max(2000).optional(),
});
export type SaveAmendmentAsVersionBody = z.infer<typeof SaveAmendmentAsVersionBodySchema>;

export const SaveAmendmentAsVersionResponseSchema = z.object({
  versionId: z.string().uuid(),
  versionNumber: z.number().int().positive().optional(),
  definition: WorkflowDefinitionSchema.optional(),
  version: WorkflowVersionSchema.optional(),
  versions: z.array(WorkflowVersionSchema).optional(),
});
export type SaveAmendmentAsVersionResponse = z.infer<typeof SaveAmendmentAsVersionResponseSchema>;

export const WorkflowAgentExecutionModelSchema = z.object({
  provider: z.string().nullable().default(null),
  model: z.string().nullable().default(null),
  effort: z.string().nullable().default(null),
});
export type WorkflowAgentExecutionModel = z.infer<typeof WorkflowAgentExecutionModelSchema>;

export const WorkflowAgentExecutionAgentSchema = z.object({
  id: z.string(),
  found: z.boolean(),
  name: z.string().nullable().default(null),
  role: z.string().nullable().default(null),
  color: z.string().nullable().default(null),
  model: WorkflowAgentExecutionModelSchema.nullable().default(null),
  effectiveModel: WorkflowAgentExecutionModelSchema.nullable().default(null),
  declaredTools: z.array(z.string()).default([]),
  nodeTools: z.array(z.string()).nullable().default(null),
  effectiveTools: z.array(z.string()).default([]),
  packs: z.array(z.string()).default([]),
  permissions: z.record(z.string(), z.string()).default({}),
});
export type WorkflowAgentExecutionAgent = z.infer<typeof WorkflowAgentExecutionAgentSchema>;

export const WorkflowAgentLlmCallSchema = z.object({
  index: z.number().int().nonnegative(),
  model: z.string().nullable().default(null),
  promptTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
  cacheReadTokens: z.number().int().nonnegative().default(0),
  cacheWriteTokens: z.number().int().nonnegative().default(0),
  reasoningTokens: z.number().int().nonnegative().default(0),
  durationMs: z.number().nullable().default(null),
  costUsd: z.number().nullable().default(null),
  finishReason: z.string().nullable().default(null),
  text: z.string().nullable().default(null),
  startedAt: z.string().nullable().default(null),
});
export type WorkflowAgentLlmCall = z.infer<typeof WorkflowAgentLlmCallSchema>;

export const WorkflowAgentToolCallSchema = z.object({
  toolCallId: z.string(),
  name: z.string(),
  status: z.enum(['requested', 'running', 'completed', 'failed', 'skipped']),
  input: z.unknown().optional(),
  output: z.unknown().optional(),
  error: z.string().nullable().default(null),
  sideEffect: z.string().nullable().default(null),
  durationMs: z.number().nullable().default(null),
  at: z.string().nullable().default(null),
});
export type WorkflowAgentToolCall = z.infer<typeof WorkflowAgentToolCallSchema>;

export const GetWorkflowAgentStepExecutionResponseSchema = z.object({
  runId: z.string().uuid(),
  pathKey: z.string(),
  attempt: z.number().int().positive(),
  agent: WorkflowAgentExecutionAgentSchema,
  usage: z.object({
    modelCalls: z.number().int().nonnegative().default(0),
    inputTokens: z.number().int().nonnegative().default(0),
    outputTokens: z.number().int().nonnegative().default(0),
    cacheReadTokens: z.number().int().nonnegative().default(0),
    cacheWriteTokens: z.number().int().nonnegative().default(0),
    costUsd: z.number().default(0),
  }),
  transcript: z.object({
    threadId: z.string().nullable().default(null),
    childRunId: z.string().nullable().default(null),
    status: z.string().nullable().default(null),
    userPrompt: z.string().nullable().default(null),
    finalText: z.string().nullable().default(null),
  }),
  llmCalls: z.array(WorkflowAgentLlmCallSchema).default([]),
  toolCalls: z.array(WorkflowAgentToolCallSchema).default([]),
});
export type GetWorkflowAgentStepExecutionResponse = z.infer<
  typeof GetWorkflowAgentStepExecutionResponseSchema
>;

export const WorkflowRunEventsQuerySchema = z.object({
  fromSeq: z.coerce.number().int().nonnegative().optional(),
  follow: z.enum(['true', 'false']).optional(),
});
export type WorkflowRunEventsQuery = z.infer<typeof WorkflowRunEventsQuerySchema>;

export const WorkflowRunSseFrameSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('snapshot'),
    run: WorkflowRunSchema,
    steps: z.array(WorkflowStepSchema),
    humanTasks: z.array(WorkflowHumanTaskSchema).default([]),
  }),
  z.object({
    kind: z.literal('event'),
    runId: z.string().uuid(),
    event: WorkflowEventSchema,
  }),
  z.object({
    kind: z.literal('resync'),
    runId: z.string().uuid(),
    latestSeq: z.number().int().nonnegative(),
    reason: z.enum(['gap', 'ahead', 'slow', 'dropped']),
  }),
  z.object({
    kind: z.literal('settled'),
    runId: z.string().uuid(),
    status: z.enum(['completed', 'failed', 'cancelled', 'timeout']),
    outcome: WorkflowOutcomeSchema,
    run: WorkflowRunSchema.optional(),
  }),
]);
export type WorkflowRunSseFrame = z.infer<typeof WorkflowRunSseFrameSchema>;
