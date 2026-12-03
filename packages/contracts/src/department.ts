import { z } from 'zod';
import { ActorRefSchema } from './actor.ts';
import { OrgIdSchema } from './org-machine.ts';

export const DepartmentKindSchema = z.enum(['division', 'department', 'team', 'squad']);
export type DepartmentKind = z.infer<typeof DepartmentKindSchema>;

export const DepartmentMemberRoleSchema = z.enum(['lead', 'deputy', 'member']);
export type DepartmentMemberRole = z.infer<typeof DepartmentMemberRoleSchema>;

export const DepartmentMemberPublicSchema = z.object({
  actor: ActorRefSchema,
  role: DepartmentMemberRoleSchema,
  isPrimary: z.boolean(),
  joinedAt: z.string().min(1),
});
export type DepartmentMemberPublic = z.infer<typeof DepartmentMemberPublicSchema>;

export const DepartmentPublicSchema = z.object({
  id: z.string().uuid(),
  orgId: OrgIdSchema,
  name: z.string().min(1),
  kind: DepartmentKindSchema,
  description: z.string(),
  parentId: z.string().uuid().nullable(),
  lead: ActorRefSchema.nullable(),
  members: z.array(DepartmentMemberPublicSchema),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type DepartmentPublic = z.infer<typeof DepartmentPublicSchema>;

export const CreateDepartmentBodySchema = z.object({
  name: z.string().trim().min(1),
  kind: DepartmentKindSchema.optional(),
  description: z.string().optional(),
  parentId: z.string().uuid().nullable().optional(),
  leadActorId: z.string().uuid().nullable().optional(),
});
export type CreateDepartmentBody = z.infer<typeof CreateDepartmentBodySchema>;

export const UpdateDepartmentBodySchema = CreateDepartmentBodySchema.partial();
export type UpdateDepartmentBody = z.infer<typeof UpdateDepartmentBodySchema>;

export const AddDepartmentMemberBodySchema = z.object({
  actorId: z.string().uuid(),
  role: DepartmentMemberRoleSchema.default('member'),
  isPrimary: z.boolean().default(false),
});
export type AddDepartmentMemberBody = z.infer<typeof AddDepartmentMemberBodySchema>;

export const UpdateDepartmentMemberBodySchema = z.object({
  role: DepartmentMemberRoleSchema.optional(),
  isPrimary: z.boolean().optional(),
});
export type UpdateDepartmentMemberBody = z.infer<typeof UpdateDepartmentMemberBodySchema>;

export const ListDepartmentsResponseSchema = z.object({
  items: z.array(DepartmentPublicSchema),
});
export type ListDepartmentsResponse = z.infer<typeof ListDepartmentsResponseSchema>;

export const DepartmentChainModeSchema = z.enum(['accountable', 'any']);
export type DepartmentChainMode = z.infer<typeof DepartmentChainModeSchema>;

export const DepartmentChainStatusSchema = z.enum([
  'active',
  'leaderless',
  'departed-lead',
  'cycle',
]);
export type DepartmentChainStatus = z.infer<typeof DepartmentChainStatusSchema>;

export const DepartmentChainUnitSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  kind: DepartmentKindSchema,
});
export type DepartmentChainUnit = z.infer<typeof DepartmentChainUnitSchema>;

export const DepartmentChainStepSchema = z.object({
  unit: DepartmentChainUnitSchema,
  lead: ActorRefSchema.nullable(),
  deputy: ActorRefSchema.nullable(),
  status: DepartmentChainStatusSchema,
});
export type DepartmentChainStep = z.infer<typeof DepartmentChainStepSchema>;

export const DepartmentChainIssueSchema = z.object({
  code: z.enum(['cycle', 'leaderless', 'departed-lead']),
  departmentId: z.string().uuid(),
  message: z.string().min(1),
});
export type DepartmentChainIssue = z.infer<typeof DepartmentChainIssueSchema>;

export const DepartmentChainQuerySchema = z.object({
  mode: DepartmentChainModeSchema.default('accountable'),
});
export type DepartmentChainQuery = z.infer<typeof DepartmentChainQuerySchema>;

export const DepartmentChainResponseSchema = z.object({
  departmentId: z.string().uuid(),
  mode: DepartmentChainModeSchema,
  steps: z.array(DepartmentChainStepSchema),
  resolved: ActorRefSchema.nullable(),
  issues: z.array(DepartmentChainIssueSchema),
});
export type DepartmentChainResponse = z.infer<typeof DepartmentChainResponseSchema>;
