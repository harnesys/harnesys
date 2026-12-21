import { z } from 'zod';

export const ActorKindSchema = z.enum(['user', 'agent']);
export type ActorKind = z.infer<typeof ActorKindSchema>;

export const ActorStatusSchema = z.enum(['active', 'inactive', 'departed']);
export type ActorStatus = z.infer<typeof ActorStatusSchema>;

export const ActorPresenceSchema = z.enum(['online', 'away', 'offline']).nullable();
export type ActorPresence = z.infer<typeof ActorPresenceSchema>;

export const ActorRefSchema = z.object({
  id: z.string().min(1),
  /** Agent id for agent actors; absent on legacy refs and always null for users. */
  agentId: z.string().min(1).nullable().optional(),
  kind: ActorKindSchema,
  displayName: z.string().min(1),
  handle: z.string().nullable(),
  avatar: z.string().nullable(),
  color: z.string().nullable(),
  status: ActorStatusSchema,
});
export type ActorRef = z.infer<typeof ActorRefSchema>;

export const ActorUnitRoleSchema = z.enum(['lead', 'deputy', 'member']);
export type ActorUnitRole = z.infer<typeof ActorUnitRoleSchema>;

export const ActorUnitRefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  role: ActorUnitRoleSchema,
  isPrimary: z.boolean(),
});
export type ActorUnitRef = z.infer<typeof ActorUnitRefSchema>;

export const ActorPublicSchema = ActorRefSchema.extend({
  presence: ActorPresenceSchema,
  lastSeenAt: z.string().nullable(),
  assignable: z.boolean(),
  units: z.array(ActorUnitRefSchema),
  openAssignments: z.number().int().nonnegative().nullable(),
  owner: ActorRefSchema.nullable(),
  agentId: z.string().min(1).nullable(),
});
export type ActorPublic = z.infer<typeof ActorPublicSchema>;

const BooleanQuerySchema = z.preprocess(
  (value) => value === true || value === 'true' || value === '1',
  z.boolean(),
);

export const ListActorsQuerySchema = z.object({
  query: z.string().trim().min(1).max(200).optional(),
  kind: ActorKindSchema.optional(),
  status: ActorStatusSchema.optional(),
  includeDeparted: BooleanQuerySchema.default(false),
  includeDelegates: BooleanQuerySchema.default(false),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type ListActorsQuery = z.infer<typeof ListActorsQuerySchema>;

export const ListActorsResponseSchema = z.object({
  items: z.array(ActorPublicSchema),
  nextCursor: z.string().nullable(),
});
export type ListActorsResponse = z.infer<typeof ListActorsResponseSchema>;

export const AssigneeKindSchema = z.enum(['user', 'agent', 'none']);
export type AssigneeKind = z.infer<typeof AssigneeKindSchema>;

export const AssignmentTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('actor'), actorId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal('department-lead'), departmentId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal('assignee-department-lead') }).strict(),
]);
export type AssignmentTarget = z.infer<typeof AssignmentTargetSchema>;

export const NotificationOrgRoleSchema = z.enum(['owner', 'admin']);
export type NotificationOrgRole = z.infer<typeof NotificationOrgRoleSchema>;

export const NotificationTargetSchema = z.union([
  z.object({}).strict(),
  z.object({ actorId: z.string().min(1) }).strict(),
  z
    .object({
      departmentId: z.string().min(1),
      targetKind: z.enum(['department-lead', 'department-members']),
    })
    .strict(),
  z.object({ targetKind: z.literal('org-role'), role: NotificationOrgRoleSchema }).strict(),
]);
export type NotificationTarget = z.infer<typeof NotificationTargetSchema>;
