import { z } from 'zod';
import type { ActorRef } from './actor.ts';
import {
  CreateIssueBodySchema,
  IssueAttachmentPublicSchema,
  IssueCommentPublicSchema,
  IssueDependencyPublicSchema,
  IssuePublicSchema,
  UpdateIssueBodySchema,
  UpdateIssueStatusBodySchema,
  UpdateIssueStatusResponseSchema,
} from './issues.ts';
import { WORKFLOW_FANOUT_MAX_ITEMS, WORKFLOW_WAIT_MAX_MS } from './workflows-common.ts';
import { WorkflowNotifyTargetSchema } from './workflows-steps.ts';

export interface WorkflowIssueOpContext {
  orgId: string;
  runId: string;
  stepPathKey: string;
  idempotencyKey: string;
  initiator: ActorRef | null;
}

export const WorkflowIssueCreateInputSchema = CreateIssueBodySchema.extend({
  boardId: z.string().uuid().optional(),
});
export type WorkflowIssueCreateInput = z.infer<typeof WorkflowIssueCreateInputSchema>;

export const WorkflowIssueCreateOutputSchema = z.object({ issue: IssuePublicSchema });
export type WorkflowIssueCreateOutput = z.infer<typeof WorkflowIssueCreateOutputSchema>;

export const WorkflowIssueCreateManyItemSchema = WorkflowIssueCreateInputSchema;
export const WorkflowIssueCreateManyInputSchema = z.object({
  items: z.array(WorkflowIssueCreateManyItemSchema).min(1).max(200),
});
export type WorkflowIssueCreateManyInput = z.infer<typeof WorkflowIssueCreateManyInputSchema>;

export const WorkflowIssueCreateManyOutputSchema = z.object({
  issues: z.array(IssuePublicSchema),
});
export type WorkflowIssueCreateManyOutput = z.infer<typeof WorkflowIssueCreateManyOutputSchema>;

export const WorkflowIssueGetInputSchema = z.object({ issueId: z.string().uuid() });
export type WorkflowIssueGetInput = z.infer<typeof WorkflowIssueGetInputSchema>;

export const WorkflowIssueGetOutputSchema = z.object({
  issue: IssuePublicSchema,
  comments: z.array(IssueCommentPublicSchema).default([]),
  dependencies: z.array(IssueDependencyPublicSchema).default([]),
  dependents: z.array(IssueDependencyPublicSchema).default([]),
});
export type WorkflowIssueGetOutput = z.infer<typeof WorkflowIssueGetOutputSchema>;

export const WorkflowIssueUpdateInputSchema = UpdateIssueBodySchema.extend({
  issueId: z.string().uuid(),
});
export type WorkflowIssueUpdateInput = z.infer<typeof WorkflowIssueUpdateInputSchema>;

export const WorkflowIssueUpdateOutputSchema = z.object({ issue: IssuePublicSchema });
export type WorkflowIssueUpdateOutput = z.infer<typeof WorkflowIssueUpdateOutputSchema>;

export const WorkflowIssueMoveInputSchema = UpdateIssueStatusBodySchema.extend({
  issueId: z.string().uuid(),
});
export type WorkflowIssueMoveInput = z.infer<typeof WorkflowIssueMoveInputSchema>;

export const WorkflowIssueMoveOutputSchema = UpdateIssueStatusResponseSchema;
export type WorkflowIssueMoveOutput = z.infer<typeof WorkflowIssueMoveOutputSchema>;

export const WorkflowIssueAssignInputSchema = z.object({
  issueId: z.string().uuid(),
  assigneeActorId: z.string().min(1).nullable().optional(),
  assigneeAgentId: z.string().uuid().nullable().optional(),
});
export type WorkflowIssueAssignInput = z.infer<typeof WorkflowIssueAssignInputSchema>;

export const WorkflowIssueAssignOutputSchema = z.object({ issue: IssuePublicSchema });
export type WorkflowIssueAssignOutput = z.infer<typeof WorkflowIssueAssignOutputSchema>;

export const WorkflowIssueCommentInputSchema = z.object({
  issueId: z.string().uuid(),
  body: z.string().trim().min(1).max(20_000),
});
export type WorkflowIssueCommentInput = z.infer<typeof WorkflowIssueCommentInputSchema>;

export const WorkflowIssueCommentOutputSchema = z.object({
  comment: IssueCommentPublicSchema,
});
export type WorkflowIssueCommentOutput = z.infer<typeof WorkflowIssueCommentOutputSchema>;

export const WorkflowIssueAttachInputSchema = z.union([
  z.object({
    issueId: z.string().uuid(),
    sourceId: z.string().min(1),
    sourcePath: z.string().min(1),
    name: z.string().trim().optional(),
  }),
  z.object({
    issueId: z.string().uuid(),
    sourceRoot: z.string().min(1),
    filePath: z.string().min(1),
    name: z.string().trim().optional(),
  }),
]);
export type WorkflowIssueAttachInput = z.infer<typeof WorkflowIssueAttachInputSchema>;

export const WorkflowIssueAttachOutputSchema = z.object({
  attachment: IssueAttachmentPublicSchema,
});
export type WorkflowIssueAttachOutput = z.infer<typeof WorkflowIssueAttachOutputSchema>;

export const WORKFLOW_ISSUE_WAIT_MODES = ['all', 'any'] as const;
export type WorkflowIssueWaitMode = (typeof WORKFLOW_ISSUE_WAIT_MODES)[number];
export const WORKFLOW_ISSUE_WAIT_MODES_SCHEMA = z.enum(WORKFLOW_ISSUE_WAIT_MODES);

const WorkflowIssueWaitFields = {
  mode: WORKFLOW_ISSUE_WAIT_MODES_SCHEMA.default('all'),
  until: z.enum(['closed', 'finished']).default('closed'),
  timeoutMs: z.number().int().min(1).max(WORKFLOW_WAIT_MAX_MS).optional(),
};

export const WorkflowIssueWaitInputSchema = z.union([
  z
    .object({
      issueId: z.string().uuid(),
      ...WorkflowIssueWaitFields,
    })
    .strict(),
  z
    .object({
      issueIds: z.array(z.string().uuid()).min(1).max(WORKFLOW_FANOUT_MAX_ITEMS),
      ...WorkflowIssueWaitFields,
    })
    .strict(),
]);
export type WorkflowIssueWaitInput = z.infer<typeof WorkflowIssueWaitInputSchema>;

export function workflowIssueWaitIdsOf(input: WorkflowIssueWaitInput): string[] {
  return 'issueIds' in input ? input.issueIds : [input.issueId];
}

export const WorkflowIssueWaitOutcomeSchema = z.enum(['all-settled', 'any-settled', 'timeout']);
export type WorkflowIssueWaitOutcome = z.infer<typeof WorkflowIssueWaitOutcomeSchema>;

export const WorkflowIssueWaitOutputSchema = z.object({
  settled: z.boolean(),
  reason: WorkflowIssueWaitOutcomeSchema,
  issues: z.array(IssuePublicSchema),
});
export type WorkflowIssueWaitOutput = z.infer<typeof WorkflowIssueWaitOutputSchema>;

export type WorkflowIssueWaitPollResult =
  | { status: 'pending' }
  | { status: 'ready'; output: WorkflowIssueWaitOutput };

export const WorkflowIssueNotifyInputSchema = z.object({
  issueId: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(200),
  text: z.string().min(1).max(4000),
  targets: z.array(WorkflowNotifyTargetSchema).min(1).max(50),
});
export type WorkflowIssueNotifyInput = z.infer<typeof WorkflowIssueNotifyInputSchema>;

export const WorkflowIssueNotifyOutputSchema = z.object({
  notificationIds: z.array(z.string().uuid()).default([]),
});
export type WorkflowIssueNotifyOutput = z.infer<typeof WorkflowIssueNotifyOutputSchema>;

/** Typed port for `issueOp` workflow steps; the server implementation is the single issue writer. */
export interface WorkflowIssueOperations {
  create(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueCreateInput,
  ): Promise<WorkflowIssueCreateOutput>;
  createMany(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueCreateManyInput,
  ): Promise<WorkflowIssueCreateManyOutput>;
  get(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueGetInput,
  ): Promise<WorkflowIssueGetOutput>;
  update(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueUpdateInput,
  ): Promise<WorkflowIssueUpdateOutput>;
  move(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueMoveInput,
  ): Promise<WorkflowIssueMoveOutput>;
  comment(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueCommentInput,
  ): Promise<WorkflowIssueCommentOutput>;
  attach(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueAttachInput,
  ): Promise<WorkflowIssueAttachOutput>;
  assign(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueAssignInput,
  ): Promise<WorkflowIssueAssignOutput>;
  wait(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueWaitInput,
  ): Promise<WorkflowIssueWaitOutput>;
  pollWait(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueWaitInput,
    deadlineMs: number | null,
  ): Promise<WorkflowIssueWaitPollResult>;
  notify(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueNotifyInput,
  ): Promise<WorkflowIssueNotifyOutput>;
}

export const WORKFLOW_ISSUE_OP_KIND_LIST = [
  'create',
  'createMany',
  'get',
  'update',
  'move',
  'comment',
  'attach',
  'assign',
  'wait',
  'notify',
] as const;

export const WORKFLOW_ISSUE_OP_INPUT_SCHEMAS = {
  create: WorkflowIssueCreateInputSchema,
  createMany: WorkflowIssueCreateManyInputSchema,
  get: WorkflowIssueGetInputSchema,
  update: WorkflowIssueUpdateInputSchema,
  move: WorkflowIssueMoveInputSchema,
  comment: WorkflowIssueCommentInputSchema,
  attach: WorkflowIssueAttachInputSchema,
  assign: WorkflowIssueAssignInputSchema,
  wait: WorkflowIssueWaitInputSchema,
  notify: WorkflowIssueNotifyInputSchema,
} as const;

export interface WorkflowIssueOpOutputMap {
  create: WorkflowIssueCreateOutput;
  createMany: WorkflowIssueCreateManyOutput;
  get: WorkflowIssueGetOutput;
  update: WorkflowIssueUpdateOutput;
  move: WorkflowIssueMoveOutput;
  comment: WorkflowIssueCommentOutput;
  attach: WorkflowIssueAttachOutput;
  assign: WorkflowIssueAssignOutput;
  wait: WorkflowIssueWaitOutput;
  notify: WorkflowIssueNotifyOutput;
}
