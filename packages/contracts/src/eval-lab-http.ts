import { z } from 'zod';
import {
  EVAL_MAX_TRACE_EVENTS,
  EVAL_TRACE_DEFAULT_EVENTS,
  EvalLabIdSchema,
  EvalTrialIdSchema,
  parseEvalFromSeqValue,
} from './eval-lab-base.ts';
import {
  CreateEvalSuiteBodySchema,
  CreateEvalSuiteVersionBodySchema,
  DuplicateEvalSuiteBodySchema,
  EvalPresetsResponseSchema,
  EvalSuitesResponseSchema,
  ForkEvalPresetBodySchema,
  GetEvalSuiteResponseSchema,
  ImportEvalSuiteBodySchema,
} from './eval-lab-core.ts';
import { EvalScoreViewSchema, EvalTrialScoreSummarySchema } from './eval-lab-experiments.ts';

export type {
  CreateEvalSuiteBody,
  CreateEvalSuiteVersionBody,
  DuplicateEvalSuiteBody,
  EvalPresetsResponse,
  EvalSuitesResponse,
  ForkEvalPresetBody,
  GetEvalSuiteResponse,
} from './eval-lab-core.ts';
export {
  CreateEvalSuiteBodySchema,
  CreateEvalSuiteVersionBodySchema,
  DuplicateEvalSuiteBodySchema,
  EvalPresetsResponseSchema,
  EvalSuitesResponseSchema,
  ForkEvalPresetBodySchema,
  GetEvalSuiteResponseSchema,
  ImportEvalSuiteBodySchema,
};

export const EvalSuiteExportQuerySchema = z
  .object({
    version: z.coerce.number().int().positive().optional(),
  })
  .strict();
export type EvalSuiteExportQuery = z.infer<typeof EvalSuiteExportQuerySchema>;

export const EvalVariantListQuerySchema = z
  .object({ sourceAgentId: z.string().uuid().optional() })
  .strict();
export type EvalVariantListQuery = z.infer<typeof EvalVariantListQuerySchema>;

export const GradeEvalTrialBodySchema = z.object({ trialId: EvalTrialIdSchema }).strict();
export type GradeEvalTrialBody = z.infer<typeof GradeEvalTrialBodySchema>;
export const EvalGradeSkipReasonSchema = z.enum([
  'auto_scores_exist',
  'run_not_completed',
  'no_criteria',
  'judge_unavailable',
  'no_scores',
]);
export type EvalGradeSkipReason = z.infer<typeof EvalGradeSkipReasonSchema>;
export const EvalGradeTrialResultSchema = z
  .object({
    benchId: z.string().uuid(),
    trialId: EvalTrialIdSchema,
    runId: z.string().uuid(),
    graded: z.boolean(),
    skippedReason: EvalGradeSkipReasonSchema.nullable(),
    judgeUnavailable: z.boolean(),
    scores: z.array(EvalScoreViewSchema),
  })
  .strict();
export type EvalGradeTrialResult = z.infer<typeof EvalGradeTrialResultSchema>;
export const GradeEvalTrialResponseSchema = z
  .object({
    benchId: z.string().uuid(),
    gradedCount: z.number().int().nonnegative(),
    skippedCount: z.number().int().nonnegative(),
    results: z.array(EvalGradeTrialResultSchema),
  })
  .strict();
export type GradeEvalTrialResponse = z.infer<typeof GradeEvalTrialResponseSchema>;

export const EvalTrialScoresViewSchema = z
  .object({
    trialId: EvalTrialIdSchema,
    participantId: z.string().uuid(),
    caseId: z.string().min(1),
    repeatIndex: z.number().int().positive(),
    runId: z.string().uuid().nullable(),
    scores: z.array(EvalScoreViewSchema),
    summary: EvalTrialScoreSummarySchema,
  })
  .strict();
export type EvalTrialScoresView = z.infer<typeof EvalTrialScoresViewSchema>;
export const EvalTrialScoresResponseSchema = z
  .object({ benchId: z.string().uuid(), trials: z.array(EvalTrialScoresViewSchema) })
  .strict();
export type EvalTrialScoresResponse = z.infer<typeof EvalTrialScoresResponseSchema>;

export const EvalTrialTraceQuerySchema = z
  .object({
    fromSeq: z.unknown().optional().transform(parseEvalFromSeqValue),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(EVAL_MAX_TRACE_EVENTS)
      .default(EVAL_TRACE_DEFAULT_EVENTS),
  })
  .strict();
export type EvalTrialTraceQuery = z.infer<typeof EvalTrialTraceQuerySchema>;

function parseParticipantIdList(value: unknown): string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  let raw: unknown[] = [];
  if (typeof value === 'string') {
    raw = [value];
  } else if (Array.isArray(value)) {
    raw = value;
  }
  const ids = raw
    .flatMap((entry) => (typeof entry === 'string' ? entry.split(',') : []))
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  return ids.length === 0 ? undefined : ids;
}

export const CompareEvalVariantsQuerySchema = z
  .object({
    participantIds: z
      .unknown()
      .optional()
      .transform(parseParticipantIdList)
      .pipe(z.array(EvalLabIdSchema).optional()),
  })
  .strict();
export type CompareEvalVariantsQuery = z.infer<typeof CompareEvalVariantsQuerySchema>;
