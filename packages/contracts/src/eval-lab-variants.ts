import { z } from 'zod';
import { AgentLevelSchema, AgentSourceLevelSchema } from './agent.ts';
import { AgentHooksSchema } from './agent-hooks.ts';
import { AgentModelRefSchema } from './agent-model.ts';
import { EVAL_MAX_TITLE_CHARS } from './eval-bench.ts';
import { EvalParticipantTargetSchema } from './eval-external.ts';
import {
  EVAL_LAB_MAX_CONCURRENCY,
  EVAL_MAX_PATCH_JSON_CHARS,
  EVAL_MAX_TRIALS_PER_EXPERIMENT,
  EVAL_MAX_VARIANT_INSTRUCTIONS_CHARS,
  EVAL_MAX_VARIANT_NAME_CHARS,
  EvalHashSchema,
  EvalIsolationKindSchema,
  EvalJsonValueSchema,
  EvalLabTimestampSchema,
  EvalPromotionIdSchema,
  EvalRepeatCountSchema,
  EvalSuiteIdSchema,
  EvalVariantIdSchema,
  isForbiddenEvalLabConfigKey,
  safeRecord,
} from './eval-lab-base.ts';
import { WorkspaceRefSchema } from './workspace-ref.ts';

export const EvalVariantSourceKindSchema = z.enum(['agent', 'base', 'variant']);
export type EvalVariantSourceKind = z.infer<typeof EvalVariantSourceKindSchema>;
export const EvalVariantSnapshotSchema = z
  .object({
    instructions: z.string().max(EVAL_MAX_VARIANT_INSTRUCTIONS_CHARS),
    role: z.string().trim().min(1),
    level: AgentLevelSchema,
    parentId: z.string().uuid().nullable(),
    executionProfileId: z.string().min(1).nullable(),
    defaultModeId: z.string().min(1).nullable(),
    defaultWorkspaceRef: WorkspaceRefSchema.nullable(),
    sharedSourceIds: z.array(z.string().min(1)),
    sourceLevels: z.record(z.string().min(1), AgentSourceLevelSchema),
    secretNames: z.array(z.string().min(1)),
    skills: z.array(z.string().min(1)),
    mcpServers: z.array(z.string().min(1)),
    enabledPlugins: z.record(z.string().min(1), z.boolean()),
    budgetUsdDaily: z.number().nonnegative().nullable(),
    config: safeRecord(EvalJsonValueSchema),
    hooks: AgentHooksSchema,
  })
  .strict();
export type EvalVariantSnapshot = z.infer<typeof EvalVariantSnapshotSchema>;

export const EvalVariantPatchSchema = z
  .object({
    instructions: z.string().max(EVAL_MAX_VARIANT_INSTRUCTIONS_CHARS).optional(),
    role: z.string().trim().min(1).optional(),
    model: AgentModelRefSchema.optional(),
    skills: z.array(z.string().trim().min(1)).optional(),
    tools: z.array(z.string().trim().min(1)).optional(),
    packs: safeRecord(EvalJsonValueSchema).optional(),
    defaultModeId: z.string().min(1).nullable().optional(),
    budgetUsdDaily: z.number().nonnegative().nullable().optional(),
    executionProfileId: z.string().min(1).nullable().optional(),
    defaultWorkspaceRef: WorkspaceRefSchema.nullable().optional(),
    configPatch: safeRecord(EvalJsonValueSchema).optional(),
  })
  .strict()
  .superRefine((patch, ctx) => {
    if (JSON.stringify(patch).length > EVAL_MAX_PATCH_JSON_CHARS) {
      ctx.addIssue({ code: 'custom', path: [], message: 'patch_too_large' });
    }
    for (const field of ['packs', 'configPatch'] as const) {
      for (const key of Object.keys(patch[field] ?? {})) {
        if (isForbiddenEvalLabConfigKey(key)) {
          ctx.addIssue({ code: 'custom', path: [field, key], message: 'forbidden_patch_key' });
        }
      }
    }
  });
export type EvalVariantPatch = z.infer<typeof EvalVariantPatchSchema>;

export const EvalVariantSchema = z
  .object({
    id: EvalVariantIdSchema,
    orgId: z.string().min(1),
    name: z.string().min(1).max(EVAL_MAX_VARIANT_NAME_CHARS),
    hash: EvalHashSchema,
    sourceKind: EvalVariantSourceKindSchema,
    sourceAgentId: z.string().uuid().nullable(),
    baseVariantId: EvalVariantIdSchema.nullable(),
    patch: EvalVariantPatchSchema.nullable(),
    snapshot: EvalVariantSnapshotSchema,
    createdByUserId: z.string().min(1),
    createdAt: EvalLabTimestampSchema,
  })
  .strict();
export type EvalVariant = z.infer<typeof EvalVariantSchema>;
export const EvalVariantViewSchema = EvalVariantSchema.omit({ orgId: true });
export type EvalVariantView = z.infer<typeof EvalVariantViewSchema>;
export const EvalVariantListResponseSchema = z.object({ items: z.array(EvalVariantViewSchema) });
export type EvalVariantListResponse = z.infer<typeof EvalVariantListResponseSchema>;

export const EvalVariantDiffChangeSchema = z
  .object({
    field: z.string().min(1),
    kind: z.enum(['added', 'removed', 'changed']),
    before: EvalJsonValueSchema.optional(),
    after: EvalJsonValueSchema.optional(),
  })
  .strict();
export type EvalVariantDiffChange = z.infer<typeof EvalVariantDiffChangeSchema>;
export const EvalVariantDiffSchema = z
  .object({
    variantId: EvalVariantIdSchema,
    base: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('agent'), agentId: z.string().uuid() }).strict(),
      z.object({ kind: z.literal('variant'), variantId: EvalVariantIdSchema }).strict(),
      z.object({ kind: z.literal('base') }).strict(),
    ]),
    changes: z.array(EvalVariantDiffChangeSchema),
  })
  .strict();
export type EvalVariantDiff = z.infer<typeof EvalVariantDiffSchema>;

export const EvalVariantSourceRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('agent'), agentId: z.string().uuid() }).strict(),
  z.object({ kind: z.literal('variant'), variantId: EvalVariantIdSchema }).strict(),
  z.object({ kind: z.literal('base') }).strict(),
]);
export type EvalVariantSourceRef = z.infer<typeof EvalVariantSourceRefSchema>;
export const CreateEvalVariantBodySchema = z
  .object({
    name: z.string().trim().min(1).max(EVAL_MAX_VARIANT_NAME_CHARS),
    source: EvalVariantSourceRefSchema,
    patch: EvalVariantPatchSchema.optional(),
  })
  .strict();
export type CreateEvalVariantBody = z.infer<typeof CreateEvalVariantBodySchema>;

export const EvalPromotionTargetKindSchema = z.enum(['existing', 'new']);
export type EvalPromotionTargetKind = z.infer<typeof EvalPromotionTargetKindSchema>;
export const EvalPromotionSchema = z
  .object({
    id: EvalPromotionIdSchema,
    orgId: z.string().min(1),
    variantId: EvalVariantIdSchema,
    targetKind: EvalPromotionTargetKindSchema,
    targetAgentId: z.string().uuid().nullable(),
    createdAgentId: z.string().uuid().nullable(),
    promotedByUserId: z.string().min(1),
    createdAt: EvalLabTimestampSchema,
  })
  .strict();
export type EvalPromotion = z.infer<typeof EvalPromotionSchema>;
export const EvalPromotionViewSchema = EvalPromotionSchema.omit({ orgId: true });
export type EvalPromotionView = z.infer<typeof EvalPromotionViewSchema>;
export const EvalPromotionListResponseSchema = z.object({
  items: z.array(EvalPromotionViewSchema),
});
export type EvalPromotionListResponse = z.infer<typeof EvalPromotionListResponseSchema>;
export const PromoteEvalVariantBodySchema = z
  .object({
    target: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('existing'), agentId: z.string().uuid() }).strict(),
      z
        .object({
          kind: z.literal('new'),
          name: z.string().trim().min(1).max(200),
          role: z.string().trim().min(1).optional(),
          level: AgentLevelSchema.optional(),
          departmentId: z.string().uuid().nullable().optional(),
        })
        .strict(),
    ]),
    confirm: z.literal(true),
  })
  .strict();
export type PromoteEvalVariantBody = z.infer<typeof PromoteEvalVariantBodySchema>;
export const PromoteEvalVariantResponseSchema = z
  .object({
    variantId: EvalVariantIdSchema,
    agentId: z.string().uuid(),
    promotionId: EvalPromotionIdSchema,
  })
  .strict();
export type PromoteEvalVariantResponse = z.infer<typeof PromoteEvalVariantResponseSchema>;

export const EvalExperimentOptionsSchema = z
  .object({
    seed: z.number().int().optional(),
    temperature: z.number().min(0).max(2).optional(),
    concurrency: z.number().int().min(1).max(EVAL_LAB_MAX_CONCURRENCY).optional(),
  })
  .strict();
export const EvalExperimentOriginKindSchema = z.enum(['user', 'agent']);
export type EvalExperimentOptions = z.infer<typeof EvalExperimentOptionsSchema>;
export const EvalExperimentBudgetSchema = z
  .object({
    maxTrials: z.number().int().positive().max(EVAL_MAX_TRIALS_PER_EXPERIMENT).optional(),
    maxDurationMs: z.number().int().positive().optional(),
    maxCostUsd: z.number().nonnegative().optional(),
  })
  .strict();
export type EvalExperimentBudget = z.infer<typeof EvalExperimentBudgetSchema>;
export type EvalExperimentOriginKind = z.infer<typeof EvalExperimentOriginKindSchema>;
export const EvalExperimentOriginSchema = z
  .object({
    kind: EvalExperimentOriginKindSchema,
    agentId: z.string().uuid().nullable(),
    threadId: z.string().uuid().nullable(),
    runId: z.string().uuid().nullable(),
  })
  .strict()
  .default({ kind: 'user', agentId: null, threadId: null, runId: null });
export type EvalExperimentOrigin = z.infer<typeof EvalExperimentOriginSchema>;

export const EvalExperimentViewSchema = z
  .object({
    variantCount: z.number().int().nonnegative(),
    trialCount: z.number().int().nonnegative(),
    completedTrialCount: z.number().int().nonnegative(),
    runningTrialCount: z.number().int().nonnegative(),
    queuedTrialCount: z.number().int().nonnegative(),
    failedTrialCount: z.number().int().nonnegative(),
    participants: z.array(
      z
        .object({
          participantId: z.string().uuid(),
          label: z.string().min(1),
          variantId: EvalVariantIdSchema.nullable(),
          variantHash: EvalHashSchema.nullable(),
          isolation: EvalIsolationKindSchema,
          trialCount: z.number().int().nonnegative(),
          completedTrialCount: z.number().int().nonnegative(),
          queuedRunCount: z.number().int().nonnegative(),
          activeRunCount: z.number().int().nonnegative(),
        })
        .strict(),
    ),
  })
  .strict();
export type EvalExperimentView = z.infer<typeof EvalExperimentViewSchema>;

export const EvalExperimentSuiteSourceSchema = z.union([
  z
    .object({
      presetKey: z.string().min(1).max(64),
      version: z.number().int().positive().optional(),
    })
    .strict(),
  z
    .object({ suiteId: EvalSuiteIdSchema, version: z.number().int().positive().optional() })
    .strict(),
]);
export type EvalExperimentSuiteSource = z.infer<typeof EvalExperimentSuiteSourceSchema>;
export const EvalExperimentVariantInputSchema = z.union([
  z
    .object({ label: z.string().trim().min(1).max(120).optional(), variantId: EvalVariantIdSchema })
    .strict(),
  z
    .object({
      label: z.string().trim().min(1).max(120).optional(),
      sourceAgentId: z.string().uuid(),
      patch: EvalVariantPatchSchema.optional(),
    })
    .strict(),
]);
export type EvalExperimentVariantInput = z.infer<typeof EvalExperimentVariantInputSchema>;
export const EvalExperimentParticipantInputSchema = z
  .object({
    label: z.string().trim().min(1).max(120).optional(),
    target: EvalParticipantTargetSchema,
  })
  .strict();
export type EvalExperimentParticipantInput = z.infer<typeof EvalExperimentParticipantInputSchema>;
export const CreateEvalExperimentBodySchema = z.lazy(() =>
  z
    .object({
      title: z.string().trim().min(1).max(EVAL_MAX_TITLE_CHARS),
      suite: EvalExperimentSuiteSourceSchema,
      variants: z.array(EvalExperimentVariantInputSchema).optional(),
      participants: z.array(EvalExperimentParticipantInputSchema).optional(),
      repeatCount: EvalRepeatCountSchema.optional(),
      options: EvalExperimentOptionsSchema.optional(),
      budget: EvalExperimentBudgetSchema.optional(),
      iterationOfBenchId: z.string().uuid().nullable().optional(),
    })
    .strict()
    .superRefine((body, ctx) => {
      if ((body.variants?.length ?? 0) + (body.participants?.length ?? 0) === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['variants'],
          message: 'at_least_one_participant_required',
        });
      }
    }),
);
export type CreateEvalExperimentBody = z.infer<typeof CreateEvalExperimentBodySchema>;
