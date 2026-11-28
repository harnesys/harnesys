import { z } from 'zod';
import { IssuePublicSchema } from './issues.ts';

export const RedispatchIssueBodySchema = z.object({
  agentId: z.string().uuid().optional(),
});
export type RedispatchIssueBody = z.infer<typeof RedispatchIssueBodySchema>;

export const RedispatchIssueResponseSchema = z.object({ issue: IssuePublicSchema });
export type RedispatchIssueResponse = z.infer<typeof RedispatchIssueResponseSchema>;
