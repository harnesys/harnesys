import { z } from 'zod';
import { IssueNudgeOutcomeSchema, IssuePublicSchema } from './issues.ts';

export const RedispatchIssueBodySchema = z.object({
  agentId: z.string().uuid().optional(),
});
export type RedispatchIssueBody = z.infer<typeof RedispatchIssueBodySchema>;

export const IssueRedispatchOutcomeSchema = IssueNudgeOutcomeSchema;
export type IssueRedispatchOutcome = z.infer<typeof IssueRedispatchOutcomeSchema>;

export const RedispatchIssueResponseSchema = z.object({
  issue: IssuePublicSchema,
  outcome: IssueRedispatchOutcomeSchema,
  retryAt: z.string().min(1).nullable(),
  message: z.string().min(1).nullable(),
});
export type RedispatchIssueResponse = z.infer<typeof RedispatchIssueResponseSchema>;
