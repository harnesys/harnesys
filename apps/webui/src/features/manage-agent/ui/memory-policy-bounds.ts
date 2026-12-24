const POLICY_NUMBER_BOUNDS = {
  projectLimit: { min: 1, max: 100 },
  projectBudgetTokens: { min: 100, max: 8000 },
  pinBudgetTokens: { min: 100, max: 8000 },
  relevanceTopK: { min: 1, max: 50 },
  relevanceMinChars: { min: 0, max: 1000 },
  factClipChars: { min: 40, max: 2000 },
  minSteps: { min: 0, max: 1000 },
  maxNudges: { min: 0, max: 10 },
  reflectInterval: { min: 1, max: 720 },
  decayHalfLifeDays: { min: 1, max: 3650 },
  promoteThreshold: { min: 0, max: 10 },
  promoteConfidence: { min: 0, max: 1 },
  projectMinScore: { min: 0, max: 1 },
  projectTopRatio: { min: 0, max: 1 },
  searchMinScore: { min: 0, max: 1 },
  searchTopRatio: { min: 0, max: 1 },
  searchDefaultK: { min: 1, max: 50 },
  writeDedupeThreshold: { min: 0, max: 1 },
  consolidateMinConfidence: { min: 0, max: 1 },
  extractMaxEvents: { min: 1, max: 5000 },
  extractMaxInputChars: { min: 0, max: 2_000_000 },
  reconcileFactsLimit: { min: 1, max: 1000 },
  reflectFactsLimit: { min: 1, max: 1000 },
  reflectEpisodicLimit: { min: 1, max: 1000 },
  promoteCandidatesLimit: { min: 1, max: 1000 },
  retrievalLogDays: { min: 1, max: 365 },
  searchLexicalWeight: { min: 0, max: 100 },
  searchRelevanceWeight: { min: 0, max: 100 },
} as const;

export type PolicyNumberKey = keyof typeof POLICY_NUMBER_BOUNDS;

export function clampPolicyNumber(key: PolicyNumberKey, value: number): number {
  const bounds = POLICY_NUMBER_BOUNDS[key];
  return Math.min(bounds.max, Math.max(bounds.min, value));
}
