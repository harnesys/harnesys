import { z } from 'zod';

export const ISSUE_CHANGE_KINDS = [
  'created',
  'status',
  'closed',
  'reopened',
  'comment',
  'assignment',
  'attachment',
  'updated',
] as const;
export const IssueChangeKindSchema = z.enum(ISSUE_CHANGE_KINDS);
export type IssueChangeKind = z.infer<typeof IssueChangeKindSchema>;

export const IssueCommentEventSchema = z.object({
  id: z.string().min(1),
  text: z.string(),
  authorAgentId: z.string().optional(),
});
export type IssueCommentEvent = z.infer<typeof IssueCommentEventSchema>;
