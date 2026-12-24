import { z } from 'zod';
import {
  EVAL_MAX_CASE_TURNS,
  EVAL_MAX_CASES_PER_SUITE,
  EVAL_MAX_CRITERIA_PER_CASE,
  EVAL_MAX_JUDGE_RATIONALE_CHARS,
  EVAL_MAX_PROMPT_CHARS,
  EvalCaseIdSchema,
  EvalCaseLimitsSchema,
  EvalCaseWorkspaceSchema,
  EvalCriterionSchema,
  EvalGraderKindSchema,
  EvalHashSchema,
  EvalJsonValueSchema,
  EvalLabIdSchema,
  EvalLabTimestampSchema,
  EvalMemoryIsolationSchema,
  EvalPresetKeySchema,
  EvalRepeatCountSchema,
  EvalScoringConfigSchema,
  EvalSuiteIdSchema,
  EvalTagsSchema,
} from './eval-lab-base.ts';

interface EvalCaseShapeForValidation {
  prompt?: string;
  turns?: readonly { role: string; text: string }[];
  criteria: readonly { id: string }[];
}

function addCaseShapeIssues(item: EvalCaseShapeForValidation, ctx: z.RefinementCtx): void {
  if ((item.prompt === undefined) === (item.turns === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['prompt'], message: 'prompt_or_turns_required' });
  }
  if (item.turns !== undefined) {
    const totalChars = item.turns.reduce((total, turn) => total + turn.text.length, 0);
    if (totalChars > EVAL_MAX_PROMPT_CHARS) {
      ctx.addIssue({ code: 'custom', path: ['turns'], message: 'turns_too_long' });
    }
    if (!item.turns.some((turn) => turn.role === 'user')) {
      ctx.addIssue({ code: 'custom', path: ['turns'], message: 'user_turn_required' });
    }
  }
  const ids = new Set<string>();
  item.criteria.forEach((entry, index) => {
    if (ids.has(entry.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['criteria', index, 'id'],
        message: 'duplicate_criterion_id',
      });
    }
    ids.add(entry.id);
  });
}

export const EvalTurnRoleSchema = z.literal('user');
export type EvalTurnRole = z.infer<typeof EvalTurnRoleSchema>;
export const EvalTurnSchema = z
  .object({
    role: EvalTurnRoleSchema,
    text: z.string().min(1).max(EVAL_MAX_PROMPT_CHARS),
  })
  .strict();
export type EvalTurn = z.infer<typeof EvalTurnSchema>;
export const EvalTurnsSchema = z.array(EvalTurnSchema).min(1).max(EVAL_MAX_CASE_TURNS);

export const EvalCaseSchema = z.lazy(() =>
  z
    .object({
      id: EvalCaseIdSchema,
      title: z.string().trim().min(1).max(200),
      prompt: z.string().min(1).max(EVAL_MAX_PROMPT_CHARS).optional(),
      turns: EvalTurnsSchema.optional(),
      workspace: EvalCaseWorkspaceSchema,
      limits: EvalCaseLimitsSchema.optional(),
      memory: EvalMemoryIsolationSchema.optional(),
      criteria: z.array(EvalCriterionSchema).max(EVAL_MAX_CRITERIA_PER_CASE),
      tags: EvalTagsSchema,
    })
    .strict()
    .superRefine(addCaseShapeIssues),
);
export type EvalCase = z.infer<typeof EvalCaseSchema>;

export function resolveEvalCaseTurns(item: Pick<EvalCase, 'prompt' | 'turns'>): EvalTurn[] {
  if (item.turns !== undefined) {
    return item.turns;
  }
  return item.prompt === undefined ? [] : [{ role: 'user', text: item.prompt }];
}

export const EvalSuiteRequirementsSchema = z
  .object({
    tools: z.array(z.string().min(1)).optional(),
    skills: z.array(z.string().min(1)).optional(),
    runnerIds: z.array(z.string().min(1).max(64)).optional(),
    workspace: z.boolean().optional(),
  })
  .strict();
export type EvalSuiteRequirements = z.infer<typeof EvalSuiteRequirementsSchema>;
export const EvalSuiteDefinitionSchema = z
  .object({
    schemaVersion: z.literal(1),
    name: z.string().trim().min(1).max(120),
    description: z.string().max(4000),
    tags: EvalTagsSchema,
    defaultRepeats: EvalRepeatCountSchema,
    scoring: EvalScoringConfigSchema,
    requirements: EvalSuiteRequirementsSchema,
    memory: EvalMemoryIsolationSchema.optional(),
    cases: z.array(EvalCaseSchema).min(1).max(EVAL_MAX_CASES_PER_SUITE),
  })
  .strict()
  .superRefine((suite, ctx) => {
    const ids = new Set<string>();
    for (const [index, item] of suite.cases.entries()) {
      if (ids.has(item.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['cases', index, 'id'],
          message: 'duplicate_case_id',
        });
      }
      ids.add(item.id);
    }
  });
export type EvalSuiteDefinition = z.infer<typeof EvalSuiteDefinitionSchema>;

export const EvalSuiteArtifactSchema = z
  .object({
    schemaVersion: z.literal(1),
    kind: z.literal('harnesys.eval-suite'),
    source: z
      .object({
        kind: z.enum(['bundled', 'custom', 'imported']),
        author: z.string().min(1).max(120).optional(),
        exportedAt: EvalLabTimestampSchema,
      })
      .strict(),
    definition: EvalSuiteDefinitionSchema,
  })
  .strict();
export type EvalSuiteArtifact = z.infer<typeof EvalSuiteArtifactSchema>;

export const EvalPinnedSuiteSchema = z
  .object({
    suiteKey: z.string().min(1).max(120),
    suiteId: EvalSuiteIdSchema.nullable(),
    version: z.number().int().positive(),
    hash: EvalHashSchema,
    definition: EvalSuiteDefinitionSchema,
  })
  .strict();
export type EvalPinnedSuite = z.infer<typeof EvalPinnedSuiteSchema>;

export const EvalSuiteSourceKindSchema = z.enum(['custom', 'imported']);
export type EvalSuiteSourceKind = z.infer<typeof EvalSuiteSourceKindSchema>;
export const EvalSuiteSummarySchema = z
  .object({
    id: EvalSuiteIdSchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().max(4000),
    sourceKind: EvalSuiteSourceKindSchema,
    latestVersion: z.number().int().positive(),
    caseCount: z.number().int().positive(),
    tags: EvalTagsSchema,
    requiresCommands: z.boolean(),
    requiresJudge: z.boolean(),
    createdAt: EvalLabTimestampSchema,
    updatedAt: EvalLabTimestampSchema,
  })
  .strict();
export type EvalSuiteSummary = z.infer<typeof EvalSuiteSummarySchema>;
export const EvalSuiteSchema = z
  .object({
    id: EvalSuiteIdSchema,
    orgId: z.string().min(1),
    name: z.string().trim().min(1).max(120),
    description: z.string().max(4000),
    sourceKind: EvalSuiteSourceKindSchema,
    latestVersion: z.number().int().positive(),
    createdByUserId: z.string().min(1),
    createdAt: EvalLabTimestampSchema,
    updatedAt: EvalLabTimestampSchema,
  })
  .strict();
export type EvalSuite = z.infer<typeof EvalSuiteSchema>;
export const EvalSuiteViewSchema = EvalSuiteSchema.omit({ orgId: true });
export type EvalSuiteView = z.infer<typeof EvalSuiteViewSchema>;
export const EvalSuiteVersionSchema = z
  .object({
    id: EvalLabIdSchema,
    orgId: z.string().min(1),
    suiteId: EvalSuiteIdSchema,
    version: z.number().int().positive(),
    hash: EvalHashSchema,
    definition: EvalSuiteDefinitionSchema,
    createdByUserId: z.string().min(1),
    createdAt: EvalLabTimestampSchema,
  })
  .strict();
export type EvalSuiteVersion = z.infer<typeof EvalSuiteVersionSchema>;
export const CreateEvalSuiteInputSchema = z
  .object({
    id: EvalSuiteIdSchema,
    versionId: EvalLabIdSchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().max(4000),
    sourceKind: EvalSuiteSourceKindSchema,
    definition: EvalSuiteDefinitionSchema,
    hash: EvalHashSchema,
    createdByUserId: z.string().min(1),
    createdAt: EvalLabTimestampSchema,
  })
  .strict();
export type CreateEvalSuiteInput = z.infer<typeof CreateEvalSuiteInputSchema>;
export const CreateEvalSuiteVersionInputSchema = z
  .object({
    id: EvalLabIdSchema,
    baseVersion: z.number().int().positive(),
    definition: EvalSuiteDefinitionSchema,
    hash: EvalHashSchema,
    createdByUserId: z.string().min(1),
    createdAt: EvalLabTimestampSchema,
  })
  .strict();
export type CreateEvalSuiteVersionInput = z.infer<typeof CreateEvalSuiteVersionInputSchema>;
export const EvalScoreDraftSchema = z
  .object({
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
  })
  .strict();
export type EvalScoreDraft = z.infer<typeof EvalScoreDraftSchema>;
export const EvalPresetViewSchema = z
  .object({
    key: EvalPresetKeySchema,
    name: z.string().min(1).max(120),
    version: z.number().int().positive(),
    description: z.string().max(4000),
    caseCount: z.number().int().positive(),
    defaultRepeats: EvalRepeatCountSchema,
    tags: EvalTagsSchema,
    requiresJudge: z.boolean(),
    requiresCommands: z.boolean(),
    source: z.literal('bundled'),
    readOnly: z.literal(true),
    hash: EvalHashSchema,
    definition: EvalSuiteDefinitionSchema,
  })
  .strict();
export type EvalPresetView = z.infer<typeof EvalPresetViewSchema>;

export const EvalPresetsResponseSchema = z
  .object({ items: z.array(EvalPresetViewSchema) })
  .strict();
export type EvalPresetsResponse = z.infer<typeof EvalPresetsResponseSchema>;
export const EvalSuitesResponseSchema = z
  .object({ items: z.array(EvalSuiteSummarySchema) })
  .strict();
export type EvalSuitesResponse = z.infer<typeof EvalSuitesResponseSchema>;
export const GetEvalSuiteResponseSchema = z
  .object({
    suite: EvalSuiteViewSchema,
    versions: z.array(EvalSuiteVersionSchema),
  })
  .strict();
export type GetEvalSuiteResponse = z.infer<typeof GetEvalSuiteResponseSchema>;
export const CreateEvalSuiteBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(4000).default(''),
    definition: EvalSuiteDefinitionSchema,
  })
  .strict();
export type CreateEvalSuiteBody = z.infer<typeof CreateEvalSuiteBodySchema>;
export const ForkEvalPresetBodySchema = z
  .object({
    presetKey: EvalPresetKeySchema,
    name: z.string().trim().min(1).max(120),
  })
  .strict();
export type ForkEvalPresetBody = z.infer<typeof ForkEvalPresetBodySchema>;
export const DuplicateEvalSuiteBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
  })
  .strict();
export type DuplicateEvalSuiteBody = z.infer<typeof DuplicateEvalSuiteBodySchema>;
export const ImportEvalSuiteBodySchema = EvalSuiteArtifactSchema;
export type ImportEvalSuiteBody = z.infer<typeof ImportEvalSuiteBodySchema>;
export const CreateEvalSuiteVersionBodySchema = z
  .object({
    baseVersion: z.number().int().positive(),
    definition: EvalSuiteDefinitionSchema,
  })
  .strict();
export type CreateEvalSuiteVersionBody = z.infer<typeof CreateEvalSuiteVersionBodySchema>;
