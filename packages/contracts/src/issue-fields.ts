import { z } from 'zod';

export const IssueDayKeySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/);

export const IssueTypeSchema = z.enum([
  'initiative',
  'epic',
  'story',
  'task',
  'bug',
  'research',
  'feature',
  'improvement',
  'review',
]);
export type IssueType = z.infer<typeof IssueTypeSchema>;

export const IssuePrioritySchema = z.number().int().min(1).max(4);
export type IssuePriority = z.infer<typeof IssuePrioritySchema>;

export const IssueInactiveReasonSchema = z.enum([
  'running',
  'done',
  'completed-awaiting-transition',
  'failed-no-rule',
  'blocked-by-guard',
  'waiting-blockers',
  'cap-reached',
  'no-rule-matched',
  'same-assignee',
  'assignee-is-human',
  'status-not-started',
]);
export type IssueInactiveReason = z.infer<typeof IssueInactiveReasonSchema>;
