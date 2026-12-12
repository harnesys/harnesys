import { IssueValidationException } from '../../domain/issue/issue.error.ts';
import { issueDateRangeError, normalizeIssueDate } from '../../domain/issue/issue.ts';
import type { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';

export interface IssueDateInput {
  startDate?: string | null;
  dueDate?: string | null;
}

export interface IssueDateValues {
  startDate: string | null;
  dueDate: string | null;
}

export async function resolveIssueDates(
  orgSettings: OrgSettingsPort,
  orgId: string,
  input: IssueDateInput,
  stored: IssueDateValues,
): Promise<IssueDateValues> {
  const touchesDates = input.startDate !== undefined || input.dueDate !== undefined;
  const storedPair = stored.startDate !== null && stored.dueDate !== null;
  if (!touchesDates && !storedPair) {
    return { startDate: stored.startDate, dueDate: stored.dueDate };
  }
  const timeZone = (await orgSettings.load(orgId)).timezone;
  const startDate =
    input.startDate === undefined
      ? stored.startDate
      : normalizeIssueDate(input.startDate, 'start', timeZone);
  const dueDate =
    input.dueDate === undefined
      ? stored.dueDate
      : normalizeIssueDate(input.dueDate, 'due', timeZone);
  const dateError = issueDateRangeError(startDate, dueDate, timeZone);
  if (dateError !== null) {
    throw new IssueValidationException(dateError);
  }
  return { startDate, dueDate };
}
