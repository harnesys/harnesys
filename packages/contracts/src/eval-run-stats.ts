import { z } from 'zod';

export const EvalCostBasisSchema = z.enum(['actual', 'notional', 'unavailable']);
export type EvalCostBasis = z.infer<typeof EvalCostBasisSchema>;
export const EvalRunErrorSchema = z.object({ code: z.string().min(1), message: z.string() });
export type EvalRunError = z.infer<typeof EvalRunErrorSchema>;
export const EvalRunStatsSchema = z.object({
  wallTimeMs: z.number().nullable(),
  steps: z.number(),
  toolCalls: z.number(),
  toolErrors: z.number(),
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
  cacheReadTokens: z.number().nullable(),
  cacheWriteTokens: z.number().nullable(),
  reasoningTokens: z.number().nullable(),
  costUsd: z.number().nullable(),
  costBasis: EvalCostBasisSchema,
});
// Shared token convention across runners: inputTokens is the inclusive prompt total
// (uncached + cache read + cache write); outputTokens is the total including reasoning.
// cacheReadTokens, cacheWriteTokens and reasoningTokens are non-overlapping breakdowns.
export type EvalRunStats = z.infer<typeof EvalRunStatsSchema>;
