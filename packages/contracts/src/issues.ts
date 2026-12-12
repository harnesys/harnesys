import { z } from 'zod';
import { ActorRefSchema, AssigneeKindSchema } from './actor.ts';
import {
  BoardRuleSchema,
  BoardStatusSchema,
  BoardTemplateKeySchema,
  RuleTraceSchema,
} from './boards.ts';
import { HexColorSchema } from './entity-colors.ts';
import { IssueDispatchStateSchema } from './issue-assignment.ts';
import * as issueFields from './issue-fields.ts';
import {
  IssueBoardMaxRunsPerStatusSchema,
  IssueFireSuppressionSchema,
  IssueFireTrailEntrySchema,
  IssueLastRunSchema,
  IssueNextSchema,
  IssueReasonSchema,
  IssueWorktreeRefSchema,
} from './issue-reliability.ts';

export { ExecutionProfileIdSchema } from './execution-profile.ts';
export type { IssuePriority, IssueType } from './issue-fields.ts';
export { IssuePrioritySchema, IssueTypeSchema } from './issue-fields.ts';
export * from './issue-reliability.ts';

export const IssueAttachmentKindSchema = z.enum(['file', 'source']);
export type IssueAttachmentKind = z.infer<typeof IssueAttachmentKindSchema>;

export const IssueBoardStatusSchema = z.enum(['active', 'archived']);
export type IssueBoardStatus = z.infer<typeof IssueBoardStatusSchema>;

export const IssueDependencyTypeSchema = z.enum(['blocks', 'relates', 'duplicate']);
export type IssueDependencyType = z.infer<typeof IssueDependencyTypeSchema>;

export const IssueCommentAuthorTypeSchema = z.enum(['human', 'agent']);
export type IssueCommentAuthorType = z.infer<typeof IssueCommentAuthorTypeSchema>;

export const IssueBoardStatusPublicSchema = BoardStatusSchema.extend({
  attempts: z.number().int().nonnegative().optional(),
});
export type IssueBoardStatusPublic = z.infer<typeof IssueBoardStatusPublicSchema>;

export const IssueBoardPublicSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  description: z.string(),
  color: z.string(),
  icon: z.string(),
  departmentId: z.string().nullable(),
  status: IssueBoardStatusSchema,
  archivedAt: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  statuses: z.array(IssueBoardStatusPublicSchema),
  rules: z.array(BoardRuleSchema),
  maxRunsPerStatus: IssueBoardMaxRunsPerStatusSchema,
});
export type IssueBoardPublic = z.infer<typeof IssueBoardPublicSchema>;

export const IssuePublicSchema = z.object({
  id: z.string().uuid(),
  boardId: z.string().uuid(),
  title: z.string().min(1),
  description: z.string(),
  statusKey: z.string().min(1),
  priority: issueFields.IssuePrioritySchema,
  type: issueFields.IssueTypeSchema,
  assigneeActorId: z.string().nullable(),
  assigneeKind: AssigneeKindSchema,
  assignee: ActorRefSchema.nullable(),
  assignedBy: ActorRefSchema.nullable(),
  assignedAt: z.string().min(1).nullable(),
  createdBy: ActorRefSchema.nullable(),
  dispatch: IssueDispatchStateSchema,
  labels: z.array(z.string().uuid()),
  parentIssueId: z.string().uuid().nullable(),
  startDate: z.string().nullable(),
  dueDate: z.string().nullable(),
  closedAt: z.string().nullable(),
  fireTrail: z.array(IssueFireTrailEntrySchema),
  blockedReason: z.string().nullable(),
  retryAt: z.string().nullable(),
  sourceId: z.string().uuid().nullable(),
  workspaceSubpath: z.string().min(1).nullable(),
  branch: z.string().trim().min(1).nullable(),
  worktreeOnStatus: z.string().nullable(),
  archivedAt: z.string().nullable(),
  worktree: IssueWorktreeRefSchema.nullable().default(null),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  statusEnteredAt: z.string().min(1).nullable().optional(),
  clientKey: z.string().trim().min(1).max(128).nullable().optional(),
  inStatusSince: z.string().min(1).nullable().optional(),
  reason: IssueReasonSchema.nullable().optional(),
  next: IssueNextSchema.optional(),
  attemptsByStatus: z.record(z.string(), z.number().int().nonnegative()).optional(),
  attemptsByAssignee: z.record(z.string(), z.number().int().nonnegative()).optional(),
  lastRun: IssueLastRunSchema.nullable().optional(),
});
export type IssuePublic = z.infer<typeof IssuePublicSchema>;

export const IssueNudgeOutcomeSchema = z.enum(['fired', 'thread-busy', 'waiting', 'failed']);
export type IssueNudgeOutcome = z.infer<typeof IssueNudgeOutcomeSchema>;

export const IssueNudgeResponseSchema = z.object({
  issue: IssuePublicSchema,
  outcome: IssueNudgeOutcomeSchema,
  retryAt: z.string().min(1).nullable(),
  message: z.string().min(1).nullable(),
});
export type IssueNudgeResponse = z.infer<typeof IssueNudgeResponseSchema>;

export const IssueCommentPublicSchema = z.object({
  id: z.string().uuid(),
  issueId: z.string().uuid(),
  authorType: IssueCommentAuthorTypeSchema,
  authorAgentId: z.string().uuid().nullable(),
  author: ActorRefSchema.nullable(),
  body: z.string(),
  createdAt: z.string().min(1),
});
export type IssueCommentPublic = z.infer<typeof IssueCommentPublicSchema>;

export const IssueDependencyPublicSchema = z.object({
  issueId: z.string().uuid(),
  dependsOnIssueId: z.string().uuid(),
  type: IssueDependencyTypeSchema,
  createdAt: z.string().min(1),
});
export type IssueDependencyPublic = z.infer<typeof IssueDependencyPublicSchema>;

export const IssueAttachmentPublicSchema = z.object({
  id: z.string().uuid(),
  issueId: z.string().uuid(),
  kind: IssueAttachmentKindSchema,
  name: z.string(),
  mediaType: z.string(),
  kindMedia: z.enum(['image', 'audio', 'video', 'file']),
  sizeBytes: z.number().int().min(0),
  path: z.string().nullable(),
  sourceId: z.string().nullable(),
  sourcePath: z.string().nullable(),
  createdAt: z.string().min(1),
});
export type IssueAttachmentPublic = z.infer<typeof IssueAttachmentPublicSchema>;

export const IssueLabelPublicSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1),
  color: z.string(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type IssueLabelPublic = z.infer<typeof IssueLabelPublicSchema>;

export const CreateIssueBoardBodySchema = z
  .object({
    name: z.string().trim().min(1),
    description: z.string().trim().optional(),
    color: z.string().trim().optional(),
    icon: z.string().trim().optional(),
    template: BoardTemplateKeySchema.optional(),
    statuses: z.array(BoardStatusSchema).min(2).optional(),
    departmentId: z.string().uuid().nullable().optional(),
    maxRunsPerStatus: IssueBoardMaxRunsPerStatusSchema.optional(),
  })
  .refine((body) => (body.template === undefined) !== (body.statuses === undefined), {
    message: 'provide either template or statuses',
    path: ['template'],
  });
export type CreateIssueBoardBody = z.infer<typeof CreateIssueBoardBodySchema>;

export const UpdateIssueBoardBodySchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().optional(),
  color: z.string().trim().optional(),
  icon: z.string().trim().optional(),
  departmentId: z.string().uuid().nullable().optional(),
  maxRunsPerStatus: IssueBoardMaxRunsPerStatusSchema.optional(),
});
export type UpdateIssueBoardBody = z.infer<typeof UpdateIssueBoardBodySchema>;

export const CreateIssueBodySchema = z.object({
  boardId: z.string().uuid(),
  title: z.string().trim().min(1),
  description: z.string().trim().optional(),
  statusKey: z.string().min(1).optional(),
  priority: issueFields.IssuePrioritySchema.optional(),
  type: issueFields.IssueTypeSchema.optional(),
  labels: z.array(z.string().uuid()).optional(),
  assigneeActorId: z.string().min(1).nullable().optional(),
  assigneeAgentId: z.string().uuid().nullable().optional(),
  parentIssueId: z.string().uuid().optional(),
  startDate: issueFields.IssueStartDateSchema.nullable().optional(),
  dueDate: issueFields.IssueDueDateSchema.nullable().optional(),
  dependencies: z
    .array(
      z.object({
        dependsOnIssueId: z.string().uuid(),
        type: IssueDependencyTypeSchema.optional(),
      }),
    )
    .optional(),
  sourceId: z.string().uuid().optional(),
  workspaceSubpath: z.string().trim().min(1).optional(),
  branch: z.string().trim().min(1).optional(),
  worktreeOnStatus: z.string().trim().min(1).optional(),
  clientKey: z.string().trim().min(1).max(128).optional(),
  deferRules: z.boolean().optional(),
});
export type CreateIssueBody = z.infer<typeof CreateIssueBodySchema>;

export const CommitIssueBodySchema = z.object({
  statusKey: z.string().min(1).optional(),
});
export type CommitIssueBody = z.infer<typeof CommitIssueBodySchema>;

export const UpdateIssueBodySchema = z.object({
  boardId: z.string().uuid().optional(),
  title: z.string().trim().min(1).optional(),
  description: z.string().trim().optional(),
  priority: issueFields.IssuePrioritySchema.optional(),
  type: issueFields.IssueTypeSchema.optional(),
  labels: z.array(z.string().uuid()).optional(),
  assigneeActorId: z.string().min(1).nullable().optional(),
  assigneeAgentId: z.string().uuid().nullable().optional(),
  parentIssueId: z.string().uuid().nullable().optional(),
  startDate: issueFields.IssueStartDateSchema.nullable().optional(),
  dueDate: issueFields.IssueDueDateSchema.nullable().optional(),
  sourceId: z.string().uuid().nullable().optional(),
  workspaceSubpath: z.string().trim().min(1).nullable().optional(),
  branch: z.string().trim().min(1).nullable().optional(),
  worktreeOnStatus: z.string().trim().min(1).nullable().optional(),
});
export type UpdateIssueBody = z.infer<typeof UpdateIssueBodySchema>;

export const UpdateIssueStatusBodySchema = z.object({
  statusKey: z.string().min(1),
  assigneeActorId: z.string().min(1).nullable().optional(),
  assigneeAgentId: z.string().uuid().nullable().optional(),
});
export type UpdateIssueStatusBody = z.infer<typeof UpdateIssueStatusBodySchema>;

export const UpdateIssueStatusResponseSchema = IssuePublicSchema.extend({
  fireSuppressed: IssueFireSuppressionSchema.optional(),
  ruleTrace: RuleTraceSchema,
});
export type UpdateIssueStatusResponse = z.infer<typeof UpdateIssueStatusResponseSchema>;

export const AddIssueCommentBodySchema = z.object({
  body: z.string().trim().min(1),
});
export type AddIssueCommentBody = z.infer<typeof AddIssueCommentBodySchema>;

export const AddIssueDependencyBodySchema = z.object({
  dependsOnIssueId: z.string().uuid(),
  type: IssueDependencyTypeSchema.optional(),
});
export type AddIssueDependencyBody = z.infer<typeof AddIssueDependencyBodySchema>;

export const AddIssueSourceAttachmentBodySchema = z.union([
  z.object({
    sourceId: z.string().min(1),
    sourcePath: z.string().min(1),
    name: z.string().trim().optional(),
  }),
  z.object({
    sourceRoot: z.string().min(1),
    filePath: z.string().min(1),
    name: z.string().trim().optional(),
  }),
]);
export type AddIssueSourceAttachmentBody = z.infer<typeof AddIssueSourceAttachmentBodySchema>;

export const LabelColorSchema = HexColorSchema;

export const CreateIssueLabelBodySchema = z.object({
  title: z.string().trim().min(1),
  color: LabelColorSchema.optional(),
});
export type CreateIssueLabelBody = z.infer<typeof CreateIssueLabelBodySchema>;

export const UpdateIssueLabelBodySchema = z.object({
  title: z.string().trim().min(1).optional(),
  color: LabelColorSchema.optional(),
});
export type UpdateIssueLabelBody = z.infer<typeof UpdateIssueLabelBodySchema>;

export const ListIssueBoardsResponseSchema = z.object({
  items: z.array(IssueBoardPublicSchema),
});
export type ListIssueBoardsResponse = z.infer<typeof ListIssueBoardsResponseSchema>;

export const GetIssueBoardResponseSchema = z.object({
  board: IssueBoardPublicSchema,
});
export type GetIssueBoardResponse = z.infer<typeof GetIssueBoardResponseSchema>;

export const ListIssuesQuerySchema = z.object({
  boardId: z.string().uuid().optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
  assigneeActorId: z.string().min(1).optional(),
  assigneeKind: AssigneeKindSchema.optional(),
});
export type ListIssuesQuery = z.infer<typeof ListIssuesQuerySchema>;

export const IssueListItemSchema = IssuePublicSchema.extend({
  attachmentCount: z.number().int().min(0),
  commentCount: z.number().int().min(0),
  dependencies: z.array(IssueDependencyPublicSchema).optional(),
});
export type IssueListItem = z.infer<typeof IssueListItemSchema>;

export const ListIssuesResponseSchema = z.object({
  items: z.array(IssueListItemSchema),
});
export type ListIssuesResponse = z.infer<typeof ListIssuesResponseSchema>;

export const CreateIssueResponseSchema = z.object({
  issue: IssuePublicSchema,
  created: z.boolean(),
  fireSuppressed: IssueFireSuppressionSchema.optional(),
});
export type CreateIssueResponse = z.infer<typeof CreateIssueResponseSchema>;

export const CreateIssueBoardResponseSchema = z.object({
  board: IssueBoardPublicSchema,
});
export type CreateIssueBoardResponse = z.infer<typeof CreateIssueBoardResponseSchema>;

export const ListIssueLabelsResponseSchema = z.object({
  items: z.array(IssueLabelPublicSchema),
});
export type ListIssueLabelsResponse = z.infer<typeof ListIssueLabelsResponseSchema>;

export const CreateIssueLabelResponseSchema = ListIssueLabelsResponseSchema.extend({
  label: IssueLabelPublicSchema,
});
export type CreateIssueLabelResponse = z.infer<typeof CreateIssueLabelResponseSchema>;

export const ListIssueCommentsResponseSchema = z.object({
  items: z.array(IssueCommentPublicSchema),
});
export type ListIssueCommentsResponse = z.infer<typeof ListIssueCommentsResponseSchema>;

export const AssignIssueResponseSchema = z.object({
  issue: IssuePublicSchema,
});
export type AssignIssueResponse = z.infer<typeof AssignIssueResponseSchema>;
