import { z } from 'zod';
import { EvalCostBasisSchema } from './eval-bench.ts';
import {
  EvalFailureTaxonomySchema,
  EvalOutcomeCountsSchema,
  EvalScorecardSchema,
} from './eval-lab-analysis.ts';
import {
  EVAL_MAX_CASES_PER_SUITE,
  EvalHashSchema,
  EvalLabTimestampSchema,
  EvalVariantIdSchema,
} from './eval-lab-base.ts';

const EvalScorecardMetricSchema = z
  .object({
    mean: z.number().nullable(),
    median: z.number().nullable(),
    stddev: z.number().nullable(),
    count: z.number().int().nonnegative(),
  })
  .strict();
export type EvalScorecardMetric = z.infer<typeof EvalScorecardMetricSchema>;

export const EvalScorecardPayloadSchema = z
  .object({
    schemaVersion: z.literal(1),
    contentHash: EvalHashSchema,
    label: z.string().trim().min(1).max(120),
    benchId: z.string().uuid(),
    title: z.string().min(1).max(120),
    suite: z
      .object({
        key: z.string().min(1).max(120),
        version: z.number().int().positive(),
        hash: EvalHashSchema,
        name: z.string().min(1).max(120),
      })
      .strict(),
    variant: z
      .object({
        id: EvalVariantIdSchema,
        hash: EvalHashSchema,
        agentId: z.string().uuid().nullable(),
        participantId: z.string().uuid(),
      })
      .strict(),
    summary: z
      .object({
        trialCount: z.number().int().nonnegative(),
        outcomes: EvalOutcomeCountsSchema,
        successRate: z.number().min(0).max(1).nullable(),
        score: z
          .object({
            mean: z.number(),
            median: z.number(),
            stddev: z.number(),
          })
          .strict()
          .nullable(),
        stability: z
          .object({
            consistentCases: z.number().int().nonnegative(),
            casesWithRepeats: z.number().int().nonnegative(),
            fraction: z.number().min(0).max(1).nullable(),
          })
          .strict(),
        flakyCaseCount: z.number().int().nonnegative(),
        metrics: z
          .object({
            steps: EvalScorecardMetricSchema,
            wallTimeMs: EvalScorecardMetricSchema,
            toolCalls: EvalScorecardMetricSchema,
            toolErrors: EvalScorecardMetricSchema,
            totalTokens: EvalScorecardMetricSchema,
            cost: z
              .object({
                usd: z.number().nullable(),
                known: z.number().int().nonnegative(),
                total: z.number().int().nonnegative(),
                basis: EvalCostBasisSchema,
              })
              .strict(),
          })
          .strict(),
        artifactStability: z
          .object({
            manifestFraction: z.number().min(0).max(1).nullable(),
            finalTextFraction: z.number().min(0).max(1).nullable(),
          })
          .strict(),
      })
      .strict(),
    cases: z
      .array(
        z
          .object({
            caseId: z.string().min(1).max(64),
            outcomes: EvalOutcomeCountsSchema,
            passRate: z.number().min(0).max(1).nullable(),
            stable: z.boolean(),
          })
          .strict(),
      )
      .max(EVAL_MAX_CASES_PER_SUITE),
    failureReasons: z
      .array(
        z
          .object({
            code: EvalFailureTaxonomySchema,
            count: z.number().int().positive(),
          })
          .strict(),
      )
      .max(12),
    sourceReport: z
      .object({
        schemaVersion: z.literal(2),
        exportedAt: EvalLabTimestampSchema,
        deepLink: z.string().min(1).max(300),
      })
      .strict(),
  })
  .strict();
export type EvalScorecardPayload = z.infer<typeof EvalScorecardPayloadSchema>;

export const PublishEvalScorecardBodySchema = z
  .object({
    participantId: z.string().uuid().optional(),
    variantId: EvalVariantIdSchema.optional(),
    label: z.string().trim().min(1).max(120).optional(),
  })
  .strict();
export type PublishEvalScorecardBody = z.infer<typeof PublishEvalScorecardBodySchema>;

export const PublishEvalScorecardResponseSchema = EvalScorecardSchema;
export type PublishEvalScorecardResponse = z.infer<typeof PublishEvalScorecardResponseSchema>;

export const EvalScorecardSummarySchema = EvalScorecardSchema.omit({
  orgId: true,
  scorecard: true,
});
export type EvalScorecardSummary = z.infer<typeof EvalScorecardSummarySchema>;

export const EvalScorecardsResponseSchema = z
  .object({ items: z.array(EvalScorecardSummarySchema) })
  .strict();
export type EvalScorecardsResponse = z.infer<typeof EvalScorecardsResponseSchema>;

export const EvalScorecardListQuerySchema = z
  .object({
    agentId: z.string().uuid().optional(),
    variantHash: EvalHashSchema.optional(),
    suiteKey: z.string().min(1).max(120).optional(),
  })
  .strict();
export type EvalScorecardListQuery = z.infer<typeof EvalScorecardListQuerySchema>;

export const GetEvalScorecardResponseSchema = EvalScorecardSchema;
export type GetEvalScorecardResponse = z.infer<typeof GetEvalScorecardResponseSchema>;
