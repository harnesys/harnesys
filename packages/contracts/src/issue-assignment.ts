import { z } from 'zod';
import { ActorRefSchema, AssignmentTargetSchema } from './actor.ts';

export const IssueDispatchAgentStateSchema = z.enum([
  'queued',
  'running',
  'needs_input',
  'waiting',
  'handoff',
  'blocked',
  'failed',
  'idle',
]);
export type IssueDispatchAgentState = z.infer<typeof IssueDispatchAgentStateSchema>;

export const IssueDispatchStateSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('agent'),
    actorId: z.string().min(1),
    agentId: z.string().uuid(),
    state: IssueDispatchAgentStateSchema,
    runId: z.string().nullable(),
  }),
  z.object({ kind: z.literal('human'), actorId: z.string().min(1) }),
  z.object({ kind: z.literal('none') }),
]);
export type IssueDispatchState = z.infer<typeof IssueDispatchStateSchema>;

export const AssignmentReasonSchema = z.enum([
  'manual',
  'create',
  'rule',
  'escalation',
  'departure',
]);
export type AssignmentReason = z.infer<typeof AssignmentReasonSchema>;

export const AssignIssueBodySchema = z.object({
  target: AssignmentTargetSchema,
  note: z.string().trim().min(1).max(2000).optional(),
  stopActiveRun: z.boolean().optional(),
});
export type AssignIssueBody = z.infer<typeof AssignIssueBodySchema>;

export const UnassignIssueBodySchema = z.object({
  note: z.string().trim().min(1).max(2000).optional(),
  stopActiveRun: z.boolean().optional(),
});
export type UnassignIssueBody = z.infer<typeof UnassignIssueBodySchema>;

export const IssueAssignmentPublicSchema = z.object({
  id: z.string().uuid(),
  issueId: z.string().uuid(),
  from: ActorRefSchema.nullable(),
  to: ActorRefSchema.nullable(),
  by: ActorRefSchema.nullable(),
  reason: AssignmentReasonSchema,
  ruleId: z.string().nullable(),
  escalationEventId: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string().min(1),
});
export type IssueAssignmentPublic = z.infer<typeof IssueAssignmentPublicSchema>;

export const ListIssueAssignmentsResponseSchema = z.object({
  items: z.array(IssueAssignmentPublicSchema),
});
export type ListIssueAssignmentsResponse = z.infer<typeof ListIssueAssignmentsResponseSchema>;
