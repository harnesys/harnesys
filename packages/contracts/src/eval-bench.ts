import { z } from 'zod';
import { EvalExternalRunnerInfoSchema, EvalParticipantTargetSchema } from './eval-external.ts';
import { EvalExperimentReportSchema } from './eval-lab-analysis.ts';
import { EvalRepeatCountSchema } from './eval-lab-base.ts';
import { EvalPinnedSuiteSchema } from './eval-lab-core.ts';
import {
  EvalExperimentBudgetSchema,
  EvalExperimentOptionsSchema,
  EvalExperimentOriginSchema,
  EvalExperimentViewSchema,
} from './eval-lab-variants.ts';

const EvalTimestampSchema = z.string().min(1);
const EvalDefaultOrigin = { kind: 'user' as const, agentId: null, threadId: null, runId: null };
const EvalNullableTimestampSchema = EvalTimestampSchema.nullable();
export const EVAL_MAX_TITLE_CHARS = 120;
export const EVAL_MAX_PROMPT_CHARS = 20_000;
export const EVAL_MAX_NOTES_CHARS = 10_000;
export const EvalCostBasisSchema = z.enum(['actual', 'notional', 'unavailable']);
export type EvalCostBasis = z.infer<typeof EvalCostBasisSchema>;
export const EvalBenchStatusSchema = z.enum(['draft', 'running', 'completed']);
export type EvalBenchStatus = z.infer<typeof EvalBenchStatusSchema>;
export const EvalRunStatusSchema = z.enum([
  'queued',
  'pending',
  'running',
  'completed',
  'failed',
  'cancelled',
  'timed_out',
]);
export type EvalRunStatus = z.infer<typeof EvalRunStatusSchema>;
export const EvalTerminalRunStatusSchema = z.enum([
  'completed',
  'failed',
  'cancelled',
  'timed_out',
]);
export type EvalTerminalRunStatus = z.infer<typeof EvalTerminalRunStatusSchema>;
export * from './eval-external.ts';
export const EvalVerdictOutcomeSchema = z.enum(['pending', 'winner', 'tie', 'inconclusive']);
export type EvalVerdictOutcome = z.infer<typeof EvalVerdictOutcomeSchema>;
export const EvalRunErrorSchema = z.object({ code: z.string().min(1), message: z.string() });
export type EvalRunError = z.infer<typeof EvalRunErrorSchema>;
export const EvalRunStatsSchema = z.object({
  wallTimeMs: z.number().nullable(),
  steps: z.number(),
  toolCalls: z.number(),
  toolErrors: z.number(),
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
  cacheReadTokens: z.number().nullable(),
  cacheWriteTokens: z.number().nullable(),
  reasoningTokens: z.number().nullable(),
  costUsd: z.number().nullable(),
  costBasis: EvalCostBasisSchema,
});
// Shared token convention across runners: inputTokens is the inclusive prompt total
// (uncached + cache read + cache write); outputTokens is the total including reasoning.
// cacheReadTokens, cacheWriteTokens and reasoningTokens are non-overlapping breakdowns.
export type EvalRunStats = z.infer<typeof EvalRunStatsSchema>;
export const EvalStreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('run.started') }),
  z.object({ type: z.literal('text.delta'), text: z.string() }),
  z.object({ type: z.literal('reasoning.delta'), text: z.string() }),
  z.object({
    type: z.literal('tool.started'),
    toolCallId: z.string().min(1),
    name: z.string().min(1),
    input: z.unknown().optional(),
  }),
  z.object({
    type: z.literal('tool.completed'),
    toolCallId: z.string().min(1),
    name: z.string().min(1),
    ok: z.boolean(),
    output: z.unknown().optional(),
    error: z.string().optional(),
  }),
  z.object({
    type: z.literal('usage'),
    inputTokens: z.number().nullable(),
    outputTokens: z.number().nullable(),
    cacheReadTokens: z.number().nullable(),
    cacheWriteTokens: z.number().nullable(),
    reasoningTokens: z.number().nullable(),
    costUsd: z.number().nullable(),
    costBasis: EvalCostBasisSchema,
  }),
  z.object({ type: z.literal('run.notice'), code: z.string().min(1), message: z.string() }),
  z.object({ type: z.literal('run.completed'), finalText: z.string() }),
  z.object({ type: z.literal('run.failed'), code: z.string().min(1), message: z.string() }),
  z.object({ type: z.literal('run.cancelled'), reason: z.string() }),
  z.object({ type: z.literal('run.timedOut'), reason: z.string() }),
]);
export type EvalStreamEvent = z.infer<typeof EvalStreamEventSchema>;
export type EvalTerminalStreamEvent = Extract<
  EvalStreamEvent,
  { type: 'run.completed' | 'run.failed' | 'run.cancelled' | 'run.timedOut' }
>;
export function isTerminalEvalStreamEvent(
  event: EvalStreamEvent,
): event is EvalTerminalStreamEvent {
  return (
    event.type === 'run.completed' ||
    event.type === 'run.failed' ||
    event.type === 'run.cancelled' ||
    event.type === 'run.timedOut'
  );
}
export const EvalEventFrameSchema = z.object({
  seq: z.number().int().positive(),
  benchId: z.string().uuid(),
  participantId: z.string().uuid(),
  runId: z.string().uuid(),
  trialId: z.string().uuid().optional(),
  caseId: z.string().min(1).optional(),
  repeatIndex: z.number().int().positive().optional(),
  at: EvalTimestampSchema,
  event: EvalStreamEventSchema,
  runStats: EvalRunStatsSchema,
});
export type EvalEventFrame = z.infer<typeof EvalEventFrameSchema>;
export const EvalVerdictSchema = z.object({
  outcome: EvalVerdictOutcomeSchema,
  winnerParticipantId: z.string().uuid().nullable(),
  notes: z.string().max(EVAL_MAX_NOTES_CHARS),
  updatedAt: EvalNullableTimestampSchema,
});
export type EvalVerdict = z.infer<typeof EvalVerdictSchema>;
export const EvalBenchSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().min(1),
  title: z.string().min(1).max(EVAL_MAX_TITLE_CHARS),
  prompt: z.string().min(1).max(EVAL_MAX_PROMPT_CHARS),
  status: EvalBenchStatusSchema,
  nextEventSeq: z.number().int().nonnegative(),
  verdict: EvalVerdictSchema,
  repeatCount: z.lazy(() => EvalRepeatCountSchema).default(1),
  suite: z
    .lazy(() => EvalPinnedSuiteSchema)
    .nullable()
    .default(null),
  options: z.lazy(() => EvalExperimentOptionsSchema).default({}),
  budget: z.lazy(() => EvalExperimentBudgetSchema).default({}),
  origin: z.lazy(() => EvalExperimentOriginSchema).default(EvalDefaultOrigin),
  iterationOfBenchId: z.string().uuid().nullable().default(null),
  startedAt: EvalNullableTimestampSchema.default(null),
  deadlineAt: EvalNullableTimestampSchema.default(null),
  costCapUnverified: z.boolean().default(false),
  createdByUserId: z.string().min(1),
  createdAt: EvalTimestampSchema,
  updatedAt: EvalTimestampSchema,
  completedAt: EvalNullableTimestampSchema,
  archivedAt: EvalNullableTimestampSchema.default(null),
});
export type EvalBench = z.infer<typeof EvalBenchSchema>;
export const EvalParticipantSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().min(1),
  benchId: z.string().uuid(),
  position: z.number().int().nonnegative(),
  target: EvalParticipantTargetSchema,
  label: z.string().min(1),
  createdAt: EvalTimestampSchema,
});
export type EvalParticipant = z.infer<typeof EvalParticipantSchema>;
export const EvalRunSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().min(1),
  benchId: z.string().uuid(),
  participantId: z.string().uuid(),
  attempt: z.number().int().positive(),
  status: EvalRunStatusSchema,
  prompt: z.string().min(1).max(EVAL_MAX_PROMPT_CHARS),
  trialId: z.string().uuid().nullable().default(null),
  caseId: z.string().min(1).nullable().default(null),
  repeatIndex: z.number().int().positive().default(1),
  startedAt: EvalNullableTimestampSchema,
  endedAt: EvalNullableTimestampSchema,
  wallTimeMs: z.number().nullable(),
  stats: EvalRunStatsSchema,
  finalText: z.string().nullable(),
  error: EvalRunErrorSchema.nullable(),
  threadId: z.string().uuid().nullable(),
  threadRunId: z.string().uuid().nullable(),
  createdAt: EvalTimestampSchema,
});
export type EvalRun = z.infer<typeof EvalRunSchema>;
export const EvalRunViewSchema = z.object({
  id: z.string().uuid(),
  attempt: z.number().int().positive(),
  status: EvalRunStatusSchema,
  prompt: z.string().min(1).max(EVAL_MAX_PROMPT_CHARS),
  trialId: z.string().uuid().nullable().default(null),
  caseId: z.string().min(1).nullable().default(null),
  repeatIndex: z.number().int().positive().default(1),
  startedAt: EvalNullableTimestampSchema,
  endedAt: EvalNullableTimestampSchema,
  wallTimeMs: z.number().nullable(),
  stats: EvalRunStatsSchema,
  finalText: z.string().nullable(),
  error: EvalRunErrorSchema.nullable(),
  threadId: z.string().uuid().nullable(),
  threadRunId: z.string().uuid().nullable(),
  createdAt: EvalTimestampSchema,
});
export type EvalRunView = z.infer<typeof EvalRunViewSchema>;
export const EvalParticipantViewSchema = z.object({
  id: z.string().uuid(),
  position: z.number().int().nonnegative(),
  target: EvalParticipantTargetSchema,
  label: z.string().min(1),
  createdAt: EvalTimestampSchema,
  latestRun: EvalRunViewSchema.nullable(),
  runs: z.array(EvalRunViewSchema),
});
export type EvalParticipantView = z.infer<typeof EvalParticipantViewSchema>;
export const EvalBenchSnapshotSchema = z.object({
  bench: EvalBenchSchema,
  participants: z.array(EvalParticipantViewSchema),
  verdict: EvalVerdictSchema,
  lastEventSeq: z.number().int().nonnegative(),
  experiment: z
    .lazy(() => EvalExperimentViewSchema)
    .nullable()
    .default(null),
});
export type EvalBenchSnapshot = z.infer<typeof EvalBenchSnapshotSchema>;
export const EvalBenchSummarySchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(EVAL_MAX_TITLE_CHARS),
  status: EvalBenchStatusSchema,
  participantCount: z.number().int().nonnegative(),
  repeatCount: z.lazy(() => EvalRepeatCountSchema).default(1),
  caseCount: z.number().int().positive().optional(),
  origin: z.lazy(() => EvalExperimentOriginSchema).default(EvalDefaultOrigin),
  startedAt: EvalNullableTimestampSchema.default(null),
  deadlineAt: EvalNullableTimestampSchema.default(null),
  costCapUnverified: z.boolean().default(false),
  verdict: EvalVerdictSchema,
  createdByUserId: z.string().min(1),
  createdAt: EvalTimestampSchema,
  updatedAt: EvalTimestampSchema,
  completedAt: EvalNullableTimestampSchema,
  archivedAt: EvalNullableTimestampSchema.default(null),
});
export type EvalBenchSummary = z.infer<typeof EvalBenchSummarySchema>;
export const ListEvalBenchesQuerySchema = z.object({
  includeArchived: z.enum(['true', 'false']).optional(),
});
export type ListEvalBenchesQuery = z.infer<typeof ListEvalBenchesQuerySchema>;
export const EvalBenchListResponseSchema = z.object({ items: z.array(EvalBenchSummarySchema) });
export type EvalBenchListResponse = z.infer<typeof EvalBenchListResponseSchema>;
export const CreateEvalBenchBodySchema = z.object({
  title: z.string().trim().min(1).max(EVAL_MAX_TITLE_CHARS),
  prompt: z.string().min(1).max(EVAL_MAX_PROMPT_CHARS),
  repeatCount: z.lazy(() => EvalRepeatCountSchema).optional(),
  options: z.lazy(() => EvalExperimentOptionsSchema).optional(),
  budget: z.lazy(() => EvalExperimentBudgetSchema).optional(),
});
export type CreateEvalBenchBody = z.infer<typeof CreateEvalBenchBodySchema>;
export const UpdateEvalBenchBodySchema = z
  .object({
    title: z.string().trim().min(1).max(EVAL_MAX_TITLE_CHARS).optional(),
    prompt: z.string().min(1).max(EVAL_MAX_PROMPT_CHARS).optional(),
  })
  .strict()
  .refine((body) => body.title !== undefined || body.prompt !== undefined, {
    message: 'at_least_one_field',
  });
export type UpdateEvalBenchBody = z.infer<typeof UpdateEvalBenchBodySchema>;
export const EvalExternalRunnersResponseSchema = z.object({
  runners: z.array(EvalExternalRunnerInfoSchema),
});
export type EvalExternalRunnersResponse = z.infer<typeof EvalExternalRunnersResponseSchema>;
export const SetEvalVerdictBodySchema = z
  .object({
    outcome: EvalVerdictOutcomeSchema,
    winnerParticipantId: z.string().uuid().nullable().optional(),
    notes: z.string().max(EVAL_MAX_NOTES_CHARS),
  })
  .superRefine((verdict, ctx) => {
    if (verdict.outcome === 'winner') {
      if (!verdict.winnerParticipantId) {
        ctx.addIssue({
          code: 'custom',
          path: ['winnerParticipantId'],
          message: 'winnerParticipantId is required when outcome is winner',
        });
      }
      return;
    }
    if (verdict.winnerParticipantId) {
      ctx.addIssue({
        code: 'custom',
        path: ['winnerParticipantId'],
        message: 'winnerParticipantId is only allowed when outcome is winner',
      });
    }
  });
export type SetEvalVerdictBody = z.infer<typeof SetEvalVerdictBodySchema>;
const EvalResultEventSchema = z.object({
  seq: z.number().int().positive(),
  at: EvalTimestampSchema,
  event: EvalStreamEventSchema,
  trialId: z.string().uuid().optional(),
  caseId: z.string().min(1).optional(),
  repeatIndex: z.number().int().positive().optional(),
});
const EvalResultAttemptSchema = EvalRunViewSchema.omit({
  trialId: true,
  caseId: true,
  repeatIndex: true,
  createdAt: true,
}).extend({ events: z.array(EvalResultEventSchema) });
const EvalBenchResultV1Schema = z.object({
  schemaVersion: z.literal(1),
  exportedAt: EvalTimestampSchema,
  bench: z.object({
    id: z.string().uuid(),
    title: z.string().min(1).max(EVAL_MAX_TITLE_CHARS),
    prompt: z.string().min(1).max(EVAL_MAX_PROMPT_CHARS),
    status: EvalBenchStatusSchema,
    createdByUserId: z.string().min(1),
    createdAt: EvalTimestampSchema,
    updatedAt: EvalTimestampSchema,
    completedAt: EvalNullableTimestampSchema,
    startedAt: EvalNullableTimestampSchema.optional(),
    deadlineAt: EvalNullableTimestampSchema.optional(),
    costCapUnverified: z.boolean().optional(),
  }),
  participants: z.array(
    z.object({
      id: z.string().uuid(),
      position: z.number().int().nonnegative(),
      target: EvalParticipantTargetSchema,
      label: z.string().min(1),
      createdAt: EvalTimestampSchema,
      attempts: z.array(EvalResultAttemptSchema),
    }),
  ),
  verdict: EvalVerdictSchema,
});
export type EvalBenchResultV1 = z.infer<typeof EvalBenchResultV1Schema>;
export const EvalBenchResultV2Schema = z.lazy(() => EvalExperimentReportSchema);
export type EvalBenchResultV2 = z.infer<typeof EvalBenchResultV2Schema>;
export const EvalBenchResultSchema = z.union([EvalBenchResultV1Schema, EvalBenchResultV2Schema]);
export type EvalBenchResult = z.infer<typeof EvalBenchResultSchema>;
