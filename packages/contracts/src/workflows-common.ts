import { z } from 'zod';
import { WorkspaceRefSchema } from './workspace-ref.ts';

/** Hard fan-out limit per foreach/parallel node (S8). */
export const WORKFLOW_FANOUT_MAX_ITEMS = 4096;
/** Hard agent-call limit per workflow run. */
export const WORKFLOW_MAX_AGENT_CALLS = 1000;
export const WORKFLOW_AGENT_CONCURRENCY_MIN = 1;
export const WORKFLOW_AGENT_CONCURRENCY_DEFAULT = 16;
export const WORKFLOW_AGENT_CONCURRENCY_MAX = 256;
export const WORKFLOW_SCHEMA_REPAIR_MAX_ATTEMPTS = 5;
export const WORKFLOW_STALL_RESTART_MAX_ATTEMPTS = 5;
export const WORKFLOW_RETRY_MAX_ATTEMPTS = 20;
export const WORKFLOW_WAIT_MAX_MS = 7 * 24 * 60 * 60 * 1000;
export const WORKFLOW_TIMEOUT_MAX_MS = 30 * 24 * 60 * 60 * 1000;
export const WORKFLOW_DEADLINE_MAX_MS = 30 * 24 * 60 * 60 * 1000;
export const WORKFLOW_SUBFLOW_MAX_DEPTH = 8;
export const WORKFLOW_MAX_NODES_PER_GRAPH = 1000;
export const WORKFLOW_MAX_PHASES = 50;
export const WORKFLOW_MAX_BRANCH_CASES = 32;
export const WORKFLOW_MAX_PARALLEL_BRANCHES = 64;
export const WORKFLOW_MAX_LOOP_ITERATIONS = 1000;
/** Hard limit of decision questions per decision node call (matches the decision API). */
export const WORKFLOW_DECISION_MAX_QUESTIONS = 16;
/** Hard limit of state images per decision node call. */
export const WORKFLOW_DECISION_MAX_IMAGES = 16;
/** Hard limit of choice options per choice question. */
export const WORKFLOW_DECISION_MAX_CHOICE_OPTIONS = 50;
/** Hard limit of score levels per score question. */
export const WORKFLOW_DECISION_MAX_SCORE_LEVELS = 50;
export const WORKFLOW_DECISION_MAX_INSTRUCTIONS_LENGTH = 4000;
export const WORKFLOW_DECISION_MAX_CRITERION_LENGTH = 2000;
export const WORKFLOW_DECISION_MAX_STATE_TEXT_LENGTH = 100_000;
export const WORKFLOW_DECISION_MAX_IMAGE_LENGTH = 2_000_000;
/** Hard limit of tool-call rounds per llm node call. */
export const WORKFLOW_LLM_MAX_TOOL_STEPS = 50;
/** Default number of tool-call rounds before an llm node stops calling tools. */
export const WORKFLOW_LLM_DEFAULT_TOOL_STEPS = 8;
export const WORKFLOW_DEFAULT_BACKOFF_MS = 0;
export const WORKFLOW_DEFAULT_BACKOFF_MULTIPLIER = 1;
export const WORKFLOW_MAX_BACKOFF_MS = 3_600_000;
export const WORKFLOW_SANDBOX_DEFAULT_TIMEOUT_MS = 5_000;
export const WORKFLOW_SANDBOX_DEFAULT_MEMORY_MB = 64;
export const WORKFLOW_SANDBOX_DEFAULT_MAX_BYTES = 1_048_576;

export const WorkflowLimitsSchema = z.object({
  fanoutMaxItems: z.number().int().positive(),
  maxAgentCalls: z.number().int().positive(),
  agentConcurrencyMin: z.number().int().positive(),
  agentConcurrencyDefault: z.number().int().positive(),
  agentConcurrencyMax: z.number().int().positive(),
  schemaRepairMaxAttempts: z.number().int().positive(),
  stallRestartMaxAttempts: z.number().int().positive(),
});
export type WorkflowLimits = z.infer<typeof WorkflowLimitsSchema>;

export const DEFAULT_WORKFLOW_LIMITS: WorkflowLimits = {
  fanoutMaxItems: WORKFLOW_FANOUT_MAX_ITEMS,
  maxAgentCalls: WORKFLOW_MAX_AGENT_CALLS,
  agentConcurrencyMin: WORKFLOW_AGENT_CONCURRENCY_MIN,
  agentConcurrencyDefault: WORKFLOW_AGENT_CONCURRENCY_DEFAULT,
  agentConcurrencyMax: WORKFLOW_AGENT_CONCURRENCY_MAX,
  schemaRepairMaxAttempts: WORKFLOW_SCHEMA_REPAIR_MAX_ATTEMPTS,
  stallRestartMaxAttempts: WORKFLOW_STALL_RESTART_MAX_ATTEMPTS,
};

export const WorkflowSlugSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'expected a lowercase slug (a-z, 0-9, -)');
export type WorkflowSlug = z.infer<typeof WorkflowSlugSchema>;

export const WorkflowNodeIdSchema = z
  .string()
  .trim()
  .regex(
    /^[a-z0-9][a-z0-9_-]{0,48}$/,
    'node ids must be lowercase slugs (a-z, 0-9, _ and -), 1-49 characters',
  );
export type WorkflowNodeId = z.infer<typeof WorkflowNodeIdSchema>;

export const WorkflowBranchCaseIdSchema = WorkflowNodeIdSchema;
export type WorkflowBranchCaseId = z.infer<typeof WorkflowBranchCaseIdSchema>;

export const WorkflowPhaseIdSchema = WorkflowNodeIdSchema;
export type WorkflowPhaseId = z.infer<typeof WorkflowPhaseIdSchema>;

export const WorkflowPathKeySchema = z.string().min(1).max(1024);
export type WorkflowPathKey = z.infer<typeof WorkflowPathKeySchema>;

export const WorkflowIdempotencyKeySchema = z.string().trim().min(1).max(200);
export type WorkflowIdempotencyKey = z.infer<typeof WorkflowIdempotencyKeySchema>;

export const WORKFLOW_FORBIDDEN_TOOL_NAMES: ReadonlySet<string> = new Set([
  'ask_user',
  'map',
  'wait',
  'workflow_list',
  'workflow_get',
  'workflow_create',
  'workflow_update',
  'workflow_validate',
  'workflow_publish',
  'workflow_archive',
  'workflow_run',
  'workflow_status',
  'workflow_events',
  'workflow_control',
  'workflow_step_retry',
  'workflow_templates_list',
  'workflow_template_instantiate',
  'workflow_export',
  'workflow_import',
]);

export function isForbiddenWorkflowToolName(name: string): boolean {
  return WORKFLOW_FORBIDDEN_TOOL_NAMES.has(name) || name.startsWith('workflow_');
}

export const WORKFLOW_NODE_TYPES = [
  'start',
  'end',
  'agent',
  'llm',
  'decision',
  'script',
  'transform',
  'http',
  'tool',
  'branch',
  'parallel',
  'foreach',
  'loop',
  'subflow',
  'human',
  'wait',
  'issueOp',
  'notify',
  'note',
  'fail',
] as const;
export type WorkflowNodeType = (typeof WORKFLOW_NODE_TYPES)[number];
export const WorkflowNodeTypeSchema = z.enum(WORKFLOW_NODE_TYPES);

export const WORKFLOW_STATIC_HANDLES = [
  'out',
  'error',
  'default',
  'done',
  'empty',
  'exhausted',
] as const;
export type WorkflowStaticHandle = (typeof WORKFLOW_STATIC_HANDLES)[number];
export const WorkflowStaticHandleSchema = z.enum(WORKFLOW_STATIC_HANDLES);
export const WORKFLOW_BRANCH_CASE_HANDLE_PATTERN = /^case:[a-z0-9][a-z0-9_-]{0,48}$/;
export const WorkflowHandleSchema = z.union([
  WorkflowStaticHandleSchema,
  z
    .string()
    .regex(WORKFLOW_BRANCH_CASE_HANDLE_PATTERN, 'branch handles use case:<caseId> and default'),
]);
export type WorkflowHandle = z.infer<typeof WorkflowHandleSchema>;

export const WorkflowOnErrorSchema = z.enum(['fail', 'error-edge']);
export type WorkflowOnError = z.infer<typeof WorkflowOnErrorSchema>;

export const WorkflowErrorModeSchema = z.enum(['fail-fast', 'collect-null', 'collect-errors']);
export type WorkflowErrorMode = z.infer<typeof WorkflowErrorModeSchema>;

export const WORKFLOW_WORKTREE_POLICIES = ['keep', 'cleanup-on-success'] as const;
export type WorkflowWorktreePolicy = (typeof WORKFLOW_WORKTREE_POLICIES)[number];
export const WorkflowWorktreePolicySchema = z.enum(WORKFLOW_WORKTREE_POLICIES);

export const WorkflowRetrySchema = z
  .object({
    maxAttempts: z.number().int().min(1).max(WORKFLOW_RETRY_MAX_ATTEMPTS).default(1),
    backoffMs: z
      .number()
      .int()
      .min(0)
      .max(WORKFLOW_MAX_BACKOFF_MS)
      .default(WORKFLOW_DEFAULT_BACKOFF_MS),
    backoffMultiplier: z.number().min(1).max(10).default(WORKFLOW_DEFAULT_BACKOFF_MULTIPLIER),
    maxBackoffMs: z.number().int().min(0).max(WORKFLOW_MAX_BACKOFF_MS).optional(),
    retryOn: z
      .array(z.enum(['failed', 'timeout', 'stalled', 'invalid-output']))
      .min(1)
      .optional(),
  })
  .strict();
export type WorkflowRetry = z.infer<typeof WorkflowRetrySchema>;

export const WorkflowWorkspaceRefSchema = z.union([
  WorkspaceRefSchema,
  z.object({ kind: z.literal('issue') }).strict(),
  z.object({ kind: z.literal('worktree-per-item') }).strict(),
]);
export type WorkflowWorkspaceRef = z.infer<typeof WorkflowWorkspaceRefSchema>;

export const WorkflowSandboxLimitsSchema = z
  .object({
    timeoutMs: z.number().int().min(1).max(60_000).default(WORKFLOW_SANDBOX_DEFAULT_TIMEOUT_MS),
    memoryMb: z.number().int().min(1).max(512).default(WORKFLOW_SANDBOX_DEFAULT_MEMORY_MB),
    maxInputBytes: z
      .number()
      .int()
      .min(1)
      .max(16_777_216)
      .default(WORKFLOW_SANDBOX_DEFAULT_MAX_BYTES),
    maxOutputBytes: z
      .number()
      .int()
      .min(1)
      .max(16_777_216)
      .default(WORKFLOW_SANDBOX_DEFAULT_MAX_BYTES),
  })
  .strict();
export type WorkflowSandboxLimits = z.infer<typeof WorkflowSandboxLimitsSchema>;

export const WorkflowBudgetSchema = z
  .object({
    maxAgentCalls: z.number().int().min(1).max(WORKFLOW_MAX_AGENT_CALLS).optional(),
    maxSteps: z.number().int().min(1).max(1_000_000).optional(),
    maxTokens: z.number().int().min(1).optional(),
    maxCostUsd: z.number().finite().nonnegative().optional(),
    deadlineMs: z.number().int().min(1).max(WORKFLOW_DEADLINE_MAX_MS).optional(),
    onExhaustion: z.enum(['ask', 'error', 'close']).default('error'),
  })
  .strict();
export type WorkflowBudget = z.infer<typeof WorkflowBudgetSchema>;

export const WorkflowWorktreeResultSchema = z.object({
  sourceId: z.string().min(1),
  worktreeId: z.string().uuid(),
  branch: z.string().min(1),
  path: z.string().min(1),
  policy: WorkflowWorktreePolicySchema,
  warning: z.string().min(1).optional(),
});
export type WorkflowWorktreeResult = z.infer<typeof WorkflowWorktreeResultSchema>;
