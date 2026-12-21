import { z } from 'zod';
import { WorkflowPathKeySchema } from './workflows-common.ts';
import { WorkflowHumanTaskKindSchema } from './workflows-human.ts';
import {
  WorkflowOutcomeSchema,
  WorkflowRunErrorCodeSchema,
  WorkflowRunOriginSchema,
  WorkflowStopReasonSchema,
} from './workflows-status.ts';

export const WORKFLOW_PLATFORM_EVENT_RUN_STARTED = 'platform:workflows:run-started';
export const WORKFLOW_PLATFORM_EVENT_RUN_SETTLED = 'platform:workflows:run-settled';
export const WORKFLOW_PLATFORM_EVENT_HUMAN_REQUESTED = 'platform:workflows:human-requested';
export const WORKFLOW_PLATFORM_EVENT_HUMAN_RESPONDED = 'platform:workflows:human-responded';

export const WORKFLOW_PLATFORM_EVENTS = [
  WORKFLOW_PLATFORM_EVENT_RUN_STARTED,
  WORKFLOW_PLATFORM_EVENT_RUN_SETTLED,
  WORKFLOW_PLATFORM_EVENT_HUMAN_REQUESTED,
  WORKFLOW_PLATFORM_EVENT_HUMAN_RESPONDED,
] as const;
export type WorkflowPlatformEventName = (typeof WORKFLOW_PLATFORM_EVENTS)[number];
export const WorkflowPlatformEventNameSchema = z.enum(WORKFLOW_PLATFORM_EVENTS);

export const WorkflowRunStartedPayloadSchema = z.object({
  runId: z.string().uuid(),
  workflowId: z.string().uuid(),
  versionId: z.string().uuid(),
  workflowName: z.string().min(1).optional(),
  origin: WorkflowRunOriginSchema,
  startedAt: z.string().min(1),
});
export type WorkflowRunStartedPayload = z.infer<typeof WorkflowRunStartedPayloadSchema>;

export const WorkflowTerminalRunStatusSchema = z.enum([
  'completed',
  'failed',
  'cancelled',
  'timeout',
]);
export type WorkflowTerminalRunStatus = z.infer<typeof WorkflowTerminalRunStatusSchema>;

export const WorkflowRunSettledPayloadSchema = z.object({
  runId: z.string().uuid(),
  workflowId: z.string().uuid(),
  versionId: z.string().uuid(),
  status: WorkflowTerminalRunStatusSchema,
  outcome: WorkflowOutcomeSchema,
  verdict: z.string().nullable().optional(),
  stopReason: WorkflowStopReasonSchema.nullable().optional(),
  errorCode: WorkflowRunErrorCodeSchema.nullable().optional(),
  parentRunId: z.string().uuid().nullable().optional(),
  parentStepPath: WorkflowPathKeySchema.nullable().optional(),
  settledAt: z.string().min(1),
});
export type WorkflowRunSettledPayload = z.infer<typeof WorkflowRunSettledPayloadSchema>;

export const WorkflowHumanRequestedPayloadSchema = z.object({
  runId: z.string().uuid(),
  workflowId: z.string().uuid(),
  taskId: z.string().uuid(),
  stepId: z.string().uuid(),
  pathKey: WorkflowPathKeySchema.optional(),
  kind: WorkflowHumanTaskKindSchema,
  deadlineAt: z.string().min(1).nullable().optional(),
  createdAt: z.string().min(1),
});
export type WorkflowHumanRequestedPayload = z.infer<typeof WorkflowHumanRequestedPayloadSchema>;

export const WorkflowHumanRespondedPayloadSchema = z.object({
  runId: z.string().uuid(),
  workflowId: z.string().uuid(),
  taskId: z.string().uuid(),
  kind: WorkflowHumanTaskKindSchema,
  actorId: z.string().nullable().optional(),
  answeredAt: z.string().min(1),
});
export type WorkflowHumanRespondedPayload = z.infer<typeof WorkflowHumanRespondedPayloadSchema>;
