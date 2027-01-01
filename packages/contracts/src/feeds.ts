import { z } from 'zod';

export const FEED_NAME_MAX = 80;
export const FEED_DESCRIPTION_MAX = 500;
export const FEED_TITLE_MAX = 200;
export const FEED_BODY_MAX = 100_000;
export const FEED_BLOCKS_MAX = 100;
export const FEED_TAGS_MAX = 30;
export const FEED_RULE_VALUES_MAX = 100;
export const FEED_PREFS_IDS_MAX = 500;
export const FEED_ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024;
export const FEED_ENTRIES_DEFAULT_LIMIT = 30;
export const FEED_ENTRIES_MAX_LIMIT = 100;

export const FeedSeveritySchema = z.enum(['info', 'success', 'warning', 'error']);
export type FeedSeverity = z.infer<typeof FeedSeveritySchema>;

export const FeedToneSchema = z.enum(['neutral', 'info', 'success', 'warning', 'error']);
export type FeedTone = z.infer<typeof FeedToneSchema>;

export const FeedVisibilitySchema = z.enum(['personal', 'org']);
export type FeedVisibility = z.infer<typeof FeedVisibilitySchema>;

export const FeedActorKindSchema = z.enum(['user', 'agent', 'addon', 'system']);
export type FeedActorKind = z.infer<typeof FeedActorKindSchema>;

export const FeedAttachmentKindSchema = z.enum(['image', 'file']);
export type FeedAttachmentKind = z.infer<typeof FeedAttachmentKindSchema>;

const FeedRuleValuesSchema = z.array(z.string().trim().min(1).max(200)).max(FEED_RULE_VALUES_MAX);

export const FeedRuleMatcherSchema = z.object({
  eventTypes: FeedRuleValuesSchema.default([]),
  categories: FeedRuleValuesSchema.default([]),
  severities: z.array(FeedSeveritySchema).max(FEED_RULE_VALUES_MAX).default([]),
  sourceIds: FeedRuleValuesSchema.default([]),
  boardIds: FeedRuleValuesSchema.default([]),
  workflowIds: FeedRuleValuesSchema.default([]),
  agentIds: FeedRuleValuesSchema.default([]),
  actorIds: FeedRuleValuesSchema.default([]),
  tags: FeedRuleValuesSchema.default([]),
});
export type FeedRuleMatcher = z.infer<typeof FeedRuleMatcherSchema>;

export const FeedRuleSchema = z.object({
  include: FeedRuleMatcherSchema.prefault({}),
  exclude: FeedRuleMatcherSchema.prefault({}),
});
export type FeedRule = z.infer<typeof FeedRuleSchema>;

export const FeedBlockSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('markdown'),
    text: z.string().min(1).max(FEED_BODY_MAX),
  }),
  z.object({
    type: z.literal('status'),
    label: z.string().trim().min(1).max(120),
    tone: FeedToneSchema.default('neutral'),
  }),
  z.object({
    type: z.literal('fields'),
    title: z.string().trim().min(1).max(120).optional(),
    fields: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(120),
          value: z.string().max(500),
          href: z.string().max(2000).optional(),
        }),
      )
      .min(1)
      .max(50),
  }),
  z.object({
    type: z.literal('metrics'),
    items: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(120),
          value: z.string().max(200),
          hint: z.string().max(200).optional(),
        }),
      )
      .min(1)
      .max(30),
  }),
  z.object({
    type: z.literal('link'),
    label: z.string().trim().min(1).max(200),
    href: z.string().min(1).max(2000),
    description: z.string().max(500).optional(),
  }),
  z.object({
    type: z.literal('code'),
    code: z.string().min(1).max(FEED_BODY_MAX),
    language: z.string().max(40).optional(),
  }),
  z.object({
    type: z.literal('checklist'),
    items: z
      .array(
        z.object({
          text: z.string().trim().min(1).max(500),
          done: z.boolean().default(false),
        }),
      )
      .min(1)
      .max(100),
  }),
  z.object({
    type: z.literal('attachments'),
    items: z
      .array(
        z.object({
          attachmentId: z.string().min(1).max(200),
          caption: z.string().max(300).optional(),
        }),
      )
      .min(1)
      .max(20),
  }),
  z.object({ type: z.literal('divider') }),
]);
export type FeedBlock = z.infer<typeof FeedBlockSchema>;

export const FeedAttachmentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  mediaType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  kind: FeedAttachmentKindSchema,
  createdAt: z.string().min(1),
});
export type FeedAttachment = z.infer<typeof FeedAttachmentSchema>;

export const FeedEntryFacetsSchema = z.object({
  eventType: z.string().min(1),
  category: z.string().min(1),
  severity: FeedSeveritySchema,
  sourceId: z.string().min(1).nullable().default(null),
  boardId: z.string().min(1).nullable().default(null),
  workflowId: z.string().min(1).nullable().default(null),
  agentId: z.string().min(1).nullable().default(null),
  actorId: z.string().min(1).nullable().default(null),
  tags: z.array(z.string().min(1)).default([]),
});
export type FeedEntryFacets = z.infer<typeof FeedEntryFacetsSchema>;

export const FeedEntryRefsSchema = z.object({
  threadId: z.string().min(1).nullable().default(null),
  issueId: z.string().min(1).nullable().default(null),
  boardId: z.string().min(1).nullable().default(null),
  workflowId: z.string().min(1).nullable().default(null),
  workflowRunId: z.string().min(1).nullable().default(null),
  sourceId: z.string().min(1).nullable().default(null),
  approvalId: z.string().min(1).nullable().default(null),
});
export type FeedEntryRefs = z.infer<typeof FeedEntryRefsSchema>;

export const FeedEntrySchema = z.object({
  id: z.string().min(1),
  eventType: z.string().min(1),
  category: z.string().min(1),
  title: z.string().min(1),
  body: z.string(),
  blocks: z.array(FeedBlockSchema),
  severity: FeedSeveritySchema,
  facets: FeedEntryFacetsSchema,
  refs: FeedEntryRefsSchema,
  actorId: z.string().nullable(),
  actorKind: FeedActorKindSchema,
  actorLabel: z.string(),
  occurredAt: z.string().min(1),
  createdAt: z.string().min(1),
  attachments: z.array(FeedAttachmentSchema).default([]),
});
export type FeedEntry = z.infer<typeof FeedEntrySchema>;
export const FeedSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  icon: z.string().min(1),
  color: z.string().nullable(),
  visibility: FeedVisibilitySchema,
  ownerActorId: z.string().nullable(),
  rules: FeedRuleSchema,
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  subscribed: z.boolean(),
  unreadCount: z.number().int().nonnegative(),
  lastEntryAt: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  archivedAt: z.string().min(1).nullable(),
});
export type Feed = z.infer<typeof FeedSchema>;

export const ListFeedsQuerySchema = z.object({
  includeArchived: z.enum(['true', 'false']).optional(),
});
export type ListFeedsQuery = z.infer<typeof ListFeedsQuerySchema>;

export const ListFeedsResponseSchema = z.object({
  items: z.array(FeedSchema).default([]),
});
export type ListFeedsResponse = z.infer<typeof ListFeedsResponseSchema>;

const FeedPreferenceIdsSchema = z.array(z.string().trim().min(1).max(200)).max(FEED_PREFS_IDS_MAX);

export const UpdateFeedPreferencesBodySchema = z.object({
  orderedFeedIds: FeedPreferenceIdsSchema.optional(),
  hiddenFeedIds: FeedPreferenceIdsSchema.optional(),
});
export type UpdateFeedPreferencesBody = z.infer<typeof UpdateFeedPreferencesBodySchema>;

export const UpdateFeedPreferencesResponseSchema = ListFeedsResponseSchema;
export type UpdateFeedPreferencesResponse = z.infer<typeof UpdateFeedPreferencesResponseSchema>;

export const CreateFeedBodySchema = z.object({
  name: z.string().trim().min(1).max(FEED_NAME_MAX),
  description: z.string().trim().max(FEED_DESCRIPTION_MAX).default(''),
  icon: z.string().trim().min(1).max(60).default('rss'),
  color: z.string().trim().min(1).max(40).nullable().optional(),
  visibility: FeedVisibilitySchema,
  rules: FeedRuleSchema.prefault({}),
});
export type CreateFeedBody = z.infer<typeof CreateFeedBodySchema>;

export const UpdateFeedBodySchema = z
  .object({
    name: z.string().trim().min(1).max(FEED_NAME_MAX).optional(),
    description: z.string().trim().max(FEED_DESCRIPTION_MAX).optional(),
    icon: z.string().trim().min(1).max(60).optional(),
    color: z.string().trim().min(1).max(40).nullable().optional(),
    rules: FeedRuleSchema.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'update requires at least one field',
  });
export type UpdateFeedBody = z.infer<typeof UpdateFeedBodySchema>;

export const CreateFeedEntryBodySchema = z.object({
  title: z.string().trim().min(1).max(FEED_TITLE_MAX),
  body: z.string().max(FEED_BODY_MAX).default(''),
  blocks: z.array(FeedBlockSchema).max(FEED_BLOCKS_MAX).default([]),
  severity: FeedSeveritySchema.optional(),
  tags: z.array(z.string().trim().min(1).max(80)).max(FEED_TAGS_MAX).default([]),
});
export type CreateFeedEntryBody = z.infer<typeof CreateFeedEntryBodySchema>;

export const ListFeedEntriesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(FEED_ENTRIES_MAX_LIMIT).optional(),
  cursor: z.string().min(1).max(500).optional(),
});
export type ListFeedEntriesQuery = z.infer<typeof ListFeedEntriesQuerySchema>;

export const ListFeedEntriesResponseSchema = z.object({
  items: z.array(FeedEntrySchema).default([]),
  nextCursor: z.string().nullable().default(null),
});
export type ListFeedEntriesResponse = z.infer<typeof ListFeedEntriesResponseSchema>;

export const MarkFeedReadBodySchema = z.object({
  entryId: z.string().min(1).optional(),
});
export type MarkFeedReadBody = z.infer<typeof MarkFeedReadBodySchema>;

export const MarkFeedReadResponseSchema = z.object({
  unreadCount: z.number().int().nonnegative(),
});
export type MarkFeedReadResponse = z.infer<typeof MarkFeedReadResponseSchema>;

export const FeedEventCategorySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
});
export type FeedEventCategory = z.infer<typeof FeedEventCategorySchema>;

export const FeedEventDescriptorSchema = z.object({
  type: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  category: z.string().min(1),
  severity: FeedSeveritySchema,
});
export type FeedEventDescriptor = z.infer<typeof FeedEventDescriptorSchema>;

export const FeedTemplateSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  icon: z.string().min(1),
  rules: FeedRuleSchema,
});
export type FeedTemplate = z.infer<typeof FeedTemplateSchema>;

export const FeedCatalogResponseSchema = z.object({
  categories: z.array(FeedEventCategorySchema),
  events: z.array(FeedEventDescriptorSchema),
  templates: z.array(FeedTemplateSchema),
});
export type FeedCatalogResponse = z.infer<typeof FeedCatalogResponseSchema>;

export const FeedChangedReasonSchema = z.enum([
  'feed-created',
  'feed-updated',
  'feed-deleted',
  'entry-created',
  'entry-updated',
  'read-state-changed',
]);
export type FeedChangedReason = z.infer<typeof FeedChangedReasonSchema>;

const FeedChangedBaseSchema = z.object({
  orgId: z.string().min(1),
});

export const EventsWatchFeedsFrameSchema = z.discriminatedUnion('reason', [
  FeedChangedBaseSchema.extend({
    reason: z.literal('feed-created'),
    feed: FeedSchema,
  }),
  FeedChangedBaseSchema.extend({
    reason: z.literal('feed-updated'),
    feed: FeedSchema,
    rulesChanged: z.boolean().default(false),
  }),
  FeedChangedBaseSchema.extend({ reason: z.literal('feed-deleted'), feedId: z.string().min(1) }),
  FeedChangedBaseSchema.extend({
    reason: z.literal('entry-created'),
    feedId: z.string().min(1),
    entry: FeedEntrySchema,
  }),
  FeedChangedBaseSchema.extend({
    reason: z.literal('entry-updated'),
    feedId: z.string().min(1),
    entry: FeedEntrySchema,
  }),
  FeedChangedBaseSchema.extend({
    reason: z.literal('read-state-changed'),
    feedId: z.string().min(1),
    entryId: z.string().min(1).nullable().default(null),
    unreadCount: z.number().int().nonnegative(),
  }),
]);
export type EventsWatchFeedsFrame = z.infer<typeof EventsWatchFeedsFrameSchema>;
