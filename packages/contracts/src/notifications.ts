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
  'approval',
  'workflow',
  'feed',
  'skill_update',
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
  'workflow_run',
  'feed',
  'skill_proposal',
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
  archivedAt: z.string().min(1).nullable().default(null),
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

export const NOTIFICATION_PUSH_CHANNEL = 'web-push';

export const DEFAULT_PUSH_NOTIFICATION_KINDS = [
  'assignment',
  'mention',
  'escalation',
  'agent',
  'approval',
  'workflow',
] as const satisfies readonly NotificationKind[];

export const UserNotificationChannelSchema = z.object({
  kind: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  icon: z.string().optional(),
  color: z.string().optional(),
  source: z.enum(['core', 'addon']),
  addonId: z.string().nullable(),
  configFields: z.array(FieldSpecSchema),
  connection: NotificationChannelConnectionSchema,
  enabledKinds: z.array(NotificationKindSchema),
  config: z.record(z.string(), z.string()),
  hasPreference: z.boolean().default(false),
});
export type UserNotificationChannel = z.infer<typeof UserNotificationChannelSchema>;

export const PushDeviceSchema = z.object({
  id: z.string().min(1),
  endpoint: z.string().min(1),
  deviceLabel: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type PushDevice = z.infer<typeof PushDeviceSchema>;

export const NotificationSettingsResponseSchema = z.object({
  channels: z.array(UserNotificationChannelSchema),
  push: z.object({
    vapidPublicKey: z.string().min(1),
    devices: z.array(PushDeviceSchema),
  }),
});
export type NotificationSettingsResponse = z.infer<typeof NotificationSettingsResponseSchema>;

export const PushSubscriptionInputSchema = z.object({
  endpoint: z.string().min(1),
  expirationTime: z.number().nullable(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});
export type PushSubscriptionInput = z.infer<typeof PushSubscriptionInputSchema>;

export const RegisterPushSubscriptionBodySchema = z.object({
  subscription: PushSubscriptionInputSchema,
  deviceLabel: z.string().optional(),
});
export type RegisterPushSubscriptionBody = z.infer<typeof RegisterPushSubscriptionBodySchema>;

export const RegisterPushSubscriptionResponseSchema = z.object({
  device: PushDeviceSchema,
  rotateToken: z.string().min(1),
});
export type RegisterPushSubscriptionResponse = z.infer<
  typeof RegisterPushSubscriptionResponseSchema
>;

export const RotatePushSubscriptionBodySchema = z.object({
  token: z.string().min(1).max(256),
  subscription: PushSubscriptionInputSchema,
});
export type RotatePushSubscriptionBody = z.infer<typeof RotatePushSubscriptionBodySchema>;

export const RotatePushSubscriptionResponseSchema = z.object({
  rotateToken: z.string().min(1),
});
export type RotatePushSubscriptionResponse = z.infer<typeof RotatePushSubscriptionResponseSchema>;

export const UnregisterPushSubscriptionBodySchema = z.object({
  endpoint: z.string().min(1),
});
export type UnregisterPushSubscriptionBody = z.infer<typeof UnregisterPushSubscriptionBodySchema>;

export const UpdateUserNotificationChannelBodySchema = z.object({
  enabledKinds: z.array(NotificationKindSchema),
  config: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});
export type UpdateUserNotificationChannelBody = z.infer<
  typeof UpdateUserNotificationChannelBodySchema
>;

export const PushTestBodySchema = z.object({
  endpoint: z.string().min(1).optional(),
});
export type PushTestBody = z.infer<typeof PushTestBodySchema>;

export const PushTestResponseSchema = z.object({
  sent: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
});
export type PushTestResponse = z.infer<typeof PushTestResponseSchema>;
