import type { ArchiveRetentionSettings } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { orgSettingsQuery, orgSettingsQueryKey, patchOrgSettings } from '@/shared/api/org-skills';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { SettingsField, SettingsSave, SettingsSection } from '@/shared/ui/settings-kit';
import { Switch } from '@/shared/ui/switch';
import { toast } from '@/shared/ui/toast';
import {
  ARCHIVE_CLEANUP_KIND_LABELS,
  ARCHIVE_CLEANUP_KINDS,
  ARCHIVE_RETENTION_DAYS_MAX,
  ARCHIVE_RETENTION_DAYS_MIN,
  archiveRetentionDraftFrom,
  archiveRetentionOf,
  DEFAULT_ARCHIVE_RETENTION_SCHEDULE,
  normalizeExcludedKinds,
  parseRetentionDays,
  retentionDaysError,
  sameExcludedKinds,
  scheduleError,
  toggleExcludedKind,
} from '../archive-retention';

export function OrgArchiveRetentionSection({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(orgSettingsQuery(orgId));
  const [draft, setDraft] = useState<ReturnType<typeof archiveRetentionDraftFrom> | null>(null);
  const saved = archiveRetentionOf(settingsQuery.data);
  const values = draft ?? archiveRetentionDraftFrom(saved);
  const retentionDays = parseRetentionDays(values.retentionDays);
  const daysError = retentionDaysError(values.retentionDays);
  const cronError = scheduleError(values.schedule);
  const invalid = retentionDays === null || cronError !== null;
  const dirty =
    draft !== null &&
    (values.enabled !== saved.enabled ||
      retentionDays !== saved.retentionDays ||
      values.schedule.trim() !== saved.schedule ||
      !sameExcludedKinds(values.excludedKinds, saved.excludedKinds));
  const save = useMutation({
    mutationFn: (next: ArchiveRetentionSettings) =>
      patchOrgSettings(orgId, { archiveRetention: next }),
    onSuccess: (result) => {
      queryClient.setQueryData(orgSettingsQueryKey(orgId), result);
      setDraft(null);
      const next = result.archiveRetention;
      toast.add({
        title: 'Archive cleanup saved',
        description: next.enabled
          ? `Permanently deletes archived records older than ${next.retentionDays} days on schedule ${next.schedule}.`
          : 'Archive cleanup is disabled.',
      });
    },
    onError: (error: unknown) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not save archive cleanup settings',
      });
    },
  });
  const saving = save.isPending;
  return (
    <SettingsSection
      label="Archive cleanup"
      description="Archived sidebar records older than the retention window are permanently deleted on the configured schedule."
      testId="org-general-archive-retention"
    >
      <SettingsField
        label="Enable auto-cleanup"
        description="When enabled, archived records past the retention window are permanently removed."
        htmlFor="org-general-archive-enabled"
      >
        <Switch
          id="org-general-archive-enabled"
          checked={values.enabled}
          disabled={saving}
          data-testid="org-general-archive-enabled"
          onCheckedChange={(checked) => setDraft({ ...values, enabled: checked })}
        />
      </SettingsField>

      <SettingsField
        label="Retention days"
        description={`Archived records older than this many days (${ARCHIVE_RETENTION_DAYS_MIN}-${ARCHIVE_RETENTION_DAYS_MAX}) are eligible for permanent deletion.`}
        htmlFor="org-general-archive-retention-days"
        error={daysError}
        testId="org-general-archive-retention-days"
      >
        <Input
          id="org-general-archive-retention-days"
          type="number"
          inputMode="numeric"
          min={ARCHIVE_RETENTION_DAYS_MIN}
          max={ARCHIVE_RETENTION_DAYS_MAX}
          step={1}
          className="max-w-28"
          value={values.retentionDays}
          disabled={saving}
          aria-invalid={retentionDays === null || undefined}
          data-testid="org-general-archive-retention-days-input"
          onChange={(event) => setDraft({ ...values, retentionDays: event.target.value })}
        />
      </SettingsField>

      <SettingsField
        label="Schedule"
        description={`5-field cron expression. Runs in the organization time zone from this settings page. Default: ${DEFAULT_ARCHIVE_RETENTION_SCHEDULE}.`}
        htmlFor="org-general-archive-schedule"
        error={cronError}
        testId="org-general-archive-schedule"
      >
        <Input
          id="org-general-archive-schedule"
          placeholder={DEFAULT_ARCHIVE_RETENTION_SCHEDULE}
          autoComplete="off"
          className="max-w-48 font-mono"
          value={values.schedule}
          disabled={saving}
          aria-invalid={cronError !== null || undefined}
          data-testid="org-general-archive-schedule-input"
          onChange={(event) => setDraft({ ...values, schedule: event.target.value })}
        />
      </SettingsField>

      <SettingsField
        label="Exclude from cleanup"
        description="Checked kinds are skipped by archive cleanup and kept forever."
        wide
        testId="org-general-archive-excluded"
      >
        <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
          {ARCHIVE_CLEANUP_KINDS.map((kind) => {
            const id = `org-general-archive-exclude-${kind}`;
            return (
              <label
                key={kind}
                className="flex cursor-pointer items-center gap-2 text-sm"
                htmlFor={id}
              >
                <Checkbox
                  id={id}
                  checked={values.excludedKinds.includes(kind)}
                  disabled={saving}
                  data-testid={id}
                  onCheckedChange={(checked) => {
                    setDraft({
                      ...values,
                      excludedKinds: toggleExcludedKind(
                        values.excludedKinds,
                        kind,
                        checked === true,
                      ),
                    });
                  }}
                />
                <span>{ARCHIVE_CLEANUP_KIND_LABELS[kind]}</span>
              </label>
            );
          })}
        </div>
      </SettingsField>

      <SettingsSave
        dirty={dirty}
        pending={saving}
        invalid={invalid}
        onSave={() => {
          if (retentionDays === null || cronError !== null) {
            return;
          }
          save.mutate({
            enabled: values.enabled,
            retentionDays,
            schedule: values.schedule.trim(),
            excludedKinds: normalizeExcludedKinds(values.excludedKinds),
          });
        }}
        onDiscard={() => setDraft(null)}
        testId="org-general-archive-save"
      />
    </SettingsSection>
  );
}
