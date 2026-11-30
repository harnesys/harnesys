import {
  DEFAULT_SEARXNG_URL,
  DEFAULT_WEB_SEARCH_SETTINGS,
  WEB_SEARCH_MAX_RESULTS_MAX,
  WEB_SEARCH_MAX_RESULTS_MIN,
  WEB_SEARCH_PROVIDER_NAMES,
  type WebSearchSettings,
} from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { orgSettingsQuery, orgSettingsQueryKey, patchOrgSettings } from '@/shared/api/org-skills';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import {
  SettingsErrorBanner,
  SettingsField,
  SettingsSave,
  SettingsSection,
} from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

function clampMaxResults(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_WEB_SEARCH_SETTINGS.maxResults;
  }
  return Math.min(
    WEB_SEARCH_MAX_RESULTS_MAX,
    Math.max(WEB_SEARCH_MAX_RESULTS_MIN, Math.trunc(value)),
  );
}

export function SearchSettingsSection({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(orgSettingsQuery(orgId));
  const [draft, setDraft] = useState<WebSearchSettings | null>(null);
  const saved = settingsQuery.data?.webSearch ?? DEFAULT_WEB_SEARCH_SETTINGS;
  const current = draft ?? saved;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);

  const save = useMutation({
    mutationFn: () => patchOrgSettings(orgId, { webSearch: current }),
    onSuccess: (next) => {
      setDraft(null);
      queryClient.setQueryData(orgSettingsQueryKey(orgId), next);
      toast.add({ title: 'Search settings saved' });
    },
    onError: (error) => {
      toast.add({ title: 'Save failed', description: errorMessage(error) });
    },
  });

  function patchDraft(patch: Partial<WebSearchSettings>): void {
    setDraft({ ...current, ...patch });
  }

  return (
    <SettingsSection
      label="Search"
      description="Web search defaults for every agent's web pack; an agent can override them in its own pack settings."
      actions={
        <SettingsSave
          dirty={dirty}
          pending={save.isPending}
          onSave={() => save.mutate()}
          onDiscard={() => setDraft(null)}
          testId="org-search-settings"
        />
      }
      testId="org-search-settings-section"
    >
      {settingsQuery.isError && (
        <SettingsErrorBanner
          message={errorMessage(settingsQuery.error)}
          onRetry={() => void settingsQuery.refetch()}
          testId="org-search-settings-error"
        />
      )}
      <SettingsField
        label="Provider"
        description="duckduckgo works without setup. searxng needs a self-hosted instance with the JSON API."
        htmlFor="org-search-provider"
      >
        <Select
          value={current.provider}
          onValueChange={(value) => {
            if (value === 'duckduckgo' || value === 'searxng') {
              patchDraft({ provider: value });
            }
          }}
        >
          <SelectTrigger
            id="org-search-provider"
            size="sm"
            className="w-full"
            data-testid="org-search-provider"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {WEB_SEARCH_PROVIDER_NAMES.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsField>
      {current.provider === 'searxng' && (
        <SettingsField
          label="SearXNG URL"
          description={`Base URL of the SearXNG instance. Empty falls back to ${DEFAULT_SEARXNG_URL}.`}
          htmlFor="org-search-searxng-url"
        >
          <Input
            id="org-search-searxng-url"
            placeholder={DEFAULT_SEARXNG_URL}
            value={current.searxngUrl}
            onChange={(event) => patchDraft({ searxngUrl: event.target.value })}
            data-testid="org-search-searxng-url"
          />
        </SettingsField>
      )}
      <SettingsField
        label="Max results"
        description={`Result cap when the tool call omits \`max_results\`. Range ${WEB_SEARCH_MAX_RESULTS_MIN}–${WEB_SEARCH_MAX_RESULTS_MAX}.`}
        htmlFor="org-search-max-results"
      >
        <Input
          id="org-search-max-results"
          type="number"
          min={String(WEB_SEARCH_MAX_RESULTS_MIN)}
          max={String(WEB_SEARCH_MAX_RESULTS_MAX)}
          value={String(current.maxResults)}
          onChange={(event) => {
            const raw = event.target.value.trim();
            patchDraft({
              maxResults:
                raw === '' ? DEFAULT_WEB_SEARCH_SETTINGS.maxResults : clampMaxResults(Number(raw)),
            });
          }}
          data-testid="org-search-max-results"
        />
      </SettingsField>
    </SettingsSection>
  );
}
