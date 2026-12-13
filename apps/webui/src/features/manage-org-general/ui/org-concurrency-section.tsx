import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { orgSettingsQuery, orgSettingsQueryKey, patchOrgSettings } from '@/shared/api/org-skills';
import { limitText, parseOptionalLimit } from '@/shared/lib/limit-input';
import { Input } from '@/shared/ui/input';
import { SettingsField, SettingsSave, SettingsSection } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';

export function OrgConcurrencySection({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(orgSettingsQuery(orgId));
  const [draft, setDraft] = useState<string | null>(null);
  const saved = settingsQuery.data?.maxConcurrentRuns ?? null;
  const value = draft ?? limitText(saved);
  const parsed = parseOptionalLimit(value);
  const invalid = parsed === undefined;
  const dirty = draft !== null && parsed !== saved;
  const save = useMutation({
    mutationFn: (next: number | null) => patchOrgSettings(orgId, { maxConcurrentRuns: next }),
    onSuccess: (result) => {
      queryClient.setQueryData(orgSettingsQueryKey(orgId), result);
      setDraft(null);
      toast.add({
        title: 'Run concurrency saved',
        description:
          result.maxConcurrentRuns === null
            ? 'No organization limit. Board, column and agent limits still apply.'
            : `${result.maxConcurrentRuns} concurrent runs across the organization.`,
      });
    },
    onError: (error: unknown) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not save run concurrency',
      });
    },
  });
  const saving = save.isPending;
  return (
    <SettingsSection
      label="Run concurrency"
      description="How many runs the organization may have admitted at once; changes apply to new run starts."
      testId="org-general-concurrency"
    >
      <SettingsField
        label="Concurrent runs"
        description="Caps admitted runs across the organization; child, compaction and resume runs take no slot, and a run waiting for input keeps its slot. The effective limit is the lowest of the organization, board, column and agent values. Blank means unlimited."
        htmlFor="org-general-concurrency-limit"
        error={invalid ? 'Enter a whole number of 1 or more' : null}
        testId="org-general-concurrency-limit"
      >
        <Input
          id="org-general-concurrency-limit"
          inputMode="numeric"
          placeholder="Unlimited"
          className="max-w-40"
          value={value}
          disabled={saving}
          aria-invalid={invalid || undefined}
          data-testid="org-general-concurrency-input"
          onChange={(event) => setDraft(event.target.value)}
        />
      </SettingsField>
      <SettingsSave
        dirty={dirty}
        pending={saving}
        invalid={invalid}
        onSave={() => {
          if (parsed === undefined) {
            return;
          }
          save.mutate(parsed);
        }}
        onDiscard={() => setDraft(null)}
        testId="org-general-concurrency-save"
      />
    </SettingsSection>
  );
}
