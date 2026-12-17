import { z } from 'zod';
import { EvalRunStatusSchema } from './eval-bench.ts';
import { EvalOutcomeCountsSchema, EvalTrialTimelineSchema } from './eval-lab-analysis.ts';
import {
  EVAL_MAX_DIAGNOSIS_PATCH_CHARS,
  EvalHashSchema,
  EvalIsolationKindSchema,
  EvalRelativePathSchema,
  EvalSha256Schema,
  EvalTrialIdSchema,
  EvalVariantIdSchema,
} from './eval-lab-base.ts';

export const EvalArtifactManifestEntrySchema = z
  .object({
    path: EvalRelativePathSchema,
    sha256: EvalSha256Schema,
    sizeBytes: z.number().int().nonnegative(),
    executable: z.boolean(),
  })
  .strict();
export type EvalArtifactManifestEntry = z.infer<typeof EvalArtifactManifestEntrySchema>;
export const EvalArtifactManifestChangeSchema = z
  .object({
    path: EvalRelativePathSchema,
    leftSha256: EvalSha256Schema,
    rightSha256: EvalSha256Schema,
  })
  .strict();
export type EvalArtifactManifestChange = z.infer<typeof EvalArtifactManifestChangeSchema>;
export const EvalArtifactManifestDiffSchema = z
  .object({
    added: z.array(EvalArtifactManifestEntrySchema),
    removed: z.array(EvalArtifactManifestEntrySchema),
    changed: z.array(EvalArtifactManifestChangeSchema),
    unchangedCount: z.number().int().nonnegative(),
    manifestEqual: z.boolean(),
  })
  .strict();
export type EvalArtifactManifestDiff = z.infer<typeof EvalArtifactManifestDiffSchema>;
export const EvalArtifactPatchSummarySchema = z
  .object({
    present: z.boolean(),
    sha256: EvalSha256Schema.nullable(),
    lines: z.number().int().nonnegative(),
    addedLines: z.number().int().nonnegative(),
    removedLines: z.number().int().nonnegative(),
    truncated: z.boolean(),
    text: z.string().max(EVAL_MAX_DIAGNOSIS_PATCH_CHARS).nullable(),
  })
  .strict();
export type EvalArtifactPatchSummary = z.infer<typeof EvalArtifactPatchSummarySchema>;
export const EvalArtifactDiffSchema = z
  .object({
    manifest: EvalArtifactManifestDiffSchema,
    leftPatch: EvalArtifactPatchSummarySchema,
    rightPatch: EvalArtifactPatchSummarySchema,
    patchEqual: z.boolean(),
  })
  .strict();
export type EvalArtifactDiff = z.infer<typeof EvalArtifactDiffSchema>;
export const EvalTimelineDivergenceSchema = z
  .object({
    eventIndex: z.number().int().nonnegative(),
    leftSeq: z.number().int().positive().nullable(),
    rightSeq: z.number().int().positive().nullable(),
    reason: z.string().min(1).max(120),
  })
  .strict();
export type EvalTimelineDivergence = z.infer<typeof EvalTimelineDivergenceSchema>;
export const EvalCompareOutcomeSchema = z.enum(['passed', 'failed', 'run_failed', 'pending']);
export type EvalCompareOutcome = z.infer<typeof EvalCompareOutcomeSchema>;
export const EvalCompareParticipantSchema = z
  .object({
    participantId: z.string().uuid(),
    label: z.string().min(1),
    variantId: EvalVariantIdSchema.nullable(),
    variantHash: EvalHashSchema.nullable(),
    isolation: EvalIsolationKindSchema,
  })
  .strict();
export type EvalCompareParticipant = z.infer<typeof EvalCompareParticipantSchema>;
export const EvalCompareTrialSchema = z.lazy(() =>
  z
    .object({
      trialId: EvalTrialIdSchema,
      participantId: z.string().uuid(),
      repeatIndex: z.number().int().positive(),
      outcome: EvalCompareOutcomeSchema,
      runStatus: EvalRunStatusSchema.nullable(),
      score: z.number().min(0).max(1).nullable(),
      passed: z.boolean().nullable(),
    })
    .strict(),
);
export type EvalCompareTrial = z.infer<typeof EvalCompareTrialSchema>;
export const EvalCompareRowSchema = z
  .object({
    caseId: z.string().min(1),
    outcomesByParticipant: z.record(z.string(), EvalOutcomeCountsSchema),
    trials: z.array(EvalCompareTrialSchema),
  })
  .strict();
export type EvalCompareRow = z.infer<typeof EvalCompareRowSchema>;
export const EvalCompareAggregateDeltaSchema = z
  .object({
    participantId: z.string().uuid(),
    vsParticipantId: z.string().uuid(),
    successRateDelta: z.number().nullable(),
    scoreMeanDelta: z.number().nullable(),
    costDelta: z.number().nullable(),
    stepsDelta: z.number().nullable(),
    wallTimeMsDelta: z.number().nullable(),
    toolErrorsDelta: z.number().nullable(),
    artifactStabilityDelta: z.number().nullable(),
  })
  .strict();
export type EvalCompareAggregateDelta = z.infer<typeof EvalCompareAggregateDeltaSchema>;
export const EvalCompareTimelineSchema = z
  .object({
    caseId: z.string().min(1),
    participantId: z.string().uuid(),
    trialId: EvalTrialIdSchema,
    repeatIndex: z.number().int().positive(),
    timeline: EvalTrialTimelineSchema,
  })
  .strict();
export type EvalCompareTimeline = z.infer<typeof EvalCompareTimelineSchema>;
export const EvalCompareDivergenceSchema = z
  .object({
    caseId: z.string().min(1),
    baseParticipantId: z.string().uuid(),
    baseTrialId: EvalTrialIdSchema,
    otherParticipantId: z.string().uuid(),
    otherTrialId: EvalTrialIdSchema,
    divergence: EvalTimelineDivergenceSchema.nullable(),
  })
  .strict();
export type EvalCompareDivergence = z.infer<typeof EvalCompareDivergenceSchema>;
export const EvalCompareArtifactDiffSchema = z
  .object({
    caseId: z.string().min(1),
    baseParticipantId: z.string().uuid(),
    baseTrialId: EvalTrialIdSchema,
    otherParticipantId: z.string().uuid(),
    otherTrialId: EvalTrialIdSchema,
    diff: EvalArtifactDiffSchema,
  })
  .strict();
export type EvalCompareArtifactDiff = z.infer<typeof EvalCompareArtifactDiffSchema>;
export const EvalCompareVariantsResponseSchema = z
  .object({
    benchId: z.string().uuid(),
    baselineParticipantId: z.string().uuid().nullable(),
    participants: z.array(EvalCompareParticipantSchema),
    rows: z.array(EvalCompareRowSchema),
    aggregateDeltas: z.array(EvalCompareAggregateDeltaSchema),
    timelines: z.array(EvalCompareTimelineSchema),
    divergences: z.array(EvalCompareDivergenceSchema),
    artifactDiffs: z.array(EvalCompareArtifactDiffSchema),
    notes: z.array(z.string().min(1)),
  })
  .strict();
export type EvalCompareVariantsResponse = z.infer<typeof EvalCompareVariantsResponseSchema>;
