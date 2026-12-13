import { z } from 'zod';
import {
  ActorRefSchema,
  AssigneeKindSchema,
  AssignmentTargetSchema,
  NotificationOrgRoleSchema,
} from './actor.ts';
import { RuleGuardSchema } from './board-guards.ts';
import { ExecutionProfileIdSchema } from './execution-profile.ts';
import {
  IssueInactiveReasonSchema,
  IssuePrioritySchema,
  IssueTypeSchema,
  IssueVerdictsSchema,
} from './issue-fields.ts';

export const StatusCategorySchema = z.enum(['backlog', 'started', 'finished', 'cancelled']);
export type StatusCategory = z.infer<typeof StatusCategorySchema>;

export const BoardStatusKeySchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{1,38}$/);

export const BoardStatusSchema = z.object({
  key: BoardStatusKeySchema,
  label: z.string().trim().min(1),
  category: StatusCategorySchema,
  order: z.number().int().nonnegative(),
  color: z.string().optional(),
  isEntry: z.boolean(),
  maxRunsPerStatus: z.number().int().positive().nullable().optional(),
});
export type BoardStatus = z.infer<typeof BoardStatusSchema>;

export const BoardStatusInputSchema = z.object({
  key: BoardStatusKeySchema.optional(),
  label: z.string().trim().min(1).optional(),
  category: StatusCategorySchema.optional(),
  order: z.number().int().nonnegative().optional(),
  color: z.string().optional(),
  isEntry: z.boolean().optional(),
  maxRunsPerStatus: z.number().int().positive().nullable().optional(),
});
export type BoardStatusInput = z.infer<typeof BoardStatusInputSchema>;

export const RULE_TRIGGER_TYPES = ['status_entered', 'issue_created', 'run_settled'] as const;
export type RuleTriggerType = (typeof RULE_TRIGGER_TYPES)[number];

export const RULE_CONDITION_TYPES = [
  'has_label',
  'has_not_label',
  'has_priority',
  'has_type',
  'has_open_blockers',
  'assignee_kind',
  'attempts',
] as const;
export type RuleConditionType = (typeof RULE_CONDITION_TYPES)[number];

export const RULE_ACTION_TYPES = [
  'assign',
  'set_status',
  'notify',
  'add_label',
  'remove_label',
  'unassign',
  'stop',
  'wake_agent',
  'redispatch',
] as const;
export type RuleActionType = (typeof RULE_ACTION_TYPES)[number];

export const StatusEnteredTriggerSchema = z.object({
  type: z.literal(RULE_TRIGGER_TYPES[0]),
  statusKey: z.string().min(1),
});
export type StatusEnteredTrigger = z.infer<typeof StatusEnteredTriggerSchema>;

export const IssueCreatedTriggerSchema = z.object({ type: z.literal(RULE_TRIGGER_TYPES[1]) });
export type IssueCreatedTrigger = z.infer<typeof IssueCreatedTriggerSchema>;

export const RUN_SETTLED_OUTCOMES = [
  'completed',
  'failed',
  'budget-exhausted',
  'cancelled',
] as const;
export type RunSettledOutcome = (typeof RUN_SETTLED_OUTCOMES)[number];
export const RunSettledOutcomeSchema = z.enum(RUN_SETTLED_OUTCOMES);
export const RUN_SETTLED_OUTCOME_ERROR =
  'run_settled rules must list the settled outcomes they react to: completed, failed, budget-exhausted, cancelled (include cancelled explicitly to react to cancelled runs)';
export const RunSettledTriggerSchema = z.object({
  type: z.literal(RULE_TRIGGER_TYPES[2]),
  outcomes: z
    .array(RunSettledOutcomeSchema, { error: RUN_SETTLED_OUTCOME_ERROR })
    .min(1, { message: RUN_SETTLED_OUTCOME_ERROR }),
  statusKey: BoardStatusKeySchema.optional(),
  verdicts: IssueVerdictsSchema.optional(),
});
export type RunSettledTrigger = z.infer<typeof RunSettledTriggerSchema>;

export const RuleTriggerSchema = z.discriminatedUnion('type', [
  StatusEnteredTriggerSchema,
  IssueCreatedTriggerSchema,
  RunSettledTriggerSchema,
]);
export type RuleTrigger = z.infer<typeof RuleTriggerSchema>;

export const HasLabelConditionSchema = z.object({
  type: z.literal(RULE_CONDITION_TYPES[0]),
  labelId: z.string().uuid(),
});
export type HasLabelCondition = z.infer<typeof HasLabelConditionSchema>;

export const HasNotLabelConditionSchema = z.object({
  type: z.literal(RULE_CONDITION_TYPES[1]),
  labelId: z.string().uuid(),
});
export type HasNotLabelCondition = z.infer<typeof HasNotLabelConditionSchema>;

export const HasPriorityConditionSchema = z.object({
  type: z.literal(RULE_CONDITION_TYPES[2]),
  priority: IssuePrioritySchema,
});
export type HasPriorityCondition = z.infer<typeof HasPriorityConditionSchema>;

export const HasTypeConditionSchema = z.object({
  type: z.literal(RULE_CONDITION_TYPES[3]),
  issueType: IssueTypeSchema,
});
export type HasTypeCondition = z.infer<typeof HasTypeConditionSchema>;

export const HasOpenBlockersConditionSchema = z.object({
  type: z.literal(RULE_CONDITION_TYPES[4]),
  value: z.boolean(),
});
export type HasOpenBlockersCondition = z.infer<typeof HasOpenBlockersConditionSchema>;

export const HasAssigneeKindConditionSchema = z.object({
  type: z.literal(RULE_CONDITION_TYPES[5]),
  value: AssigneeKindSchema,
});
export type HasAssigneeKindCondition = z.infer<typeof HasAssigneeKindConditionSchema>;

export const RuleAttemptsScopeSchema = z.enum(['status', 'assignee', 'rule']);
export type RuleAttemptsScope = z.infer<typeof RuleAttemptsScopeSchema>;

export const RuleAttemptsOpSchema = z.enum(['gte', 'eq', 'lt']);
export type RuleAttemptsOp = z.infer<typeof RuleAttemptsOpSchema>;

export const AttemptsConditionSchema = z.object({
  type: z.literal(RULE_CONDITION_TYPES[6]),
  scope: RuleAttemptsScopeSchema,
  op: RuleAttemptsOpSchema,
  value: z.number().int().nonnegative(),
});
export type AttemptsCondition = z.infer<typeof AttemptsConditionSchema>;

export const RuleConditionSchema = z.discriminatedUnion('type', [
  HasLabelConditionSchema,
  HasNotLabelConditionSchema,
  HasPriorityConditionSchema,
  HasTypeConditionSchema,
  HasOpenBlockersConditionSchema,
  HasAssigneeKindConditionSchema,
  AttemptsConditionSchema,
]);
export type RuleCondition = z.infer<typeof RuleConditionSchema>;

export const RuleNotificationTargetSchema = z.discriminatedUnion('targetKind', [
  z.object({ targetKind: z.literal('actor'), actorId: z.string().min(1) }).strict(),
  z
    .object({
      targetKind: z.literal('department-lead'),
      departmentId: z.string().min(1),
    })
    .strict(),
  z
    .object({
      targetKind: z.literal('department-members'),
      departmentId: z.string().min(1),
    })
    .strict(),
  z.object({ targetKind: z.literal('org-role'), role: NotificationOrgRoleSchema }).strict(),
  z.object({ targetKind: z.literal('assignee') }).strict(),
  z.object({ targetKind: z.literal('assignee-department-lead') }).strict(),
  z.object({ targetKind: z.literal('author') }).strict(),
]);
export type RuleNotificationTarget = z.infer<typeof RuleNotificationTargetSchema>;

export const AssignActionSchema = z.object({
  type: z.literal(RULE_ACTION_TYPES[0]),
  target: AssignmentTargetSchema,
  executionProfileId: ExecutionProfileIdSchema.optional(),
});
export type AssignAction = z.infer<typeof AssignActionSchema>;

export const SetStatusActionSchema = z.object({
  type: z.literal(RULE_ACTION_TYPES[1]),
  statusKey: z.string().min(1),
});
export type SetStatusAction = z.infer<typeof SetStatusActionSchema>;

export const RuleNotifyActionSchema = z.object({
  type: z.literal(RULE_ACTION_TYPES[2]),
  targets: z.array(RuleNotificationTargetSchema).min(1).max(50),
  text: z.string().trim().min(1).max(2000),
});
export type RuleNotifyAction = z.infer<typeof RuleNotifyActionSchema>;

export const AddLabelActionSchema = z.object({
  type: z.literal(RULE_ACTION_TYPES[3]),
  labelId: z.string().uuid(),
});
export type AddLabelAction = z.infer<typeof AddLabelActionSchema>;

export const RemoveLabelActionSchema = z.object({
  type: z.literal(RULE_ACTION_TYPES[4]),
  labelId: z.string().uuid(),
});
export type RemoveLabelAction = z.infer<typeof RemoveLabelActionSchema>;

export const UnassignActionSchema = z.object({ type: z.literal(RULE_ACTION_TYPES[5]) });
export type UnassignAction = z.infer<typeof UnassignActionSchema>;

export const StopActionSchema = z.object({ type: z.literal(RULE_ACTION_TYPES[6]) });
export type StopAction = z.infer<typeof StopActionSchema>;

export const WakeAgentActionSchema = z.object({
  type: z.literal(RULE_ACTION_TYPES[7]),
  agentId: z.string().uuid(),
});
export type WakeAgentAction = z.infer<typeof WakeAgentActionSchema>;

export const RedispatchActionSchema = z.object({
  type: z.literal(RULE_ACTION_TYPES[8]),
  agentId: z.string().uuid().optional(),
});
export type RedispatchAction = z.infer<typeof RedispatchActionSchema>;

export const RuleActionSchema = z.discriminatedUnion('type', [
  AssignActionSchema,
  SetStatusActionSchema,
  RuleNotifyActionSchema,
  AddLabelActionSchema,
  RemoveLabelActionSchema,
  UnassignActionSchema,
  StopActionSchema,
  WakeAgentActionSchema,
  RedispatchActionSchema,
]);
export type RuleAction = z.infer<typeof RuleActionSchema>;

export const BoardRuleSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(120).optional(),
  trigger: RuleTriggerSchema,
  conditions: z.array(RuleConditionSchema),
  guards: z.array(RuleGuardSchema).default([]),
  actions: z.array(RuleActionSchema).min(1),
  position: z.number().int().nonnegative(),
  enabled: z.boolean(),
});
export type BoardRule = z.infer<typeof BoardRuleSchema>;

export const BoardRuleInputSchema = BoardRuleSchema.omit({ id: true });
export type BoardRuleInput = z.infer<typeof BoardRuleInputSchema>;

export type SettleRuleShape = Pick<BoardRule, 'enabled' | 'trigger' | 'actions'>;

export function declaresSettledTransitions(rules: readonly SettleRuleShape[]): boolean {
  return rules.some(
    (rule) =>
      rule.enabled &&
      rule.trigger.type === 'run_settled' &&
      rule.actions.some((action) => action.type === 'set_status'),
  );
}

export const RuleSkipReasonSchema = z.enum([
  'dead-ref',
  'disabled',
  'assignment-taken',
  'unresolved-target',
  'departed-target',
  'unsupported-target',
]);
export type RuleSkipReason = z.infer<typeof RuleSkipReasonSchema>;

export const RuleSkippedSchema = z.object({
  ruleId: z.string().uuid(),
  reason: RuleSkipReasonSchema,
  reasonCode: IssueInactiveReasonSchema.optional(),
});
export type RuleSkipped = z.infer<typeof RuleSkippedSchema>;

export const RuleTraceSchema = z.object({
  ruleId: z.string().uuid().nullable(),
  matchedRuleIds: z.array(z.string().uuid()),
  skippedRules: z.array(RuleSkippedSchema),
});
export type RuleTrace = z.infer<typeof RuleTraceSchema>;

export const RulePreviewNotificationSchema = z.object({
  targets: z.array(ActorRefSchema),
  text: z.string().min(1),
});
export type RulePreviewNotification = z.infer<typeof RulePreviewNotificationSchema>;

export const IssueDispatchPreviewSchema = z.enum(['fire', 'waiting', 'blocked', 'none']);
export type IssueDispatchPreview = z.infer<typeof IssueDispatchPreviewSchema>;

export const BoardRulePreviewSchema = RuleTraceSchema.extend({
  assignee: ActorRefSchema.nullable(),
  executionProfileId: ExecutionProfileIdSchema.nullable(),
  targetStatusKey: z.string().min(1),
  finalStatusKey: z.string().min(1),
  addLabelIds: z.array(z.string().uuid()),
  removeLabelIds: z.array(z.string().uuid()),
  unassign: z.boolean(),
  notifications: z.array(RulePreviewNotificationSchema),
  stopped: z.boolean(),
  dispatch: IssueDispatchPreviewSchema,
});
export type BoardRulePreview = z.infer<typeof BoardRulePreviewSchema>;

export const IssuePreviewBodySchema = z.object({
  statusKey: z.string().min(1).optional(),
  assigneeActorId: z.string().min(1).nullable().optional(),
  assigneeAgentId: z.string().uuid().nullable().optional(),
});
export type IssuePreviewBody = z.infer<typeof IssuePreviewBodySchema>;

export const PreviewBoardRulesBodySchema = IssuePreviewBodySchema.extend({
  issueId: z.string().uuid(),
});
export type PreviewBoardRulesBody = z.infer<typeof PreviewBoardRulesBodySchema>;

export const PreviewBoardRulesResponseSchema = z.object({ preview: BoardRulePreviewSchema });
export type PreviewBoardRulesResponse = z.infer<typeof PreviewBoardRulesResponseSchema>;

export const BoardDefinitionSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().trim().optional(),
  icon: z.string().trim().optional(),
  color: z.string().trim().optional(),
  statuses: z.array(BoardStatusSchema).min(2),
  rules: z.array(BoardRuleInputSchema),
});
export type BoardDefinition = z.infer<typeof BoardDefinitionSchema>;

export const BoardTemplateKeySchema = z.enum(['dev', 'simple', 'crm', 'blank']);
export type BoardTemplateKey = z.infer<typeof BoardTemplateKeySchema>;

export const ReorderBoardStatusesBodySchema = z.object({
  order: z.array(z.string().min(1)).min(1),
});
export type ReorderBoardStatusesBody = z.infer<typeof ReorderBoardStatusesBodySchema>;

export const ReorderBoardRulesBodySchema = z.object({
  order: z.array(z.string().uuid()),
});
export type ReorderBoardRulesBody = z.infer<typeof ReorderBoardRulesBodySchema>;
