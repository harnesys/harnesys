import { z } from 'zod';
import { ActorRefSchema } from './actor.ts';
import { RunSettledOutcomeSchema } from './boards.ts';
import {
  IssueInactiveReasonSchema,
  IssueVerdictSchema,
  IssueVerdictsSchema,
} from './issue-fields.ts';

export {
  type AttemptsCondition,
  AttemptsConditionSchema,
  type RedispatchAction,
  RedispatchActionSchema,
  RUN_SETTLED_OUTCOMES,
  type RuleAttemptsOp,
  RuleAttemptsOpSchema,
  type RuleAttemptsScope,
  RuleAttemptsScopeSchema,
  type RunSettledOutcome,
  RunSettledOutcomeSchema,
} from './boards.ts';
export {
  type IssueInactiveReason,
  IssueInactiveReasonSchema,
  type IssueVerdict,
  IssueVerdictSchema,
} from './issue-fields.ts';

export const IssueFireReasonSchema = z.enum(['rule', 'override']);
export type IssueFireReason = z.infer<typeof IssueFireReasonSchema>;

export const IssueFireOutcomeSchema = z.enum([
  'fired',
  'queued',
  'thread-busy',
  'failed',
  'suppressed',
]);
export type IssueFireOutcome = z.infer<typeof IssueFireOutcomeSchema>;

export const IssueWorktreeRefSchema = z.object({
  id: z.string().uuid(),
  branch: z.string().min(1),
  path: z.string().min(1),
});
export type IssueWorktreeRef = z.infer<typeof IssueWorktreeRefSchema>;

export const IssueVerdictBodySchema = z.object({
  issueId: z.string().uuid(),
  verdict: IssueVerdictSchema,
  note: z.string().trim().min(1).optional(),
});
export type IssueVerdictBody = z.infer<typeof IssueVerdictBodySchema>;

export const IssueVerdictResultSchema = z.object({
  issueId: z.string().uuid(),
  runId: z.string().uuid(),
  verdict: IssueVerdictSchema,
  recordedAt: z.string().min(1),
  notePosted: z.boolean(),
  commentId: z.string().uuid().optional(),
});
export type IssueVerdictResult = z.infer<typeof IssueVerdictResultSchema>;

export const IssueFireTrailEntrySchema = z.object({
  agentId: z.string().uuid(),
  statusKey: z.string().min(1),
  ruleId: z.string().uuid().optional(),
  runId: z.string().uuid().optional(),
  reason: IssueFireReasonSchema,
  outcome: IssueFireOutcomeSchema.optional(),
  reasonCode: IssueInactiveReasonSchema.optional(),
  error: z.string().optional(),
  retryAt: z.string().optional(),
  at: z.string().min(1),
});
export type IssueFireTrailEntry = z.infer<typeof IssueFireTrailEntrySchema>;

export const IssueBlockerRefSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1),
});
export type IssueBlockerRef = z.infer<typeof IssueBlockerRefSchema>;

export const IssueFireSuppressionSchema = z.object({
  blockers: z.array(IssueBlockerRefSchema).min(1),
  message: z.string().min(1),
});
export type IssueFireSuppression = z.infer<typeof IssueFireSuppressionSchema>;

export const IssueBoardMaxRunsPerStatusSchema = z.number().int().positive();

export const IssueBoardMaxConcurrentRunsSchema = z.number().int().positive();

export const IssueReasonSchema = z.object({
  code: IssueInactiveReasonSchema,
  detail: z.string().min(1).optional(),
});
export type IssueReason = z.infer<typeof IssueReasonSchema>;

export const IssueCapSchema = z.object({
  maxRunsPerStatus: z.number().int().positive(),
  attempts: z.number().int().nonnegative(),
  reached: z.boolean(),
});
export type IssueCap = z.infer<typeof IssueCapSchema>;

export const IssueLastRunSchema = z.object({
  runId: z.string().uuid().nullable(),
  agentId: z.string().min(1),
  requestedStatus: z.string().min(1),
  outcome: RunSettledOutcomeSchema.nullable(),
  stopReason: z.string().nullable(),
  settledAt: z.string().nullable(),
  ruleId: z.string().uuid().nullable(),
  verdict: IssueVerdictSchema.nullable(),
});
export type IssueLastRun = z.infer<typeof IssueLastRunSchema>;

export const IssueNextOnSettleRuleSchema = z.object({
  ruleId: z.string().uuid(),
  name: z.string().optional(),
  outcomes: z.array(RunSettledOutcomeSchema).min(1),
  assignee: ActorRefSchema.nullable(),
  targetStatusKey: z.string().min(1).nullable(),
  verdicts: IssueVerdictsSchema.nullable(),
  noVerdict: z.boolean(),
});
export type IssueNextOnSettleRule = z.infer<typeof IssueNextOnSettleRuleSchema>;

export const IssueNextOnStatusEntryRuleSchema = z.object({
  ruleId: z.string().uuid(),
  name: z.string().optional(),
});
export type IssueNextOnStatusEntryRule = z.infer<typeof IssueNextOnStatusEntryRuleSchema>;

export const IssueNextWatchdogSchema = z.object({
  policyId: z.string().uuid().nullable(),
  nextActionKind: z.string().min(1).nullable(),
  nextStepAt: z.string().nullable(),
});
export type IssueNextWatchdog = z.infer<typeof IssueNextWatchdogSchema>;

export const IssueNextSchema = z.object({
  onSettle: z.array(IssueNextOnSettleRuleSchema).optional(),
  onStatusEntry: z.array(IssueNextOnStatusEntryRuleSchema).optional(),
  onStatusEntryStatusKey: z.string().min(1).optional(),
  watchdog: IssueNextWatchdogSchema.optional(),
  cap: IssueCapSchema.optional(),
  reason: IssueReasonSchema.optional(),
});
export type IssueNext = z.infer<typeof IssueNextSchema>;

export const IssueNextQuerySchema = z.object({
  statusKey: z.string().min(1).optional(),
});
export type IssueNextQuery = z.infer<typeof IssueNextQuerySchema>;
