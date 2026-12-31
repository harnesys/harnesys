import { z } from 'zod';

export const TriggerFireLogEntrySchema = z.object({
  instanceId: z.string().min(1),
  runKey: z.string().min(1),
  outcome: z.string().nullable().default(null),
  reason: z.string().nullable().default(null),
  runId: z.string().nullable().default(null),
  title: z.string().nullable().default(null),
  summary: z.string().nullable().default(null),
  firedAt: z.number().int(),
});
export type TriggerFireLogEntry = z.infer<typeof TriggerFireLogEntrySchema>;

export const TriggerFireListResponseSchema = z.object({
  items: z.array(TriggerFireLogEntrySchema).default([]),
});
export type TriggerFireListResponse = z.infer<typeof TriggerFireListResponseSchema>;
