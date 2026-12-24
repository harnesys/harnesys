import { z } from 'zod';
import {
  EvalBenchSchema,
  EvalCostBasisSchema,
  EvalEventFrameSchema,
  EvalParticipantViewSchema,
  EvalRunViewSchema,
  EvalVerdictSchema,
} from './eval-bench.ts';
import {
  EvalHashSchema,
  EvalIsolationKindSchema,
  EvalJsonValueSchema,
  EvalLabTimestampSchema,
  EvalTrialIdSchema,
  EvalVariantIdSchema,
} from './eval-lab-base.ts';
import { EvalPinnedSuiteSchema } from './eval-lab-core.ts';
import {
  EvalScoreViewSchema,
  EvalTrialArtifactViewSchema,
  EvalTrialScoreSummarySchema,
  EvalTrialViewSchema,
} from './eval-lab-experiments.ts';
import { EvalTrialMemoryNoteSchema, EvalTrialToolCallSchema } from './eval-lab-trace.ts';
import {
  EvalExperimentBudgetSchema,
  EvalExperimentOptionsSchema,
  EvalExperimentOriginSchema,
  EvalVariantViewSchema,
} from './eval-lab-variants.ts';

export const EvalFailureTaxonomySchema = z.enum([
  'run_failed',
  'timed_out',
  'cancelled',
  'no_final_text',
  'missed_check',
  'wrong_tool',
  'tool_loop',
  'tool_errors',
  'context_blowup',
  'artifact_missing',
  'artifact_mismatch',
  'low_judge_score',
]);
export type EvalFailureTaxonomy = z.infer<typeof EvalFailureTaxonomySchema>;
export const EvalDiagnosisHintSchema = z
  .object({
    kind: z.enum(['task_gap', 'variant_instability', 'env_or_grader_signal']),
    message: z.string().min(1).max(400),
    count: z.number().int().positive(),
    trialIds: z.array(EvalTrialIdSchema).max(10),
  })
  .strict();
export type EvalDiagnosisHint = z.infer<typeof EvalDiagnosisHintSchema>;
export const EVAL_TRIAL_PHASES = [
  'understand',
  'explore',
  'edit',
  'verify',
  'respond',
  'failed',
] as const;
export const EvalTrialPhaseSchema = z.enum(EVAL_TRIAL_PHASES);
export type EvalTrialPhase = z.infer<typeof EvalTrialPhaseSchema>;
export const EvalPhaseStatSchema = z
  .object({
    phase: EvalTrialPhaseSchema,
    events: z.number().int().nonnegative(),
    steps: z.number().int().nonnegative(),
    wallTimeMs: z.number().nonnegative(),
    toolCalls: z.number().int().nonnegative(),
    toolErrors: z.number().int().nonnegative(),
  })
  .strict();
export type EvalPhaseStat = z.infer<typeof EvalPhaseStatSchema>;
export const EvalTrialTimelineSchema = z
  .object({
    phases: z.array(EvalPhaseStatSchema),
    totalEvents: z.number().int().nonnegative(),
    steps: z.number().int().nonnegative(),
    wallTimeMs: z.number().nonnegative(),
    toolCalls: z.number().int().nonnegative(),
    toolErrors: z.number().int().nonnegative(),
  })
  .strict();
export type EvalTrialTimeline = z.infer<typeof EvalTrialTimelineSchema>;
export const EvalTrialDiagnosisSchema = z
  .object({
    taxonomy: z.array(
      z
        .object({
          code: EvalFailureTaxonomySchema,
          evidence: z.array(z.string().min(1).max(400)).max(20),
        })
        .strict(),
    ),
    hints: z.array(EvalDiagnosisHintSchema),
    timeline: EvalTrialTimelineSchema,
  })
  .strict();
export type EvalTrialDiagnosis = z.infer<typeof EvalTrialDiagnosisSchema>;
export const EvalExperimentDiagnosisSchema = z
  .object({
    taxonomy: z.array(
      z
        .object({
          code: EvalFailureTaxonomySchema,
          count: z.number().int().positive(),
          exampleTrialIds: z.array(EvalTrialIdSchema).max(5),
        })
        .strict(),
    ),
    hints: z.array(EvalDiagnosisHintSchema),
    costCapUnverified: z.boolean(),
  })
  .strict();
export type EvalExperimentDiagnosis = z.infer<typeof EvalExperimentDiagnosisSchema>;

export const EvalOutcomeCountsSchema = z
  .object({
    passed: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    runFailed: z.number().int().nonnegative(),
    pending: z.number().int().nonnegative(),
  })
  .strict();
export type EvalOutcomeCounts = z.infer<typeof EvalOutcomeCountsSchema>;
const EvalMetricStatSchema = z
  .object({
    mean: z.number().nullable(),
    median: z.number().nullable(),
    stddev: z.number().nullable(),
    count: z.number().int().nonnegative(),
  })
  .strict();
export const EvalCostAggregateSchema = z.lazy(() =>
  z
    .object({
      usd: z.number().nullable(),
      known: z.number().int().nonnegative(),
      total: z.number().int().nonnegative(),
      basis: EvalCostBasisSchema,
    })
    .strict(),
);
export type EvalCostAggregate = z.infer<typeof EvalCostAggregateSchema>;
export const EvalFlakyCaseSchema = z
  .object({
    caseId: z.string().min(1),
    trialIds: z.array(EvalTrialIdSchema),
  })
  .strict();
export type EvalFlakyCase = z.infer<typeof EvalFlakyCaseSchema>;
export const EvalAggregateViewSchema = z
  .object({
    participantId: z.string().uuid(),
    variantId: EvalVariantIdSchema.nullable(),
    label: z.string().min(1),
    isolation: EvalIsolationKindSchema,
    trialCount: z.number().int().nonnegative(),
    outcomes: EvalOutcomeCountsSchema,
    successRate: z.number().min(0).max(1).nullable(),
    score: z
      .object({ mean: z.number(), median: z.number(), stddev: z.number() })
      .strict()
      .nullable(),
    stability: z
      .object({
        consistentCases: z.number().int().nonnegative(),
        casesWithRepeats: z.number().int().nonnegative(),
        fraction: z.number().min(0).max(1).nullable(),
        cases: z.array(
          z
            .object({
              caseId: z.string().min(1),
              outcomes: EvalOutcomeCountsSchema,
              passRate: z.number().min(0).max(1).nullable(),
              passVariance: z.number().min(0).max(1).nullable().default(null),
              stable: z.boolean(),
            })
            .strict(),
        ),
      })
      .strict(),
    metrics: z
      .object({
        steps: EvalMetricStatSchema,
        wallTimeMs: EvalMetricStatSchema,
        toolCalls: EvalMetricStatSchema,
        toolErrors: EvalMetricStatSchema,
        inputTokens: EvalMetricStatSchema,
        outputTokens: EvalMetricStatSchema,
        totalTokens: EvalMetricStatSchema,
        cost: EvalCostAggregateSchema,
      })
      .strict(),
    artifactStability: z
      .object({
        manifestFraction: z.number().min(0).max(1).nullable(),
        finalTextFraction: z.number().min(0).max(1).nullable(),
      })
      .strict(),
    flakyCases: z.array(EvalFlakyCaseSchema).default([]),
    hints: z.array(EvalDiagnosisHintSchema).default([]),
  })
  .strict();
export type EvalAggregateView = z.infer<typeof EvalAggregateViewSchema>;

export const EvalDeterminismSchema = z
  .object({
    seed: z.number().int().nullable(),
    temperature: z.number().nullable(),
    applied: z.literal(false),
    note: z.string().min(1),
  })
  .strict();
export type EvalDeterminism = z.infer<typeof EvalDeterminismSchema>;
export const EvalTrialReportSchema = z.lazy(() =>
  z
    .object({
      trial: EvalTrialViewSchema,
      runs: z.array(EvalRunViewSchema),
      isolation: EvalIsolationKindSchema,
      variantId: EvalVariantIdSchema.nullable(),
      variantHash: z.string().nullable(),
      scores: EvalTrialScoreSummarySchema,
      artifacts: z.array(EvalTrialArtifactViewSchema),
      diagnosis: EvalTrialDiagnosisSchema.nullable(),
    })
    .strict(),
);
export type EvalTrialReport = z.infer<typeof EvalTrialReportSchema>;
export const EvalPendingGradeSchema = z
  .object({
    trialId: EvalTrialIdSchema,
    participantId: z.string().uuid(),
    caseId: z.string().min(1),
    repeatIndex: z.number().int().positive(),
  })
  .strict();
export type EvalPendingGrade = z.infer<typeof EvalPendingGradeSchema>;
export const EvalFlakyCaseSummarySchema = EvalFlakyCaseSchema.extend({
  participantId: z.string().uuid(),
}).strict();
export type EvalFlakyCaseSummary = z.infer<typeof EvalFlakyCaseSummarySchema>;
export const EvalExperimentReportSchema = z.lazy(() =>
  z
    .object({
      schemaVersion: z.literal(2),
      exportedAt: EvalLabTimestampSchema,
      bench: EvalBenchSchema,
      participants: z.array(EvalParticipantViewSchema),
      verdict: EvalVerdictSchema,
      suite: EvalPinnedSuiteSchema.nullable(),
      options: EvalExperimentOptionsSchema,
      budget: EvalExperimentBudgetSchema,
      origin: EvalExperimentOriginSchema,
      determinism: EvalDeterminismSchema,
      variants: z.array(EvalVariantViewSchema),
      trials: z.array(EvalTrialReportSchema),
      scores: z.array(EvalScoreViewSchema),
      artifacts: z.array(EvalTrialArtifactViewSchema),
      aggregates: z.array(EvalAggregateViewSchema),
      flaky: z.array(EvalFlakyCaseSummarySchema).default([]),
      pendingGrades: z.array(EvalPendingGradeSchema).default([]),
      diagnosis: EvalExperimentDiagnosisSchema,
      warnings: z.array(z.string().min(1)),
    })
    .strict(),
);
export type EvalExperimentReport = z.infer<typeof EvalExperimentReportSchema>;
export const EvalTrialTracePageSchema = z
  .object({
    fromSeq: z.number().int().nonnegative(),
    limit: z.number().int().positive(),
    hasMore: z.boolean(),
    nextFromSeq: z.number().int().nonnegative().nullable(),
  })
  .strict();
export type EvalTrialTracePage = z.infer<typeof EvalTrialTracePageSchema>;
export const EvalTrialTraceSchema = z.lazy(() =>
  z
    .object({
      trial: EvalTrialViewSchema,
      run: EvalRunViewSchema.nullable(),
      scores: EvalTrialScoreSummarySchema,
      diagnosis: EvalTrialDiagnosisSchema,
      events: z.array(EvalEventFrameSchema),
      toolCalls: z.array(EvalTrialToolCallSchema).default([]),
      memoryNotes: z.array(EvalTrialMemoryNoteSchema).default([]),
      artifacts: z.array(EvalTrialArtifactViewSchema),
      pagination: EvalTrialTracePageSchema,
    })
    .strict(),
);
export type EvalTrialTrace = z.infer<typeof EvalTrialTraceSchema>;

export const EvalScorecardSchema = z
  .object({
    orgId: z.string().min(1),
    id: z.string().uuid(),
    benchId: z.string().uuid(),
    suiteKey: z.string().min(1),
    suiteVersion: z.number().int().positive(),
    suiteHash: EvalHashSchema,
    variantId: EvalVariantIdSchema,
    variantHash: EvalHashSchema,
    agentId: z.string().uuid().nullable(),
    label: z.string().min(1),
    scorecard: EvalJsonValueSchema,
    publishedByUserId: z.string().min(1),
    publishedAt: EvalLabTimestampSchema,
  })
  .strict();
export type EvalScorecard = z.infer<typeof EvalScorecardSchema>;
