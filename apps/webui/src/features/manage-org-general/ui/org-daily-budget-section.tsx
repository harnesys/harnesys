import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { orgSettingsQuery, orgSettingsQueryKey, patchOrgSettings } from '@/shared/api/org-skills';
import { Input } from '@/shared/ui/input';
import { SettingsField, SettingsSave, SettingsSection } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';
import { dailyBudgetText, parseDailyBudgetInput } from '../org-daily-budget';

export function OrgDailyBudgetSection({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(orgSettingsQuery(orgId));
  const [draft, setDraft] = useState<string | null>(null);
  const saved = settingsQuery.data?.orgDailyBudgetUsd ?? null;
  const value = draft ?? dailyBudgetText(saved);
  const parsed = parseDailyBudgetInput(value);
  const dirty = draft !== null && (!parsed.ok || parsed.value !== saved);
  const save = useMutation({
    mutationFn: (next: number | null) => patchOrgSettings(orgId, { orgDailyBudgetUsd: next }),
    onSuccess: (result) => {
      queryClient.setQueryData(orgSettingsQueryKey(orgId), result);
      setDraft(null);
      const next = result.orgDailyBudgetUsd;
      toast.add({
        title: 'Organization daily budget saved',
        description:
          next === null || next <= 0
            ? 'No organization daily cap. Agent daily budgets still apply.'
            : `$${next} per organization calendar day.`,
      });
    },
    onError: (error: unknown) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not save organization daily budget',
      });
    },
  });
  const saving = save.isPending;
  return (
    <SettingsSection
      label="Daily budget"
      description="Organization-wide daily USD cap shared by chats, runs and workflow agent steps; evaluated on the organization time zone's calendar day."
      testId="org-general-daily-budget"
    >
      <SettingsField
        label="Organization daily budget (USD)"
        description="Checked before the agent daily budget on chat sends and workflow agent-step attempts. Content-guard calls are excluded. 0 or blank means no organization cap; agent daily budgets still apply."
        htmlFor="org-general-daily-budget-usd"
        error={!parsed.ok ? parsed.error : null}
        testId="org-general-daily-budget-usd"
      >
        <Input
          id="org-general-daily-budget-usd"
          inputMode="decimal"
          placeholder="No cap"
          className="max-w-40"
          value={value}
          disabled={saving}
          aria-invalid={!parsed.ok || undefined}
          data-testid="org-general-daily-budget-input"
          onChange={(event) => setDraft(event.target.value)}
        />
      </SettingsField>
      <SettingsSave
        dirty={dirty}
        pending={saving}
        invalid={!parsed.ok}
        onSave={() => {
          if (!parsed.ok) {
            return;
          }
          save.mutate(parsed.value);
        }}
        onDiscard={() => setDraft(null)}
        testId="org-general-daily-budget-save"
      />
    </SettingsSection>
  );
}
