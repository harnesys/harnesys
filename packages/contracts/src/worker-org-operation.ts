import { z } from 'zod';
import { AssigneeKindSchema } from './actor.ts';
import {
  BoardRuleInputSchema,
  BoardStatusInputSchema,
  IssuePreviewBodySchema,
  ReorderBoardStatusesBodySchema,
} from './boards.ts';
import { BoardWatchdogSetBodySchema, EscalateIssueBodySchema } from './escalation.ts';
import { AssignIssueBodySchema } from './issue-assignment.ts';
import {
  AddIssueCommentBodySchema,
  AddIssueDependencyBodySchema,
  AddIssueSourceAttachmentBodySchema,
  CreateIssueBoardBodySchema,
  CreateIssueBodySchema,
  CreateIssueLabelBodySchema,
  IssueVerdictBodySchema,
  MAX_ISSUE_SEARCH_QUERY_CHARS,
  UpdateIssueBoardBodySchema,
  UpdateIssueBodySchema,
  UpdateIssueStatusBodySchema,
} from './issues.ts';

export const WorkerOrgOperationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('issue.listBoards') }),
  z.object({ kind: z.literal('issue.listSources') }),
  z.object({
    kind: z.literal('issue.list'),
    boardId: z.string().uuid().optional(),
    assigneeActorId: z.string().min(1).optional(),
    assigneeKind: AssigneeKindSchema.optional(),
    assigneeAgentId: z.string().uuid().optional(),
    includeArchived: z.boolean().optional(),
    query: z.string().trim().min(1).max(MAX_ISSUE_SEARCH_QUERY_CHARS).optional(),
  }),
  z.object({
    kind: z.literal('issue.get'),
    issueId: z.string().uuid(),
    statusKey: z.string().min(1).optional(),
  }),
  z.object({
    kind: z.literal('issue.previewMove'),
    issueId: z.string().uuid(),
    body: IssuePreviewBodySchema,
  }),
  z.object({
    kind: z.literal('issue.previewBoardRule'),
    issueId: z.string().uuid(),
    boardId: z.string().uuid().optional(),
    body: z.object({
      rule: BoardRuleInputSchema,
      ruleId: z.string().uuid().optional(),
    }),
  }),
  z.object({ kind: z.literal('issue.create'), body: CreateIssueBodySchema }),
  z.object({
    kind: z.literal('issue.update'),
    issueId: z.string().uuid(),
    body: UpdateIssueBodySchema,
  }),
  z.object({
    kind: z.literal('issue.archive'),
    issueId: z.string().uuid(),
    archived: z.boolean(),
  }),
  z.object({
    kind: z.literal('issue.status'),
    issueId: z.string().uuid(),
    body: UpdateIssueStatusBodySchema,
  }),
  z.object({
    kind: z.literal('issue.assign'),
    issueId: z.string().uuid(),
    body: AssignIssueBodySchema,
  }),
  z.object({
    kind: z.literal('issue.escalate'),
    issueId: z.string().uuid(),
    body: EscalateIssueBodySchema,
  }),
  z.object({ kind: z.literal('issue.nudge'), issueId: z.string().uuid() }),
  z.object({
    kind: z.literal('issue.redispatch'),
    issueId: z.string().uuid(),
    agentId: z.string().uuid().optional(),
  }),
  z.object({
    kind: z.literal('issue.comment'),
    issueId: z.string().uuid(),
    body: AddIssueCommentBodySchema,
  }),
  z.object({
    kind: z.literal('issue.verdict'),
    issueId: z.string().uuid(),
    body: IssueVerdictBodySchema,
  }),
  z.object({
    kind: z.literal('issue.addDependency'),
    issueId: z.string().uuid(),
    body: AddIssueDependencyBodySchema,
  }),
  z.object({
    kind: z.literal('issue.removeDependency'),
    issueId: z.string().uuid(),
    dependsOnIssueId: z.string().uuid(),
  }),
  z.object({
    kind: z.literal('issue.addSourceAttachment'),
    issueId: z.string().uuid(),
    body: AddIssueSourceAttachmentBodySchema,
  }),
  z.object({ kind: z.literal('issue.listLabels') }),
  z.object({ kind: z.literal('issue.createLabel'), body: CreateIssueLabelBodySchema }),
  z.object({ kind: z.literal('issue.createBoard'), body: CreateIssueBoardBodySchema }),
  z.object({
    kind: z.literal('issue.updateBoard'),
    boardId: z.string().uuid(),
    body: UpdateIssueBoardBodySchema,
  }),
  z.object({
    kind: z.literal('issue.addBoardStatus'),
    boardId: z.string().uuid(),
    body: BoardStatusInputSchema,
  }),
  z.object({
    kind: z.literal('issue.updateBoardStatus'),
    boardId: z.string().uuid(),
    statusKey: z.string().min(1),
    body: BoardStatusInputSchema,
  }),
  z.object({
    kind: z.literal('issue.removeBoardStatus'),
    boardId: z.string().uuid(),
    statusKey: z.string().min(1),
  }),
  z.object({
    kind: z.literal('issue.reorderBoardStatuses'),
    boardId: z.string().uuid(),
    order: ReorderBoardStatusesBodySchema.shape.order,
  }),
  z.object({
    kind: z.literal('issue.archiveBoard'),
    boardId: z.string().uuid(),
    archived: z.boolean(),
  }),
  z.object({ kind: z.literal('issue.deleteBoard'), boardId: z.string().uuid() }),
  z.object({ kind: z.literal('issue.deleteLabel'), labelId: z.string().uuid() }),
  z.object({
    kind: z.literal('issue.saveBoardRule'),
    boardId: z.string().uuid(),
    ruleId: z.string().uuid().optional(),
    body: BoardRuleInputSchema,
  }),
  z.object({
    kind: z.literal('issue.deleteBoardRule'),
    boardId: z.string().uuid(),
    ruleId: z.string().uuid(),
  }),
  z.object({
    kind: z.literal('issue.setBoardWatchdog'),
    boardId: z.string().uuid(),
    policyId: z.string().uuid().optional(),
    body: BoardWatchdogSetBodySchema,
  }),
]);
export type WorkerOrgOperation = z.infer<typeof WorkerOrgOperationSchema>;

export const WorkerOrgOperationBodySchema = z.object({
  runId: z.string().uuid(),
  operationId: z.string().uuid(),
  operation: WorkerOrgOperationSchema,
});
export type WorkerOrgOperationBody = z.infer<typeof WorkerOrgOperationBodySchema>;

export const WorkerOrgOperationResponseSchema = z.object({
  operationId: z.string().uuid(),
  result: z.unknown(),
});
export type WorkerOrgOperationResponse = z.infer<typeof WorkerOrgOperationResponseSchema>;

export const FetchRunAttachmentBodySchema = z.object({
  runId: z.string().uuid(),
  threadId: z.string().uuid(),
  attachmentId: z.string().uuid(),
});
export type FetchRunAttachmentBody = z.infer<typeof FetchRunAttachmentBodySchema>;

export const RemoteRunAttachmentMetaSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  mediaType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  kind: z.enum(['image', 'audio', 'video', 'file']),
});
export type RemoteRunAttachmentMeta = z.infer<typeof RemoteRunAttachmentMetaSchema>;
