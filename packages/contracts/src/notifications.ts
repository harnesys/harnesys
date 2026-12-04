import { z } from 'zod';
import { FieldSpecSchema } from './fields.ts';

export const NotificationFieldSchema = z.object({
  label: z.string().min(1),
  value: z.string(),
  href: z.string().optional(),
});
export type NotificationField = z.infer<typeof NotificationFieldSchema>;

export const NotificationKindSchema = z.enum([
  'system',
  'assignment',
  'mention',
  'escalation',
  'structure',
  'agent',
]);
export type NotificationKind = z.infer<typeof NotificationKindSchema>;

export const NotificationSourceKindSchema = z.enum([
  'issue',
  'thread',
  'approval',
  'run',
  'actor',
  'unit',
  'system',
]);
export type NotificationSourceKind = z.infer<typeof NotificationSourceKindSchema>;

export const NotificationRecordSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().min(1),
  channel: z.string().min(1),
  title: z.string().min(1),
  text: z.string(),
  fields: z.array(NotificationFieldSchema).default([]),
  readAt: z.string().nullable().default(null),
  createdAt: z.string().min(1),
  instanceId: z.string().nullable().default(null),
  recipientActorId: z.string().nullable().default(null),
  kind: NotificationKindSchema.default('system'),
  sourceKind: NotificationSourceKindSchema.nullable().default(null),
  sourceId: z.string().nullable().default(null),
  deliveredAt: z.string().nullable().default(null),
});
export type NotificationRecord = z.infer<typeof NotificationRecordSchema>;

export const NotificationListResponseSchema = z.object({
  items: z.array(NotificationRecordSchema).default([]),
  unread: z.number().int().nonnegative().default(0),
});
export type NotificationListResponse = z.infer<typeof NotificationListResponseSchema>;

export const NotificationChannelConnectionSchema = z.object({
  required: z.boolean(),
  connected: z.boolean(),
  label: z.string().optional(),
});
export type NotificationChannelConnection = z.infer<typeof NotificationChannelConnectionSchema>;

export const NotificationChannelSchema = z.object({
  kind: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  icon: z.string().optional(),
  color: z.string().optional(),
  configFields: z.array(FieldSpecSchema),
  connection: NotificationChannelConnectionSchema,
});
export type NotificationChannel = z.infer<typeof NotificationChannelSchema>;

export const NotificationChannelListResponseSchema = z.object({
  items: z.array(NotificationChannelSchema).default([]),
});
export type NotificationChannelListResponse = z.infer<typeof NotificationChannelListResponseSchema>;
