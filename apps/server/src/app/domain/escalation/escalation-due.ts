import { issueDateInstant } from '../issue/issue.ts';

export function issueDueDateAnchor(dueDate: string, timeZone: string): string | null {
  const instant = issueDateInstant(dueDate, 'due', timeZone);
  return instant === null ? null : new Date(instant).toISOString();
}
