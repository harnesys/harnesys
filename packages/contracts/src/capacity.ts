import { z } from 'zod';

export const RUN_CAPACITY_SCOPE_KINDS = ['organization', 'board', 'column', 'agent'] as const;
export const RunCapacityScopeKindSchema = z.enum(RUN_CAPACITY_SCOPE_KINDS);
export type RunCapacityScopeKind = z.infer<typeof RunCapacityScopeKindSchema>;

export const CAPACITY_SCOPE_KINDS = [...RUN_CAPACITY_SCOPE_KINDS, 'provider', 'model'] as const;
export const CapacityScopeKindSchema = z.enum(CAPACITY_SCOPE_KINDS);
export type CapacityScopeKind = z.infer<typeof CapacityScopeKindSchema>;

export const CAPACITY_SCALES = ['runs', 'llm'] as const;
export const CapacityScaleSchema = z.enum(CAPACITY_SCALES);
export type CapacityScale = z.infer<typeof CapacityScaleSchema>;

export const CapacityOwnerSchema = z.object({
  kind: CapacityScopeKindSchema,
  id: z.string().min(1),
  label: z.string().min(1),
});
export type CapacityOwner = z.infer<typeof CapacityOwnerSchema>;

export const CapacityEntrySchema = z.object({
  scale: CapacityScaleSchema,
  scopeKind: CapacityScopeKindSchema,
  scopeId: z.string().min(1),
  scopeLabel: z.string().min(1),
  limit: z.number().int().positive().nullable(),
  usage: z.number().int().nonnegative(),
  queued: z.number().int().nonnegative(),
  overLimit: z.boolean(),
  owner: CapacityOwnerSchema,
});
export type CapacityEntry = z.infer<typeof CapacityEntrySchema>;

export const CapacityMatrixResponseSchema = z.object({
  items: z.array(CapacityEntrySchema),
});
export type CapacityMatrixResponse = z.infer<typeof CapacityMatrixResponseSchema>;

export interface RunCapacityBlockedReasonInput {
  scopeKind: RunCapacityScopeKind;
  scopeLabel: string;
  limit: number;
  usage: number;
  position: number;
}

export function runCapacityBlockedReason(input: RunCapacityBlockedReasonInput): string {
  const scope = `${input.scopeKind} ${input.scopeLabel}`;
  return `queued: ${input.usage} of ${input.limit} runs busy in ${scope}, position ${input.position} in the waiting queue`;
}
