import { z } from 'zod';
import { ActorRefSchema } from './actor.ts';
import { OrgIdSchema } from './org-machine.ts';

export const EscalationEventKindSchema = z.enum([
  'issue.unassigned',
  'issue.stalled',
  'issue.overdue',
  'approval.pending',
  'issue.status_aged',
]);
export type EscalationEventKind = z.infer<typeof EscalationEventKindSchema>;

export const EscalationSubjectKindSchema = z.enum(['issue', 'approval']);
export type EscalationSubjectKind = z.infer<typeof EscalationSubjectKindSchema>;

export const EscalationTargetKindSchema = z.enum([
  'subject-lead',
  'assignee',
  'assignee-department-lead',
  'department-lead',
  'lead-chain',
  'org-role',
  'department-members',
  'actor',
]);
export type EscalationTargetKind = z.infer<typeof EscalationTargetKindSchema>;

export const EscalationTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('subject-lead') }).strict(),
  z.object({ kind: z.literal('assignee') }).strict(),
  z.object({ kind: z.literal('assignee-department-lead') }).strict(),
  z.object({ kind: z.literal('department-lead'), departmentId: z.string().uuid() }).strict(),
  z
    .object({
      kind: z.literal('lead-chain'),
      departmentId: z.string().uuid().nullable().optional(),
    })
    .strict(),
  z.object({ kind: z.literal('org-role'), role: z.enum(['owner', 'admin']) }).strict(),
  z.object({ kind: z.literal('department-members'), departmentId: z.string().uuid() }).strict(),
  z.object({ kind: z.literal('actor'), actorId: z.string().uuid() }).strict(),
]);
export type EscalationTarget = z.infer<typeof EscalationTargetSchema>;

export const EscalationActionKindSchema = z.enum(['notify', 'assign', 'set_status']);
export type EscalationActionKind = z.infer<typeof EscalationActionKindSchema>;

export const EscalationPolicyStatusesSchema = z
  .array(z.string().trim().min(1))
  .min(1)
  .refine((items) => new Set(items).size === items.length, {
    message: 'statuses must not contain duplicates',
  });
export type EscalationPolicyStatuses = z.infer<typeof EscalationPolicyStatusesSchema>;

export const EscalationActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('notify') }).strict(),
  z.object({ kind: z.literal('assign') }).strict(),
  z.object({ kind: z.literal('set_status'), statusKey: z.string().trim().min(1) }).strict(),
]);
export type EscalationAction = z.infer<typeof EscalationActionSchema>;

export const EscalationStepInputSchema = z.object({
  afterMinutes: z.number().int(),
  target: EscalationTargetSchema,
  action: EscalationActionSchema,
});
export type EscalationStepInput = z.infer<typeof EscalationStepInputSchema>;

export const EscalationStepPublicSchema = EscalationStepInputSchema.extend({
  id: z.string().uuid(),
  policyId: z.string().uuid(),
  position: z.number().int().nonnegative(),
});
export type EscalationStepPublic = z.infer<typeof EscalationStepPublicSchema>;

export const EscalationPolicyPublicSchema = z.object({
  id: z.string().uuid(),
  orgId: OrgIdSchema,
  departmentId: z.string().uuid().nullable(),
  boardId: z.string().uuid().nullable().optional(),
  name: z.string().min(1),
  event: EscalationEventKindSchema,
  statuses: EscalationPolicyStatusesSchema.nullable().optional(),
  enabled: z.boolean(),
  effectiveFrom: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  steps: z.array(EscalationStepPublicSchema),
});
export type EscalationPolicyPublic = z.infer<typeof EscalationPolicyPublicSchema>;

export const EscalationPolicySummarySchema = EscalationPolicyPublicSchema.pick({
  id: true,
  name: true,
  event: true,
  departmentId: true,
  boardId: true,
  statuses: true,
});
export type EscalationPolicySummary = z.infer<typeof EscalationPolicySummarySchema>;

export const CreateEscalationPolicyBodySchema = z.object({
  name: z.string().trim().min(1),
  departmentId: z.string().uuid().nullable().optional(),
  boardId: z.string().uuid().nullable().optional(),
  event: EscalationEventKindSchema,
  statuses: EscalationPolicyStatusesSchema.optional(),
  enabled: z.boolean().optional().default(true),
  steps: z.array(EscalationStepInputSchema).min(1).max(10),
});
export type CreateEscalationPolicyBody = z.infer<typeof CreateEscalationPolicyBodySchema>;

export const UpdateEscalationPolicyBodySchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    statuses: EscalationPolicyStatusesSchema.optional(),
    enabled: z.boolean().optional(),
    steps: z.array(EscalationStepInputSchema).min(1).max(10).optional(),
  })
  .strict();
export type UpdateEscalationPolicyBody = z.infer<typeof UpdateEscalationPolicyBodySchema>;

export const ListEscalationPoliciesResponseSchema = z.object({
  items: z.array(EscalationPolicyPublicSchema),
});
export type ListEscalationPoliciesResponse = z.infer<typeof ListEscalationPoliciesResponseSchema>;

export const EscalationPolicyPreviewStepStatusSchema = z.enum([
  'resolved',
  'unresolved',
  'subject-required',
]);
export type EscalationPolicyPreviewStepStatus = z.infer<
  typeof EscalationPolicyPreviewStepStatusSchema
>;

export const EscalationPolicyPreviewSubjectSchema = z.object({
  kind: EscalationSubjectKindSchema,
  id: z.string().min(1),
});
export type EscalationPolicyPreviewSubject = z.infer<typeof EscalationPolicyPreviewSubjectSchema>;

export const EscalationPolicyPreviewQuerySchema = z.object({
  issueId: z.string().uuid().optional(),
});
export type EscalationPolicyPreviewQuery = z.infer<typeof EscalationPolicyPreviewQuerySchema>;

export const EscalationPolicyPreviewStepSchema = z.object({
  step: EscalationStepPublicSchema,
  targets: z.array(ActorRefSchema),
  status: EscalationPolicyPreviewStepStatusSchema,
  reason: z.string().nullable(),
});
export type EscalationPolicyPreviewStep = z.infer<typeof EscalationPolicyPreviewStepSchema>;

export const EscalationPolicyPreviewResponseSchema = z.object({
  policy: EscalationPolicyPublicSchema,
  subject: EscalationPolicyPreviewSubjectSchema.nullable(),
  steps: z.array(EscalationPolicyPreviewStepSchema),
});
export type EscalationPolicyPreviewResponse = z.infer<typeof EscalationPolicyPreviewResponseSchema>;

export const EscalationEventStateSchema = z.enum(['claimed', 'done', 'skipped', 'failed']);
export type EscalationEventState = z.infer<typeof EscalationEventStateSchema>;

export const EscalationEventPublicSchema = z.object({
  id: z.string().uuid(),
  orgId: OrgIdSchema,
  policyId: z.string().uuid(),
  policyName: z.string().min(1),
  stepId: z.string().uuid(),
  stepPosition: z.number().int().nonnegative(),
  subjectKind: EscalationSubjectKindSchema,
  subjectId: z.string().min(1),
  anchorAt: z.string().min(1),
  state: EscalationEventStateSchema,
  attempts: z.number().int().positive(),
  actionKind: EscalationActionKindSchema,
  targetActorId: z.string().nullable(),
  detail: z.string().nullable(),
  lastError: z.string().nullable(),
  claimedAt: z.string().min(1),
  finishedAt: z.string().nullable(),
});
export type EscalationEventPublic = z.infer<typeof EscalationEventPublicSchema>;

export const ListEscalationEventsQuerySchema = z.object({
  subjectKind: EscalationSubjectKindSchema,
  subjectId: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type ListEscalationEventsQuery = z.infer<typeof ListEscalationEventsQuerySchema>;

export const ListEscalationEventsResponseSchema = z.object({
  items: z.array(EscalationEventPublicSchema),
});
export type ListEscalationEventsResponse = z.infer<typeof ListEscalationEventsResponseSchema>;

export const EscalateIssueBodySchema = z.object({
  confirm: z.boolean().optional().default(false),
  advance: z.boolean().optional(),
  event: EscalationEventKindSchema.optional(),
});
export type EscalateIssueBody = z.infer<typeof EscalateIssueBodySchema>;

export const EscalationAdvancePreviewSchema = z.object({
  step: EscalationStepPublicSchema,
  targets: z.array(ActorRefSchema),
  skippedStepPositions: z.array(z.number().int().nonnegative()),
  reason: z.string().nullable(),
});
export type EscalationAdvancePreview = z.infer<typeof EscalationAdvancePreviewSchema>;

export const EscalationIssuePreviewSchema = z.object({
  issueId: z.string().uuid(),
  event: EscalationEventKindSchema.nullable(),
  policy: EscalationPolicySummarySchema.nullable(),
  anchorAt: z.string().nullable(),
  inStatusSince: z.string().nullable().optional(),
  step: EscalationStepPublicSchema.nullable(),
  targets: z.array(ActorRefSchema),
  reason: z.string().nullable(),
  options: z.array(z.string()),
  advance: EscalationAdvancePreviewSchema.nullable(),
});
export type EscalationIssuePreview = z.infer<typeof EscalationIssuePreviewSchema>;

export const EscalateIssueResponseSchema = z.object({
  preview: EscalationIssuePreviewSchema,
  event: EscalationEventPublicSchema.nullable(),
  skipped: z.array(EscalationEventPublicSchema),
});
export type EscalateIssueResponse = z.infer<typeof EscalateIssueResponseSchema>;

export const IssueEscalationWatchSchema = z.object({
  policyId: z.string().uuid(),
  policyName: z.string().min(1),
  scope: z.enum(['board', 'unit', 'org']),
  departmentId: z.string().uuid().nullable(),
  boardId: z.string().uuid().nullable(),
  statuses: EscalationPolicyStatusesSchema,
  inStatusSince: z.string().min(1),
  nextStepPosition: z.number().int().nonnegative().nullable(),
  nextAfterMinutes: z.number().int().nullable(),
  nextStepAt: z.string().min(1).nullable(),
  nextActionKind: EscalationActionKindSchema.nullable(),
});
export type IssueEscalationWatch = z.infer<typeof IssueEscalationWatchSchema>;

export const BoardWatchdogSetBodySchema = z.object({
  name: z.string().trim().min(1).optional(),
  statuses: EscalationPolicyStatusesSchema,
  enabled: z.boolean().optional().default(true),
  steps: z.array(EscalationStepInputSchema).min(1).max(10),
});
export type BoardWatchdogSetBody = z.infer<typeof BoardWatchdogSetBodySchema>;
