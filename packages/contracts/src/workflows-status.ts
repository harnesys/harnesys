import { z } from 'zod';
import {
  WorkflowNodeIdSchema,
  WorkflowPathKeySchema,
  WorkflowSlugSchema,
} from './workflows-common.ts';

export const WORKFLOW_OUTCOMES = ['completed', 'failed', 'cancelled', 'timeout'] as const;
export type WorkflowOutcome = (typeof WORKFLOW_OUTCOMES)[number];
export const WorkflowOutcomeSchema = z.enum(WORKFLOW_OUTCOMES);

export const WORKFLOW_RUN_STATUSES = [
  'queued',
  'running',
  'waiting',
  'waiting_capacity',
  'paused',
  'completed',
  'failed',
  'cancelled',
  'timeout',
] as const;
export type WorkflowRunStatus = (typeof WORKFLOW_RUN_STATUSES)[number];
export const WorkflowRunStatusSchema = z.enum(WORKFLOW_RUN_STATUSES);

/** Terminal states that produce a board `workflow_settled` outcome; waiting states are not outcomes. */
export function workflowOutcomeOfRunStatus(status: WorkflowRunStatus): WorkflowOutcome | null {
  switch (status) {
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'cancelled':
      return 'cancelled';
    case 'timeout':
      return 'timeout';
    default:
      return null;
  }
}

export function isTerminalWorkflowRunStatus(status: WorkflowRunStatus): boolean {
  return workflowOutcomeOfRunStatus(status) !== null;
}

export const WORKFLOW_STEP_STATUSES = [
  'queued',
  'running',
  'waiting',
  'waiting_capacity',
  'ok',
  'failed',
  'skipped',
  'cancelled',
  'indeterminate',
] as const;
export type WorkflowStepStatus = (typeof WORKFLOW_STEP_STATUSES)[number];
export const WorkflowStepStatusSchema = z.enum(WORKFLOW_STEP_STATUSES);

export const WORKFLOW_ATTEMPT_STATUSES = [
  'running',
  'ok',
  'failed',
  'cancelled',
  'timeout',
  'stalled',
  'indeterminate',
] as const;
export type WorkflowAttemptStatus = (typeof WORKFLOW_ATTEMPT_STATUSES)[number];
export const WorkflowAttemptStatusSchema = z.enum(WORKFLOW_ATTEMPT_STATUSES);

export const WORKFLOW_STALL_REASONS = ['stalled', 'lost_reply', 'abandoned'] as const;
export type WorkflowStallReason = (typeof WORKFLOW_STALL_REASONS)[number];
export const WorkflowStallReasonSchema = z.enum(WORKFLOW_STALL_REASONS);

export const WORKFLOW_STOP_REASONS = [
  'user-stop',
  'user-cancel',
  'deadline',
  'budget-exhausted',
  'step-error',
  'subflow-error',
  'parent-cancelled',
  'capacity-timeout',
  'issue-inactive',
  'policy-denied',
  'amendment-conflict',
] as const;
export type WorkflowStopReason = (typeof WORKFLOW_STOP_REASONS)[number];
export const WorkflowStopReasonSchema = z.enum(WORKFLOW_STOP_REASONS);

export const WORKFLOW_ERROR_CODES = [
  'workspace_unavailable',
  'cwd_not_found',
  'cwd_outside_workspace',
  'agent_failed',
  'agent_not_found',
  'agent_stalled',
  'agent_invalid_output',
  'permission_denied',
  'schema_repair_exhausted',
  'script_failed',
  'script_timeout',
  'vault_secret_missing',
  'transform_failed',
  'transform_timeout',
  'expression_compile_failed',
  'expression_evaluation_failed',
  'step_not_executed',
  'decision_failed',
  'decision_timeout',
  'llm_failed',
  'llm_timeout',
  'llm_invalid_output',
  'llm_truncated',
  'branch_no_match',
  'subflow_failed',
  'subflow_depth_exceeded',
  'human_timeout',
  'wait_timeout',
  'issue_op_failed',
  'notify_failed',
  'http_failed',
  'http_timeout',
  'http_invalid_output',
  'tool_failed',
  'tool_timeout',
  'tool_invalid_output',
  'indeterminate',
  'foreach_items_not_array',
  'duplicate_item_key',
  'limit_max_items',
  'limit_max_agent_calls',
  'limit_max_concurrent_agents',
  'budget_max_cost',
  'budget_max_tokens',
  'budget_max_steps',
  'deadline_exceeded',
  'capacity_unavailable',
  'cancelled',
  'workflow_not_found',
  'version_not_published',
  'policy_denied',
  'internal_error',
] as const;
export type WorkflowErrorCode = (typeof WORKFLOW_ERROR_CODES)[number];
export const WorkflowErrorCodeSchema = z.enum(WORKFLOW_ERROR_CODES);

export const WorkflowRunErrorCodeSchema = z
  .union([WorkflowErrorCodeSchema, WorkflowSlugSchema])
  .describe('Workflow error code or custom fail-node slug');
export type WorkflowRunErrorCode = z.infer<typeof WorkflowRunErrorCodeSchema>;

export const WORKFLOW_RUN_ORIGINS = [
  'ui',
  'thread',
  'issue',
  'board_rule',
  'schedule',
  'webhook',
  'event',
  'api',
  'subflow',
] as const;
export type WorkflowRunOrigin = (typeof WORKFLOW_RUN_ORIGINS)[number];
export const WorkflowRunOriginSchema = z.enum(WORKFLOW_RUN_ORIGINS);

export const WorkflowRunOriginRefSchema = z.object({
  threadId: z.string().uuid().optional(),
  agentId: z.string().uuid().optional(),
  messageId: z.string().min(1).optional(),
  issueId: z.string().uuid().optional(),
  boardId: z.string().uuid().optional(),
  ruleId: z.string().uuid().optional(),
  step: z.string().min(1).optional(),
  triggerKind: z.string().min(1).optional(),
  fireId: z.string().min(1).optional(),
  scheduleId: z.string().min(1).optional(),
  webhookId: z.string().min(1).optional(),
  parentRunId: z.string().uuid().optional(),
  parentStepPath: WorkflowPathKeySchema.optional(),
});
export type WorkflowRunOriginRef = z.infer<typeof WorkflowRunOriginRefSchema>;

export const WorkflowRunErrorSchema = z.object({
  code: WorkflowRunErrorCodeSchema,
  message: z.string().min(1),
  nodeId: WorkflowNodeIdSchema.optional(),
  pathKey: WorkflowPathKeySchema.optional(),
  details: z.unknown().optional(),
});
export type WorkflowRunError = z.infer<typeof WorkflowRunErrorSchema>;
