import { z } from 'zod';

export const IssueRouteEntrySchema = z.object({
  statusKey: z.string(),
  runId: z.string().nullable(),
  agentId: z.string().nullable(),
  ruleId: z.string().nullable(),
  outcome: z.string().nullable(),
  stopReason: z.string().nullable(),
  enteredAt: z.string(),
  settledAt: z.string().nullable(),
  costUsd: z
    .number()
    .nullable()
    .describe('null = run has no cost data or cost is not visible to the caller'),
});
export type IssueRouteEntry = z.infer<typeof IssueRouteEntrySchema>;

export const IssueRouteResponseSchema = z.object({
  issueId: z.string(),
  entries: z
    .array(IssueRouteEntrySchema)
    .describe('route steps ordered by enteredAt ascending; bounded by the run cap, no pagination'),
  totals: z.object({
    runs: z.number().int(),
    costUsd: z.number().nullable().describe('null = cost is not visible to the caller'),
  }),
});
export type IssueRouteResponse = z.infer<typeof IssueRouteResponseSchema>;
