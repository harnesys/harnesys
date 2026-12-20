import { z } from 'zod';
import { ActorRefSchema } from './actor.ts';
import { OrgIdSchema } from './org-machine.ts';
import { WorkflowPathKeySchema } from './workflows-common.ts';
import { WorkflowJsonSchemaSchema } from './workflows-json-schema.ts';
import { WorkflowRunStatusSchema } from './workflows-status.ts';
import { WorkflowHumanAssigneeSchema } from './workflows-steps.ts';

export const WorkflowHumanTaskKindSchema = z.enum(['approval', 'form', 'question']);
export type WorkflowHumanTaskKind = z.infer<typeof WorkflowHumanTaskKindSchema>;

export const WorkflowHumanTaskStatusSchema = z.enum([
  'pending',
  'answered',
  'expired',
  'cancelled',
]);
export type WorkflowHumanTaskStatus = z.infer<typeof WorkflowHumanTaskStatusSchema>;

export const WorkflowHumanTaskPayloadSchema = z.object({
  title: z.string().trim().min(1).max(200),
  prompt: z.string().max(20_000).optional(),
  options: z.array(z.string().trim().min(1).max(160)).min(1).max(50).optional(),
  allowAttachments: z.boolean().default(false),
});
export type WorkflowHumanTaskPayload = z.infer<typeof WorkflowHumanTaskPayloadSchema>;

export const WorkflowHumanTaskResponseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('approval'),
    decision: z.enum(['approved', 'denied']),
    note: z.string().trim().min(1).max(2000).optional(),
  }),
  z.object({
    kind: z.literal('form'),
    values: z.record(z.string(), z.unknown()),
  }),
  z.object({
    kind: z.literal('question'),
    answer: z.string().trim().min(1).max(8000),
  }),
]);
export type WorkflowHumanTaskResponse = z.infer<typeof WorkflowHumanTaskResponseSchema>;

export const WorkflowHumanTaskSchema = z.object({
  id: z.string().uuid(),
  orgId: OrgIdSchema,
  runId: z.string().uuid(),
  stepId: z.string().uuid(),
  pathKey: WorkflowPathKeySchema.nullable().optional(),
  kind: WorkflowHumanTaskKindSchema,
  schema: WorkflowJsonSchemaSchema.nullable().optional(),
  payload: WorkflowHumanTaskPayloadSchema,
  assignee: WorkflowHumanAssigneeSchema.nullable().optional(),
  status: WorkflowHumanTaskStatusSchema,
  response: WorkflowHumanTaskResponseSchema.nullable().optional(),
  respondedBy: ActorRefSchema.nullable().optional(),
  deadlineAt: z.string().min(1).nullable().optional(),
  createdAt: z.string().min(1),
  answeredAt: z.string().min(1).nullable().optional(),
  workflowId: z.string().uuid().optional(),
  workflowName: z.string().min(1).optional(),
  runStatus: WorkflowRunStatusSchema.optional(),
});
export type WorkflowHumanTask = z.infer<typeof WorkflowHumanTaskSchema>;

export const ListWorkflowHumanTasksQuerySchema = z.object({
  status: WorkflowHumanTaskStatusSchema.optional(),
  runId: z.string().uuid().optional(),
  workflowId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ListWorkflowHumanTasksQuery = z.infer<typeof ListWorkflowHumanTasksQuerySchema>;

export const ListWorkflowHumanTasksResponseSchema = z.object({
  items: z.array(WorkflowHumanTaskSchema),
});
export type ListWorkflowHumanTasksResponse = z.infer<typeof ListWorkflowHumanTasksResponseSchema>;

export const RespondWorkflowHumanTaskBodySchema = z.object({
  response: WorkflowHumanTaskResponseSchema,
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
});
export type RespondWorkflowHumanTaskBody = z.infer<typeof RespondWorkflowHumanTaskBodySchema>;

export const RespondWorkflowHumanTaskResponseSchema = z.object({
  task: WorkflowHumanTaskSchema,
});
export type RespondWorkflowHumanTaskResponse = z.infer<
  typeof RespondWorkflowHumanTaskResponseSchema
>;
