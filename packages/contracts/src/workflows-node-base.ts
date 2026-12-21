import { z } from 'zod';
import {
  WORKFLOW_TIMEOUT_MAX_MS,
  WorkflowNodeIdSchema,
  WorkflowOnErrorSchema,
  WorkflowPhaseIdSchema,
  WorkflowRetrySchema,
  WorkflowWorktreePolicySchema,
} from './workflows-common.ts';

export const WorkflowNodeBaseShape = {
  id: WorkflowNodeIdSchema,
  phase: WorkflowPhaseIdSchema.optional(),
  label: z.string().trim().min(1).max(160).optional(),
  retry: WorkflowRetrySchema.optional(),
  timeoutMs: z.number().int().min(1).max(WORKFLOW_TIMEOUT_MAX_MS).optional(),
  onError: WorkflowOnErrorSchema.optional(),
  worktreePolicy: WorkflowWorktreePolicySchema.optional(),
};
