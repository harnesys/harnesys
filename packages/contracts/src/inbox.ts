import { z } from 'zod';
import { NotificationFieldSchema, NotificationKindSchema } from './notifications.ts';

export const InboxItemKindSchema = z.enum([
  ...NotificationKindSchema.options,
  'memory_promotion',
  'skill_update',
]);
export type InboxItemKind = z.infer<typeof InboxItemKindSchema>;

export const InboxItemSchema = z.object({
  id: z.string().min(1),
  kind: InboxItemKindSchema,
  title: z.string().min(1),
  text: z.string(),
  fields: z.array(NotificationFieldSchema).default([]),
  sourceKind: z.string().nullable().default(null),
  sourceId: z.string().nullable().default(null),
  actorId: z.string().nullable().default(null),
  readAt: z.string().nullable().default(null),
  deliveredAt: z.string().nullable().default(null),
  createdAt: z.string().min(1),
  archivedAt: z.string().min(1).nullable().default(null),
  readOnly: z.boolean().default(false),
});
export type InboxItem = z.infer<typeof InboxItemSchema>;

export const InboxStatusSchema = z.enum(['unread', 'history']);
export type InboxStatus = z.infer<typeof InboxStatusSchema>;

export const InboxListQuerySchema = z.object({
  kind: InboxItemKindSchema.optional(),
  status: InboxStatusSchema.default('unread'),
  archived: z.enum(['true', 'false']).optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type InboxListQuery = z.infer<typeof InboxListQuerySchema>;

export const InboxListResponseSchema = z.object({
  items: z.array(InboxItemSchema).default([]),
  unread: z.number().int().nonnegative().default(0),
  notificationUnread: z.number().int().nonnegative().default(0),
  nextCursor: z.string().nullable(),
});
export type InboxListResponse = z.infer<typeof InboxListResponseSchema>;

export const InboxReadAllResponseSchema = z.object({
  updated: z.number().int().nonnegative(),
});
export type InboxReadAllResponse = z.infer<typeof InboxReadAllResponseSchema>;
