import { z } from 'zod';
import { ActorRefSchema } from './actor.ts';
import { ExecutionProfileIdSchema } from './execution-profile.ts';
import { OrgIdSchema } from './org-machine.ts';
import { ThreadActiveRunSchema, ThreadLastErrorSchema } from './thread-runs.ts';
import { WorkspaceRefSchema } from './workspace-ref.ts';

export const ThreadKindSchema = z.enum(['direct', 'chat', 'group', 'issue', 'workflow']);
export type ThreadKind = z.infer<typeof ThreadKindSchema>;

export const CreateThreadKindSchema = z.enum(['direct', 'chat', 'group', 'issue']);
export type CreateThreadKind = z.infer<typeof CreateThreadKindSchema>;

export const ThreadOriginSchema = z.enum(['user', 'automation', 'eval']);
export type ThreadOrigin = z.infer<typeof ThreadOriginSchema>;

export const ThreadCategorySchema = z.enum([
  'agents',
  'evals',
  'groups',
  'issues',
  'people',
  'runs',
  'workflows',
]);
export type ThreadCategory = z.infer<typeof ThreadCategorySchema>;

export const ThreadVisibilitySchema = z.enum(['org', 'members']);
export type ThreadVisibility = z.infer<typeof ThreadVisibilitySchema>;

export const ThreadHistoryModeSchema = z.enum(['full', 'none', 'last']);
export type ThreadHistoryMode = z.infer<typeof ThreadHistoryModeSchema>;

export const ThreadResponderModeSchema = z.enum(['auto', 'mention']);
export type ThreadResponderMode = z.infer<typeof ThreadResponderModeSchema>;

export const ThreadContextFileSchema = z.object({
  path: z.string().min(1).max(512),
  enabled: z.boolean(),
});
export type ThreadContextFile = z.infer<typeof ThreadContextFileSchema>;

export const ThreadContextFilesSchema = z.array(ThreadContextFileSchema).max(20);

export const ThreadPolicySchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]).default(2),
  historyMode: ThreadHistoryModeSchema.optional(),
  historyLast: z.number().int().min(0).max(100).optional(),
  historyFromRunId: z.string().uuid().optional(),
  historyFromSeq: z.number().int().min(1).optional(),
  mentionGating: z.boolean().optional(),
  responderMode: ThreadResponderModeSchema.optional(),
  contextFiles: ThreadContextFilesSchema.optional(),
});
export type ThreadPolicy = z.infer<typeof ThreadPolicySchema>;

export const ThreadMemberRoleSchema = z.enum(['owner', 'member']);
export type ThreadMemberRole = z.infer<typeof ThreadMemberRoleSchema>;

export const ThreadMemberSchema = z.object({
  actor: ActorRefSchema,
  agentId: z.string().nullable(),
  role: ThreadMemberRoleSchema,
  joinedAt: z.string().min(1),
  mutedAt: z.string().nullable(),
});
export type ThreadMember = z.infer<typeof ThreadMemberSchema>;
export const ThreadMemberPublicSchema = ThreadMemberSchema;
export type ThreadMemberPublic = ThreadMember;

export const ThreadParticipantRoleSchema = z.enum(['member', 'blocked']);
export type ThreadParticipantRole = z.infer<typeof ThreadParticipantRoleSchema>;

export const ThreadParticipantSchema = z.object({
  id: z.string().uuid(),
  provider: z.string().min(1),
  providerUserId: z.string().min(1),
  displayName: z.string(),
  username: z.string().nullable(),
  role: ThreadParticipantRoleSchema,
  lastSeenAt: z.string().nullable(),
});
export type ThreadParticipant = z.infer<typeof ThreadParticipantSchema>;

export const ThreadSummarySchema = z.object({
  id: z.string().uuid(),
  orgId: OrgIdSchema,
  title: z.string().min(1),
  agentId: z.string().uuid().nullable(),
  members: z.array(ThreadMemberSchema),
  autoReplyAgentId: z.string().uuid().nullable(),
  policy: ThreadPolicySchema,
  participants: z.array(ThreadParticipantSchema),
  kind: ThreadKindSchema,
  origin: ThreadOriginSchema.default('user'),
  evalBenchId: z.string().uuid().optional(),
  evalBenchTitle: z.string().min(1).optional(),
  visibility: ThreadVisibilitySchema,
  issueId: z.string().uuid().nullable(),
  parentThreadId: z.string().uuid().nullable(),
  forkAt: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  lastSeenAt: z.string().nullable(),
  mutedAt: z.string().nullable(),
  unread: z.boolean(),
  pinned: z.boolean(),
  archivedAt: z.string().min(1).nullable().default(null),
  runMode: z.string().optional(),
  runProfileId: z.string().nullable(),
  workspaceRef: WorkspaceRefSchema.nullable(),
  bindingLocked: z.boolean(),
  activeRun: ThreadActiveRunSchema.nullable(),
  lastError: ThreadLastErrorSchema.nullable(),
  icon: z.string().nullable(),
  color: z.string().nullable(),
});
export type ThreadSummary = z.infer<typeof ThreadSummarySchema>;

export const ThreadBroadcastSchema = ThreadSummarySchema.omit({
  unread: true,
  lastSeenAt: true,
  mutedAt: true,
});
export type ThreadBroadcast = z.infer<typeof ThreadBroadcastSchema>;

export const ThreadPublicSchema = ThreadSummarySchema.extend({
  events: z.array(z.unknown()),
  inheritedEventCount: z.number().int().nonnegative(),
});
export type ThreadPublic = z.infer<typeof ThreadPublicSchema>;

export const THREAD_SYNC_MAX_EVENTS = 5_000;
export const THREAD_SYNC_MAX_DELETIONS = 500;

export const ThreadSyncQuerySchema = z.object({
  afterThreadSeq: z.coerce.number().int().nonnegative(),
});
export type ThreadSyncQuery = z.infer<typeof ThreadSyncQuerySchema>;

export const ThreadLogDeletionSchema = z.object({
  from: z.number().int().positive(),
  to: z.number().int().nonnegative(), // 0 = open-ended
});
export type ThreadLogDeletion = z.infer<typeof ThreadLogDeletionSchema>;

export const ThreadSyncResponseSchema = z.object({
  summary: ThreadSummarySchema,
  events: z.array(z.unknown()),
  cursor: z.number().int().nonnegative(),
  hasMore: z.boolean(),
  deletions: z.array(ThreadLogDeletionSchema),
  reset: z.boolean(),
});
export type ThreadSyncResponse = z.infer<typeof ThreadSyncResponseSchema>;

export const DeleteThreadEventResponseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('truncated'),
    fromThreadSeq: z.number().int().positive(),
    summary: ThreadSummarySchema,
    cursor: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal('removed'),
    threadSeq: z.number().int().positive(),
    summary: ThreadSummarySchema,
    cursor: z.number().int().nonnegative(),
  }),
]);
export type DeleteThreadEventResponse = z.infer<typeof DeleteThreadEventResponseSchema>;

export const UndoCompactResponseSchema = z.object({
  removedThreadSeq: z.number().int().positive(),
  summary: ThreadSummarySchema,
  cursor: z.number().int().nonnegative(),
});
export type UndoCompactResponse = z.infer<typeof UndoCompactResponseSchema>;

export const THREAD_HISTORY_PAGE_RUNS = 20;
export const THREAD_HISTORY_PAGE_MAX_BYTES = 1_500_000;
export const THREAD_HISTORY_RANGE_MAX_EVENTS = 8_000;

export const ThreadHistoryQuerySchema = z
  .object({
    beforeThreadSeq: z.coerce.number().int().positive().optional(),
    fromThreadSeq: z.coerce.number().int().positive().optional(),
    toThreadSeq: z.coerce.number().int().positive().optional(),
    aroundThreadSeq: z.coerce.number().int().positive().optional(),
    limitRuns: z.coerce.number().int().min(1).max(100).optional(),
  })
  .refine((q) => (q.fromThreadSeq === undefined) === (q.toThreadSeq === undefined), {
    message: 'fromThreadSeq and toThreadSeq must be provided together',
  })
  .refine((q) => q.beforeThreadSeq === undefined || q.fromThreadSeq === undefined, {
    message: 'beforeThreadSeq is mutually exclusive with fromThreadSeq/toThreadSeq',
  })
  .refine(
    (q) =>
      q.aroundThreadSeq === undefined ||
      (q.beforeThreadSeq === undefined &&
        q.fromThreadSeq === undefined &&
        q.toThreadSeq === undefined),
    {
      message:
        'aroundThreadSeq is mutually exclusive with beforeThreadSeq/fromThreadSeq/toThreadSeq',
    },
  );
export type ThreadHistoryQuery = z.infer<typeof ThreadHistoryQuerySchema>;

export const ThreadHistoryPageSchema = z.object({
  kind: z.enum(['tail', 'before', 'range']),
  summary: ThreadSummarySchema,
  events: z.array(z.unknown()),
  minThreadSeq: z.number().int().nonnegative(),
  maxThreadSeq: z.number().int().nonnegative(),
  hasMoreBefore: z.boolean(),
  hasMoreAfter: z.boolean(),
  hiddenRunsBefore: z.number().int().nonnegative().nullable(),
  firstUserThreadSeq: z.number().int().positive().nullable(),
});
export type ThreadHistoryPage = z.infer<typeof ThreadHistoryPageSchema>;

export const RunArtifactSchema = z.object({
  attachmentId: z.string(),
  name: z.string(),
  mediaType: z.string(),
  sizeBytes: z.number().int().nonnegative().optional(),
});
export type RunArtifact = z.infer<typeof RunArtifactSchema>;

export const ThreadSubtreeResponseSchema = z.object({
  events: z.array(z.unknown()),
  outputTruncated: z.boolean().optional(),
});
export type ThreadSubtreeResponse = z.infer<typeof ThreadSubtreeResponseSchema>;

export const ThreadArtifactsResponseSchema = z.object({
  items: z.array(RunArtifactSchema),
});
export type ThreadArtifactsResponse = z.infer<typeof ThreadArtifactsResponseSchema>;

export const CreateThreadBodySchema = z.object({
  agentId: z.string().uuid().optional(),
  memberActorIds: z.array(z.string().uuid()).max(20).optional(),
  title: z.string().trim().min(1).max(120).optional(),
  icon: z.string().trim().min(1).max(64).optional(),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  kind: CreateThreadKindSchema.optional(),
  origin: ThreadOriginSchema.optional(),
  evalBenchId: z.string().uuid().optional(),
  evalBenchTitle: z.string().trim().min(1).max(120).optional(),
  issueId: z.string().uuid().optional(),
  parentThreadId: z.string().uuid().optional(),
  forkAt: z.string().trim().min(1).optional(),
  policy: z
    .object({
      historyMode: ThreadHistoryModeSchema.optional(),
      historyLast: z.number().int().min(0).max(100).optional(),
      historyFromRunId: z.string().uuid().optional(),
      responderMode: ThreadResponderModeSchema.optional(),
    })
    .optional(),
});
export type CreateThreadBody = z.infer<typeof CreateThreadBodySchema>;

export const UpdateThreadMetaBodySchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    icon: z.string().trim().min(1).max(64).nullable().optional(),
    color: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .nullable()
      .optional(),
    runMode: z.string().trim().min(1).max(48).optional(),
  })
  .refine(
    (body) =>
      body.title !== undefined ||
      body.icon !== undefined ||
      body.color !== undefined ||
      body.runMode !== undefined,
    {
      message: 'at least one of title, icon, color or runMode is required',
    },
  );
export type UpdateThreadMetaBody = z.infer<typeof UpdateThreadMetaBodySchema>;

export const AddThreadAgentBodySchema = z.object({
  agentId: z.string().uuid(),
});
export type AddThreadAgentBody = z.infer<typeof AddThreadAgentBodySchema>;

export const AddThreadParticipantBodySchema = z.object({ userId: z.string().uuid() });
export type AddThreadParticipantBody = z.infer<typeof AddThreadParticipantBodySchema>;

export const UpdateThreadPolicyBodySchema = z.object({
  autoReplyAgentId: z.string().uuid().nullable().optional(),
  mentionGating: z.boolean().optional(),
  responderMode: ThreadResponderModeSchema.optional(),
  historyMode: ThreadHistoryModeSchema.optional(),
  historyLast: z.number().int().min(0).max(100).nullable().optional(),
  historyFromRunId: z.string().uuid().nullable().optional(),
  historyFromSeq: z.number().int().min(1).nullable().optional(),
  contextFiles: ThreadContextFilesSchema.nullable().optional(),
});
export type UpdateThreadPolicyBody = z.infer<typeof UpdateThreadPolicyBodySchema>;

export const SetThreadParticipantRoleBodySchema = z.object({
  role: ThreadParticipantRoleSchema,
});
export type SetThreadParticipantRoleBody = z.infer<typeof SetThreadParticipantRoleBodySchema>;

export const UpdateThreadBindingBodySchema = z
  .object({
    runProfileId: ExecutionProfileIdSchema.nullable().optional(),
    workspaceRef: WorkspaceRefSchema.nullable().optional(),
  })
  .refine((body) => body.runProfileId !== undefined || body.workspaceRef !== undefined, {
    message: 'at least one of runProfileId or workspaceRef is required',
  });
export type UpdateThreadBindingBody = z.infer<typeof UpdateThreadBindingBodySchema>;

export const ThreadWorkspacePathResponseSchema = z.object({
  path: z.string().min(1).nullable(),
});
export type ThreadWorkspacePathResponse = z.infer<typeof ThreadWorkspacePathResponseSchema>;

const ThreadCategoriesQuerySchema = z
  .string()
  .refine(
    (value) =>
      value
        .split(',')
        .filter((item) => item.length > 0)
        .every((item) => ThreadCategorySchema.safeParse(item).success),
    'invalid thread categories',
  );

export const ListThreadsQuerySchema = z.object({
  includeArchived: z.enum(['true', 'false']).optional(),
  includeWorkflows: z.enum(['true', 'false']).optional(),
  categories: ThreadCategoriesQuerySchema.optional(),
  issueBoardId: z.string().min(1).optional(),
  issueStatusKeys: z.string().optional(),
  onlyActive: z.enum(['true', 'false']).optional(),
  excludeFinished: z.enum(['true', 'false']).optional(),
});
export type ListThreadsQuery = z.infer<typeof ListThreadsQuerySchema>;
export const ListThreadsResponseSchema = z.object({
  items: z.array(ThreadSummarySchema),
});
export type ListThreadsResponse = z.infer<typeof ListThreadsResponseSchema>;
export const AttachmentKindSchema = z.enum(['image', 'audio', 'video', 'file']);
export type AttachmentKind = z.infer<typeof AttachmentKindSchema>;

export const ThreadAttachmentSchema = z.object({
  id: z.string().uuid(),
  kind: AttachmentKindSchema,
  name: z.string(),
  mediaType: z.string(),
  path: z.string().nullable(),
  sizeBytes: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type ThreadAttachment = z.infer<typeof ThreadAttachmentSchema>;

export const ListThreadAttachmentsResponseSchema = z.object({
  items: z.array(ThreadAttachmentSchema),
});
export type ListThreadAttachmentsResponse = z.infer<typeof ListThreadAttachmentsResponseSchema>;
