import { z } from 'zod';
import { SemanticScopeSchema } from './memory.ts';
import { WorkspaceRefSchema } from './workspace-ref.ts';

export const EVAL_DEFAULT_CASE_ID = '__default__';
export const EVAL_OVERALL_SCORE_KEY = '__overall__';
export const EVAL_MAX_VARIANT_NAME_CHARS = 120;
export const EVAL_MAX_VARIANT_INSTRUCTIONS_CHARS = 20_000;
export const EVAL_MAX_PROMPT_CHARS = 20_000;
export const EVAL_MAX_PATCH_JSON_CHARS = 64_000;
export const EVAL_MAX_REPEATS = 5;
export const EVAL_MAX_CASES_PER_SUITE = 25;
export const EVAL_MAX_CRITERIA_PER_CASE = 20;
export const EVAL_MAX_FIXTURE_FILES = 32;
export const EVAL_MAX_FIXTURE_BYTES = 256 * 1024;
export const EVAL_MAX_TRIALS_PER_EXPERIMENT = 200;
export const EVAL_LAB_MAX_CONCURRENCY = 4;
export const EVAL_MAX_JUDGE_RATIONALE_CHARS = 4_000;
export const EVAL_MAX_ARTIFACT_TEXT_BYTES = 128 * 1024;
export const EVAL_MAX_ARTIFACT_TOTAL_BYTES = 512 * 1024;
export const EVAL_MAX_COMMAND_TIMEOUT_MS = 120_000;
export const EVAL_MAX_COMMAND_ARGS = 32;
export const EVAL_MAX_REQUIREMENT_ITEMS = 64;
export const EVAL_MAX_REQUIREMENT_ITEM_CHARS = 120;
export const EVAL_WORKSPACE_OWNER_MARKER = '.harnesys-eval-owner.json';
export const EVAL_BUNDLED_PRESET_VERSION = 1;
export const EVAL_MAX_SUITE_ARTIFACT_BYTES = 256 * 1024;
export const EVAL_MAX_TRACE_EVENTS = 200;
export const EVAL_TRACE_DEFAULT_EVENTS = 100;
export const EVAL_MAX_DIAGNOSIS_PATCH_CHARS = 16_000;
export const EVAL_JUDGE_DEFAULT_MIN_SCORE = 0.5;
export const EVAL_MAX_CASE_TURNS = 20;
export const EVAL_MAX_MEMORY_KEY_CHARS = 200;
export const EVAL_MAX_MEMORY_TEXT_CHARS = 4_000;

export const EvalLabIdSchema = z.string().uuid();
export type EvalVariantId = z.infer<typeof EvalLabIdSchema>;
export type EvalSuiteId = z.infer<typeof EvalLabIdSchema>;
export type EvalTrialId = z.infer<typeof EvalLabIdSchema>;
export type EvalScoreId = z.infer<typeof EvalLabIdSchema>;
export type EvalArtifactId = z.infer<typeof EvalLabIdSchema>;
export type EvalPromotionId = z.infer<typeof EvalLabIdSchema>;
export const EvalVariantIdSchema = EvalLabIdSchema;
export const EvalSuiteIdSchema = EvalLabIdSchema;
export const EvalTrialIdSchema = EvalLabIdSchema;
export const EvalScoreIdSchema = EvalLabIdSchema;
export const EvalArtifactIdSchema = EvalLabIdSchema;
export const EvalPromotionIdSchema = EvalLabIdSchema;
export const EvalLabTimestampSchema = z.string().min(1);
export const EvalSha256Schema = z.string().regex(/^[a-f0-9]{64}$/);
export const EvalHashSchema = z.string().regex(/^v1:[a-f0-9]{64}$/);
export const EvalCriterionKeySchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
export const EvalCaseIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
export const EvalTagSchema = z.string().trim().min(1).max(64);
export const EvalTagsSchema = z.array(EvalTagSchema).max(20);
export const FORBIDDEN_RECORD_KEYS = ['__proto__', 'constructor', 'prototype'];
export const EVAL_LAB_FORBIDDEN_CONFIG_KEY_PREFIXES = ['__evalLab', 'evalLab'] as const;

export function isForbiddenEvalLabConfigKey(key: string): boolean {
  return (
    EVAL_LAB_FORBIDDEN_CONFIG_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)) ||
    FORBIDDEN_RECORD_KEYS.includes(key)
  );
}

export function safeRecord<T extends z.ZodType>(value: T) {
  return z.record(z.string(), value).superRefine((record, ctx) => {
    for (const key of Object.keys(record)) {
      if (FORBIDDEN_RECORD_KEYS.includes(key)) {
        ctx.addIssue({ code: 'custom', path: [key], message: 'forbidden_key' });
      }
    }
  });
}

function isSafeRelativePath(path: string): boolean {
  if (path.length === 0 || path.startsWith('/') || path.includes('\\') || path.includes('\0')) {
    return false;
  }
  return path
    .split('/')
    .every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

export const EvalRelativePathSchema = z
  .string()
  .min(1)
  .max(1024)
  .refine(isSafeRelativePath, 'invalid_relative_path');

export type EvalJsonValue =
  | null
  | boolean
  | number
  | string
  | EvalJsonValue[]
  | { [key: string]: EvalJsonValue };
export const EvalJsonValueSchema: z.ZodType<EvalJsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.boolean(),
    z.number(),
    z.string(),
    z.array(EvalJsonValueSchema),
    safeRecord(EvalJsonValueSchema),
  ]),
);

export interface EvalJsonSchema {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';
  properties?: Record<string, EvalJsonSchema>;
  required?: string[];
  items?: EvalJsonSchema;
  enum?: Array<string | number | boolean | null>;
  additionalProperties?: boolean | EvalJsonSchema;
}
export const EvalJsonSchemaSchema: z.ZodType<EvalJsonSchema> = z.lazy(() =>
  z
    .object({
      type: z
        .enum(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'])
        .optional(),
      properties: safeRecord(EvalJsonSchemaSchema).optional(),
      required: z.array(z.string().min(1)).optional(),
      items: EvalJsonSchemaSchema.optional(),
      enum: z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
      additionalProperties: z.union([z.boolean(), EvalJsonSchemaSchema]).optional(),
    })
    .strict(),
);

const EvalFixtureFileSchema = z
  .object({ path: EvalRelativePathSchema, content: z.string(), executable: z.boolean().optional() })
  .strict();
const EvalFixtureWorkspaceSchema = z
  .object({
    kind: z.literal('fixture'),
    files: z.array(EvalFixtureFileSchema).max(EVAL_MAX_FIXTURE_FILES),
  })
  .strict()
  .superRefine((workspace, ctx) => {
    const seen = new Set<string>();
    let bytes = 0;
    for (const [index, file] of workspace.files.entries()) {
      if (seen.has(file.path)) {
        ctx.addIssue({ code: 'custom', path: ['files', index, 'path'], message: 'duplicate_path' });
      }
      seen.add(file.path);
      bytes += new TextEncoder().encode(file.content).length;
    }
    if (bytes > EVAL_MAX_FIXTURE_BYTES) {
      ctx.addIssue({ code: 'custom', path: ['files'], message: 'fixture_too_large' });
    }
  });
export const EvalCaseWorkspaceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }).strict(),
  EvalFixtureWorkspaceSchema,
  z.object({ kind: z.literal('workspaceRef'), ref: WorkspaceRefSchema }).strict(),
]);
export type EvalCaseWorkspace = z.infer<typeof EvalCaseWorkspaceSchema>;

export const EvalCaseLimitsSchema = z
  .object({
    maxWallTimeMs: z.number().int().positive().optional(),
    maxSteps: z.number().int().positive().optional(),
    maxCostUsd: z.number().nonnegative().optional(),
  })
  .strict();
export type EvalCaseLimits = z.infer<typeof EvalCaseLimitsSchema>;

const criterionBase = {
  id: EvalCriterionKeySchema,
  weight: z.number().positive().optional(),
  required: z.boolean().optional(),
  afterTurn: z.number().int().positive().optional(),
};
const criterion = <Shape extends z.ZodRawShape>(shape: Shape) =>
  z.object({ ...criterionBase, ...shape }).strict();
export const EvalMemoryIsolationSchema = z.enum(['shared', 'ephemeral']);
export type EvalMemoryIsolation = z.infer<typeof EvalMemoryIsolationSchema>;
export const EvalMemoryKeySchema = z.string().trim().min(1).max(EVAL_MAX_MEMORY_KEY_CHARS);
const memorySelectorShape = {
  key: EvalMemoryKeySchema.optional(),
  textContains: z.string().min(1).max(EVAL_MAX_MEMORY_TEXT_CHARS).optional(),
  scope: SemanticScopeSchema.optional(),
};
const requireMemorySelector = (
  selector: { key?: string; textContains?: string },
  ctx: z.RefinementCtx,
) => {
  if (selector.key === undefined && selector.textContains === undefined) {
    ctx.addIssue({ code: 'custom', path: ['key'], message: 'memory_selector_required' });
  }
};
export const EvalCriterionSchema = z.discriminatedUnion('kind', [
  criterion({ kind: z.literal('text_non_empty') }),
  criterion({
    kind: z.literal('text_contains'),
    value: z.string().min(1),
    caseSensitive: z.boolean().optional(),
  }),
  criterion({
    kind: z.literal('text_not_contains'),
    value: z.string().min(1),
    caseSensitive: z.boolean().optional(),
  }),
  criterion({ kind: z.literal('text_equals'), value: z.string(), trim: z.boolean().optional() }),
  criterion({ kind: z.literal('final_json'), schema: EvalJsonSchemaSchema }),
  criterion({ kind: z.literal('file_exists'), path: EvalRelativePathSchema }),
  criterion({ kind: z.literal('file_contains'), path: EvalRelativePathSchema, value: z.string() }),
  criterion({
    kind: z.literal('file_sha256'),
    path: EvalRelativePathSchema,
    sha256: EvalSha256Schema,
  }),
  criterion({ kind: z.literal('file_changed'), path: EvalRelativePathSchema.optional() }),
  criterion({
    kind: z.literal('command'),
    argv: z.array(z.string().min(1)).min(1).max(EVAL_MAX_COMMAND_ARGS),
    timeoutMs: z.number().int().positive().max(EVAL_MAX_COMMAND_TIMEOUT_MS),
    cwd: EvalRelativePathSchema.optional(),
  }),
  criterion({
    kind: z.literal('limits'),
    maxSteps: z.number().int().positive().optional(),
    maxToolErrors: z.number().int().nonnegative().optional(),
    maxWallTimeMs: z.number().int().positive().optional(),
    maxInputTokens: z.number().int().positive().optional(),
    maxOutputTokens: z.number().int().positive().optional(),
    maxCostUsd: z.number().nonnegative().optional(),
  }),
  criterion({
    kind: z.literal('judge'),
    rubric: z.string().min(1).max(EVAL_MAX_JUDGE_RATIONALE_CHARS),
    minScore: z.number().min(0).max(1).optional(),
  }),
  criterion({
    kind: z.literal('memory_has'),
    ...memorySelectorShape,
    atLeast: z.number().int().positive().optional(),
  }).superRefine((item, ctx) => requireMemorySelector(item, ctx)),
  criterion({
    kind: z.literal('memory_absent'),
    ...memorySelectorShape,
  }).superRefine((item, ctx) => requireMemorySelector(item, ctx)),
  criterion({
    kind: z.literal('memory_count'),
    scope: SemanticScopeSchema.optional(),
    key: EvalMemoryKeySchema.optional(),
    op: z.enum(['eq', 'gte', 'lte']),
    value: z.number().int().nonnegative(),
  }),
]);
export type EvalCriterion = z.infer<typeof EvalCriterionSchema>;

export const EVAL_GRADER_KINDS = ['human', 'checker', 'judge'] as const;
export const EVAL_DEFAULT_SCORE_PRECEDENCE = EVAL_GRADER_KINDS;
export const EvalGraderKindSchema = z.enum(EVAL_GRADER_KINDS);
export type EvalGraderKind = z.infer<typeof EvalGraderKindSchema>;
export const EvalPresetKeySchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
export const EvalScoringConfigSchema = z
  .object({
    passRule: z.enum(['all_required', 'weighted_threshold']),
    passThreshold: z.number().min(0).max(1).optional(),
    precedence: z
      .array(EvalGraderKindSchema)
      .min(1)
      .refine((items) => new Set(items).size === items.length, 'duplicate_precedence')
      .default([...EVAL_DEFAULT_SCORE_PRECEDENCE]),
    judgeModelRef: z
      .object({ providerId: z.string().min(1), modelId: z.string().min(1) })
      .strict()
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((scoring, ctx) => {
    if (scoring.passRule === 'weighted_threshold' && scoring.passThreshold === undefined) {
      ctx.addIssue({ code: 'custom', path: ['passThreshold'], message: 'pass_threshold_required' });
    }
  });
export type EvalScoringConfig = z.infer<typeof EvalScoringConfigSchema>;
export const EvalRepeatCountSchema = z.number().int().min(1).max(EVAL_MAX_REPEATS);
export type EvalRepeatCount = z.infer<typeof EvalRepeatCountSchema>;
export const EvalIsolationKindSchema = z.enum([
  'ephemeral_variant',
  'shared_agent',
  'external_pane',
]);
export type EvalIsolationKind = z.infer<typeof EvalIsolationKindSchema>;

export function parseEvalFromSeqValue(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : 0;
  }
  return 0;
}
export const EvalEventsQuerySchema = z.object({
  fromSeq: z.unknown().optional().transform(parseEvalFromSeqValue),
});
export type EvalEventsQuery = z.infer<typeof EvalEventsQuerySchema>;
