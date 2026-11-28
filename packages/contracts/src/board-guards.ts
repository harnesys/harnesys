import { z } from 'zod';

export const GUARD_CHECK_TYPES = [
  'has_source',
  'has_branch',
  'has_label',
  'has_not_label',
  'no_open_blockers',
] as const;
export type GuardCheckType = (typeof GUARD_CHECK_TYPES)[number];

export const GuardCheckSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('has_source') }),
  z.object({ type: z.literal('has_branch') }),
  z.object({ type: z.literal('has_label'), labelId: z.string().uuid() }),
  z.object({ type: z.literal('has_not_label'), labelId: z.string().uuid() }),
  z.object({ type: z.literal('no_open_blockers') }),
]);
export type GuardCheck = z.infer<typeof GuardCheckSchema>;

export const GUARD_ON_FAIL = ['block', 'needs_owner', 'skip'] as const;
export const GuardOnFailSchema = z.enum(GUARD_ON_FAIL);
export type GuardOnFail = z.infer<typeof GuardOnFailSchema>;

export const RuleGuardSchema = z.object({
  check: GuardCheckSchema,
  onFail: GuardOnFailSchema,
  reason: z.string().trim().max(500).optional(),
});
export type RuleGuard = z.infer<typeof RuleGuardSchema>;
