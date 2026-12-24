import { z } from 'zod';

export const MemoryPolicySchema = z
  .object({
    read: z.boolean().optional(),
    consolidate: z.boolean().optional(),
    reflect: z.boolean().optional(),
    enforce: z.boolean().optional(),
    promote: z.boolean().optional(),
    minSteps: z.number().int().min(0).max(1000).optional(),
    maxNudges: z.number().int().min(0).max(10).optional(),
    reflectInterval: z.number().int().min(1).max(720).optional(),
    decayHalfLifeDays: z.number().int().min(1).max(3650).optional(),
    promoteThreshold: z.number().int().min(0).max(10).optional(),
    promoteConfidence: z.number().min(0).max(1).optional(),
    consolidateModelId: z.string().optional(),
    projectLimit: z.number().int().min(1).max(100).optional(),
    projectBudgetTokens: z.number().int().min(100).max(8000).optional(),
    pinBudgetTokens: z.number().int().min(100).max(8000).optional(),
    relevanceTopK: z.number().int().min(1).max(50).optional(),
    relevanceMinChars: z.number().int().min(0).max(1000).optional(),
    factClipChars: z.number().int().min(40).max(2000).optional(),
    projectMinScore: z.number().min(0).max(1).optional(),
    projectTopRatio: z.number().min(0).max(1).optional(),
    projectBackfillHot: z.boolean().optional(),
    projectPerMessage: z.boolean().optional(),
    searchMinScore: z.number().min(0).max(1).optional(),
    searchTopRatio: z.number().min(0).max(1).optional(),
    searchDefaultK: z.number().int().min(1).max(50).optional(),
    searchEmptyHint: z.boolean().optional(),
    writeDedupeMode: z.enum(['off', 'warn', 'require-supersede']).optional(),
    writeDedupeThreshold: z.number().min(0).max(1).optional(),
    requireLongKey: z.boolean().optional(),
    accessTouchOnProject: z.boolean().optional(),
    accessTouchOnSearch: z.boolean().optional(),
    accessTouchOnGet: z.boolean().optional(),
    consolidateMinConfidence: z.number().min(0).max(1).optional(),
    promoteOnMissingModel: z.boolean().optional(),
    extractMaxEvents: z.number().int().min(1).max(5000).optional(),
    extractMaxInputChars: z.number().int().min(0).max(2_000_000).optional(),
    reconcileFactsLimit: z.number().int().min(1).max(1000).optional(),
    reflectFactsLimit: z.number().int().min(1).max(1000).optional(),
    reflectEpisodicLimit: z.number().int().min(1).max(1000).optional(),
    promoteCandidatesLimit: z.number().int().min(1).max(1000).optional(),
    retrievalLog: z.boolean().optional(),
    retrievalLogDays: z.number().int().min(1).max(365).optional(),
    searchLexicalWeight: z.number().min(0).max(100).optional(),
    searchRelevanceWeight: z.number().min(0).max(100).optional(),
  })
  .strict();
export type MemoryPolicy = z.infer<typeof MemoryPolicySchema>;

export const DEFAULT_PROMOTE_CONFIDENCE = 0.5;

export const DEFAULT_MEMORY_POLICY = {
  read: true,
  consolidate: false,
  reflect: false,
  enforce: false,
  promote: false,
  minSteps: 3,
  maxNudges: 1,
  reflectInterval: 24,
  decayHalfLifeDays: 30,
  promoteThreshold: 8,
  promoteConfidence: DEFAULT_PROMOTE_CONFIDENCE,
  projectLimit: 20,
  projectBudgetTokens: 800,
  pinBudgetTokens: 1500,
  relevanceTopK: 8,
  relevanceMinChars: 24,
  factClipChars: 200,
  projectMinScore: 0,
  projectTopRatio: 0,
  projectBackfillHot: true,
  projectPerMessage: true,
  searchMinScore: 0,
  searchTopRatio: 0,
  searchDefaultK: 10,
  searchEmptyHint: true,
  writeDedupeMode: 'warn',
  writeDedupeThreshold: 0.9,
  requireLongKey: false,
  accessTouchOnProject: false,
  accessTouchOnSearch: false,
  accessTouchOnGet: true,
  consolidateMinConfidence: 0,
  promoteOnMissingModel: false,
  extractMaxEvents: 200,
  extractMaxInputChars: 0,
  reconcileFactsLimit: 100,
  reflectFactsLimit: 100,
  reflectEpisodicLimit: 50,
  promoteCandidatesLimit: 30,
  retrievalLog: false,
  retrievalLogDays: 14,
  searchLexicalWeight: 1.5,
  searchRelevanceWeight: 0.01,
} satisfies MemoryPolicy;

export function parseMemoryPolicy(value: unknown): MemoryPolicy | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const result = MemoryPolicySchema.safeParse(value);
  if (!result.success) {
    return undefined;
  }
  return { ...DEFAULT_MEMORY_POLICY, ...result.data };
}
