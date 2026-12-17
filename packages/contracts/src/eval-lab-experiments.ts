import { z } from 'zod';
import { EVAL_MAX_NOTES_CHARS, EvalRunViewSchema } from './eval-bench.ts';
import {
  EVAL_MAX_ARTIFACT_TEXT_BYTES,
  EVAL_MAX_JUDGE_RATIONALE_CHARS,
  EvalArtifactIdSchema,
  EvalGraderKindSchema,
  EvalJsonValueSchema,
  EvalLabTimestampSchema,
  EvalRelativePathSchema,
  EvalScoreIdSchema,
  EvalSha256Schema,
  EvalTrialIdSchema,
} from './eval-lab-base.ts';

export const EvalTrialViewSchema = z.lazy(() =>
  z
    .object({
      id: EvalTrialIdSchema,
      participantId: z.string().uuid(),
      caseId: z.string().min(1),
      repeatIndex: z.number().int().positive(),
      createdAt: EvalLabTimestampSchema,
      latestRun: EvalRunViewSchema.nullable(),
      runCount: z.number().int().nonnegative(),
    })
    .strict(),
);
export type EvalTrialView = z.infer<typeof EvalTrialViewSchema>;

export const EvalScoreViewSchema = z
  .object({
    id: EvalScoreIdSchema,
    trialId: EvalTrialIdSchema,
    runId: z.string().uuid(),
    criterionKey: z.string().min(1).max(64),
    graderKind: EvalGraderKindSchema,
    graderId: z.string().min(1),
    graderVersion: z.string().min(1),
    passed: z.boolean().nullable(),
    score: z.number().min(0).max(1).nullable(),
    confidence: z.number().min(0).max(1).nullable(),
    rationale: z.string().max(EVAL_MAX_JUDGE_RATIONALE_CHARS),
    evidence: EvalJsonValueSchema,
    provenance: EvalJsonValueSchema,
    createdAt: EvalLabTimestampSchema,
  })
  .strict();
export type EvalScoreView = z.infer<typeof EvalScoreViewSchema>;
export const EvalEffectiveCriterionScoreSchema = z.lazy(() =>
  z
    .object({
      criterionKey: z.string().min(1).max(64),
      weight: z.number().positive(),
      required: z.boolean(),
      pending: z.boolean(),
      effective: EvalScoreViewSchema.nullable(),
      scores: z.array(EvalScoreViewSchema),
    })
    .strict(),
);
export type EvalEffectiveCriterionScore = z.infer<typeof EvalEffectiveCriterionScoreSchema>;
export const EvalTrialScoreSummarySchema = z
  .object({
    passed: z.boolean().nullable(),
    score: z.number().min(0).max(1).nullable(),
    pending: z.boolean(),
    criteria: z.array(EvalEffectiveCriterionScoreSchema),
  })
  .strict();
export type EvalTrialScoreSummary = z.infer<typeof EvalTrialScoreSummarySchema>;
export const EvalScoreSchema = EvalScoreViewSchema.extend({
  orgId: z.string().min(1),
  benchId: z.string().uuid(),
  participantId: z.string().uuid(),
  caseId: z.string().min(1),
  repeatIndex: z.number().int().positive(),
}).strict();
export type EvalScore = z.infer<typeof EvalScoreSchema>;
export const RecordHumanEvalScoreBodySchema = z.lazy(() =>
  z
    .object({
      criterionKey: z.string().min(1).max(64),
      passed: z.boolean().optional(),
      score: z.number().min(0).max(1).optional(),
      notes: z.string().max(EVAL_MAX_NOTES_CHARS),
    })
    .strict()
    .superRefine((body, ctx) => {
      if (body.passed === undefined && body.score === undefined) {
        ctx.addIssue({ code: 'custom', path: ['passed'], message: 'score_or_passed_required' });
      }
    }),
);
export type RecordHumanEvalScoreBody = z.infer<typeof RecordHumanEvalScoreBodySchema>;

export const EvalArtifactKindSchema = z.enum(['patch', 'file', 'manifest']);
export type EvalArtifactKind = z.infer<typeof EvalArtifactKindSchema>;
export const EvalTrialArtifactSchema = z
  .object({
    id: EvalArtifactIdSchema,
    orgId: z.string().min(1),
    benchId: z.string().uuid(),
    trialId: EvalTrialIdSchema,
    runId: z.string().uuid(),
    kind: EvalArtifactKindSchema,
    path: EvalRelativePathSchema,
    sha256: EvalSha256Schema,
    sizeBytes: z.number().int().nonnegative(),
    contentText: z.string().max(EVAL_MAX_ARTIFACT_TEXT_BYTES).nullable(),
    truncated: z.boolean(),
    createdAt: EvalLabTimestampSchema,
  })
  .strict();
export type EvalTrialArtifact = z.infer<typeof EvalTrialArtifactSchema>;
export const EvalTrialArtifactViewSchema = EvalTrialArtifactSchema.omit({
  orgId: true,
  benchId: true,
});
export type EvalTrialArtifactView = z.infer<typeof EvalTrialArtifactViewSchema>;
