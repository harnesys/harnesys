import {
  ARCHIVE_CLEANUP_KINDS,
  type ArchiveCleanupKind,
  type ArchiveRetentionSettings,
  ArchiveRetentionSettingsSchema,
  type OrgSettings,
} from '@harnesys/contracts';

export { ARCHIVE_CLEANUP_KINDS };

export const ARCHIVE_RETENTION_DAYS_MIN = 1;
export const ARCHIVE_RETENTION_DAYS_MAX = 3650;
export const DEFAULT_ARCHIVE_RETENTION_SCHEDULE = '0 3 * * *';

export const ARCHIVE_CLEANUP_KIND_LABELS: Record<ArchiveCleanupKind, string> = {
  inbox: 'Inbox',
  terminals: 'Terminal sessions',
  automations: 'Automations',
  evals: 'Experiments',
  workflows: 'Workflows',
  workflowRuns: 'Workflow runs',
  dashboards: 'Dashboards',
  boards: 'Issue boards',
  issues: 'Issues',
  threads: 'Threads',
};

export interface ArchiveRetentionDraft {
  enabled: boolean;
  retentionDays: string;
  schedule: string;
  excludedKinds: ArchiveCleanupKind[];
}

export function archiveRetentionOf(settings: OrgSettings | undefined): ArchiveRetentionSettings {
  const parsed = ArchiveRetentionSettingsSchema.safeParse(settings?.archiveRetention);
  return parsed.success ? parsed.data : ArchiveRetentionSettingsSchema.parse({});
}

export function archiveRetentionDraftFrom(saved: ArchiveRetentionSettings): ArchiveRetentionDraft {
  return {
    enabled: saved.enabled,
    retentionDays: String(saved.retentionDays),
    schedule: saved.schedule,
    excludedKinds: normalizeExcludedKinds(saved.excludedKinds),
  };
}

export function parseRetentionDays(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  const value = Number(trimmed);
  if (
    !Number.isInteger(value) ||
    value < ARCHIVE_RETENTION_DAYS_MIN ||
    value > ARCHIVE_RETENTION_DAYS_MAX
  ) {
    return null;
  }
  return value;
}

export function retentionDaysError(raw: string): string | null {
  return parseRetentionDays(raw) === null
    ? `Enter a whole number from ${ARCHIVE_RETENTION_DAYS_MIN} to ${ARCHIVE_RETENTION_DAYS_MAX}`
    : null;
}

export function scheduleError(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return 'Enter a 5-field cron schedule, e.g. 0 3 * * *';
  }
  const fields = trimmed.split(/\s+/);
  if (fields.length !== 5 || fields.some((field) => field.length === 0)) {
    return 'Schedule must have 5 cron fields, e.g. 0 3 * * *';
  }
  return null;
}

export function normalizeExcludedKinds(kinds: readonly ArchiveCleanupKind[]): ArchiveCleanupKind[] {
  return ARCHIVE_CLEANUP_KINDS.filter((kind) => kinds.includes(kind));
}

export function toggleExcludedKind(
  kinds: readonly ArchiveCleanupKind[],
  kind: ArchiveCleanupKind,
  excluded: boolean,
): ArchiveCleanupKind[] {
  const next = excluded ? [...kinds, kind] : kinds.filter((value) => value !== kind);
  return normalizeExcludedKinds(next);
}

export function sameExcludedKinds(
  left: readonly ArchiveCleanupKind[],
  right: readonly ArchiveCleanupKind[],
): boolean {
  const a = normalizeExcludedKinds(left);
  const b = normalizeExcludedKinds(right);
  return a.length === b.length && a.every((kind, index) => kind === b[index]);
}
