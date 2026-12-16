import type { LspRuntimeSettings } from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { orgLspQueryKey, putOrgLspRuntime } from '@/shared/api/org-lsp';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsField, SettingsSave, SettingsSection } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';

const IDLE_TIMEOUT_OPTIONS = [0, 5, 10, 15, 30, 60];
const MAX_SESSIONS_OPTIONS = [1, 2, 4, 6, 8, 12, 16, 24, 32];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

function idleLabel(minutes: number): string {
  if (minutes === 0) {
    return 'Keep running';
  }
  if (minutes === 1) {
    return '1 minute';
  }
  return `${minutes} minutes`;
}

function sessionsLabel(count: number): string {
  return count === 1 ? '1 server' : `${count} servers`;
}

function optionsWith(current: number, options: number[]): number[] {
  return options.includes(current) ? options : [...options, current].sort((a, b) => a - b);
}

function sameRuntime(a: LspRuntimeSettings, b: LspRuntimeSettings): boolean {
  return a.idleTimeoutMinutes === b.idleTimeoutMinutes && a.maxSessions === b.maxSessions;
}

interface RuntimeDraft {
  values: LspRuntimeSettings;
  baseline: LspRuntimeSettings;
}

export function OrgLspRuntimeSettings({
  orgId,
  runtime,
}: {
  orgId: string;
  runtime: LspRuntimeSettings;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<RuntimeDraft | null>(null);
  const serverBaseline: LspRuntimeSettings = {
    idleTimeoutMinutes: runtime.idleTimeoutMinutes,
    maxSessions: runtime.maxSessions,
  };
  const activeDraft =
    draft !== null && sameRuntime(draft.baseline, serverBaseline) ? draft.values : null;
  const current = activeDraft ?? runtime;
  const dirty = activeDraft !== null && !sameRuntime(activeDraft, runtime);
  const save = useMutation({
    mutationFn: (body: LspRuntimeSettings) => putOrgLspRuntime(orgId, body),
    onSuccess: (result) => {
      queryClient.setQueryData(orgLspQueryKey(orgId), result);
      setDraft(null);
      toast.add({
        title: 'Runtime limits saved',
        description: `Idle timeout ${idleLabel(result.runtime.idleTimeoutMinutes).toLowerCase()}, up to ${result.runtime.maxSessions} servers.`,
      });
    },
    onError: (error) => {
      toast.add({ title: 'Save failed', description: errorMessage(error) });
    },
  });
  return (
    <SettingsSection
      label="Runtime limits"
      description="Controls how long language servers stay running and how many may run at once for this organization."
      actions={
        <SettingsSave
          dirty={dirty}
          pending={save.isPending}
          onSave={() => save.mutate(current)}
          onDiscard={() => setDraft(null)}
          testId="lsp-runtime-save"
        />
      }
      testId="lsp-runtime-settings"
    >
      <SettingsField
        label="Idle timeout"
        description="Idle servers stop automatically to free memory. Keep running leaves them up until stopped manually."
        htmlFor="lsp-idle-timeout"
      >
        <Select
          value={String(current.idleTimeoutMinutes)}
          onValueChange={(value) => {
            if (value === null) {
              return;
            }
            setDraft({
              values: { ...current, idleTimeoutMinutes: Number(value) },
              baseline: serverBaseline,
            });
          }}
          disabled={save.isPending}
        >
          <SelectTrigger
            id="lsp-idle-timeout"
            size="sm"
            className="w-full"
            data-testid="lsp-idle-timeout"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {optionsWith(current.idleTimeoutMinutes, IDLE_TIMEOUT_OPTIONS).map((minutes) => (
              <SelectItem key={minutes} value={String(minutes)}>
                {idleLabel(minutes)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsField>
      <SettingsField
        label="Max sessions"
        description="Maximum concurrent server processes per organization; the least recently used server stops first when the limit is reached."
        htmlFor="lsp-max-sessions"
      >
        <Select
          value={String(current.maxSessions)}
          onValueChange={(value) => {
            if (value === null) {
              return;
            }
            setDraft({
              values: { ...current, maxSessions: Number(value) },
              baseline: serverBaseline,
            });
          }}
          disabled={save.isPending}
        >
          <SelectTrigger
            id="lsp-max-sessions"
            size="sm"
            className="w-full"
            data-testid="lsp-max-sessions"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {optionsWith(current.maxSessions, MAX_SESSIONS_OPTIONS).map((count) => (
              <SelectItem key={count} value={String(count)}>
                {sessionsLabel(count)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsField>
    </SettingsSection>
  );
}
