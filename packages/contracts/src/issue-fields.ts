import { z } from 'zod';

export const IssueDayKeySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/);

const DATE_TIME_WITH_OFFSET_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function parseable(value: string): boolean {
  return Number.isFinite(Date.parse(value));
}

export const IssueStartDateSchema = z
  .string()
  .trim()
  .refine(
    (value) =>
      parseable(value) &&
      (IssueDayKeySchema.safeParse(value).success || DATE_TIME_WITH_OFFSET_PATTERN.test(value)),
    {
      message:
        'expected an ISO 8601 date-time with an offset or Z (e.g. 2026-03-03T14:30:00+03:00) or a YYYY-MM-DD day',
    },
  );

export const IssueDueDateSchema = z
  .string()
  .trim()
  .refine((value) => value === '' || parseable(value), {
    message: 'expected a parseable ISO 8601 date-time or a YYYY-MM-DD day',
  });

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

export const IssueVerdictSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,38}$/);
export type IssueVerdict = z.infer<typeof IssueVerdictSchema>;

export const IssueVerdictsSchema = z
  .array(IssueVerdictSchema)
  .min(1)
  .max(20)
  .refine((verdicts) => new Set(verdicts).size === verdicts.length, {
    message: 'verdicts must be unique',
  });

export const IssueInactiveReasonSchema = z.enum([
  'running',
  'done',
  'completed-awaiting-transition',
  'failed-no-rule',
  'blocked-by-guard',
  'waiting-blockers',
  'cap-reached',
  'capacity',
  'no-rule-matched',
  'same-assignee',
  'assignee-is-human',
  'status-not-started',
]);
export type IssueInactiveReason = z.infer<typeof IssueInactiveReasonSchema>;
