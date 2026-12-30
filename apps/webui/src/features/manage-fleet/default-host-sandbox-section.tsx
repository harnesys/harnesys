import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  executionProfilesQuery,
  executionProfilesQueryKey,
  setDefaultHostSandboxMode,
} from '@/shared/api';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsField, SettingsSave, SettingsSection } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';
import { HOST_PROTECTION_ITEMS } from './profile-sandbox-fields';

export function DefaultHostSandboxSection({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const profilesQuery = useQuery(executionProfilesQuery(orgId));
  const saved = profilesQuery.data?.defaultHostSandboxMode ?? 'off';
  const [draft, setDraft] = useState<'off' | 'os' | null>(null);
  const [busy, setBusy] = useState(false);
  const value = draft ?? saved;
  const dirty = draft !== null && draft !== saved;

  const onSave = async () => {
    if (!dirty) {
      return;
    }
    setBusy(true);
    try {
      await setDefaultHostSandboxMode(orgId, value);
      await queryClient.invalidateQueries({ queryKey: executionProfilesQueryKey(orgId) });
      setDraft(null);
      toast.add({
        title: 'Default for new host profiles saved',
        description: value === 'os' ? 'OS sandbox' : 'Unrestricted',
      });
    } catch (err) {
      toast.add({
        title: err instanceof Error ? err.message : 'Could not save default host protection',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsSection
      label="New host profiles"
      description="Applies when you create a profile. Existing profiles keep their own setting."
      testId="fleet-default-host-sandbox"
      actions={
        <SettingsSave
          dirty={dirty}
          pending={busy}
          onSave={() => void onSave()}
          onDiscard={() => setDraft(null)}
          testId="fleet-default-host-sandbox-save"
        />
      }
    >
      <SettingsField label="Host protection" htmlFor="fleet-default-host-sandbox-mode">
        <Select
          items={[...HOST_PROTECTION_ITEMS]}
          value={value}
          onValueChange={(next) => {
            if (next === 'off' || next === 'os') {
              setDraft(next);
            }
          }}
        >
          <SelectTrigger
            id="fleet-default-host-sandbox-mode"
            className="w-full"
            size="sm"
            data-testid="fleet-default-host-sandbox-mode"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HOST_PROTECTION_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsField>
    </SettingsSection>
  );
}
