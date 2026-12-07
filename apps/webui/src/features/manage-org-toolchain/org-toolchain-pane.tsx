import type { ToolchainLanguage, ToolchainSettings } from '@harnesys/contracts';
import { TOOLCHAIN_LANGUAGES, TOOLCHAIN_RUNTIME_SETTING_KEY } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import { installOrgLspBinary, orgLspQueryKey } from '@/shared/api/org-lsp';
import { orgSettingsQuery, orgSettingsQueryKey, patchOrgSettings } from '@/shared/api/org-skills';
import {
  orgToolchainQuery,
  orgToolchainQueryKey,
  refreshOrgToolchain,
} from '@/shared/api/org-toolchain';
import { Button } from '@/shared/ui/button';
import {
  RowListSkeleton,
  SettingsErrorBanner,
  SettingsSection,
  SettingsWarnBanner,
} from '@/shared/ui/settings-kit';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { toast } from '@/shared/ui/toast';
import { OrgRuntimePanel } from './org-runtime-panel';
import { OrgToolchainCommands } from './org-toolchain-commands';
import { OrgToolchainShellSection } from './org-toolchain-shell-section';
import { RUNTIME_LANGUAGE_COPY } from './runtime-labels';

const DEFAULT_TOOLCHAIN: ToolchainSettings = {
  mode: 'auto',
  shell: 'auto',
  node: 'auto',
  python: 'auto',
  rust: 'auto',
  go: 'auto',
  extraPathDirs: [],
  commandOverrides: {},
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

function isLanguage(value: string): value is ToolchainLanguage {
  return TOOLCHAIN_LANGUAGES.some((language) => language === value);
}

interface SaveRequest {
  next: ToolchainSettings;
  notice?: string;
  description?: string;
}

export function OrgToolchainPane({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const discovery = useQuery(orgToolchainQuery(orgId));
  const settingsQuery = useQuery(orgSettingsQuery(orgId));
  const [draft, setDraft] = useState<ToolchainSettings | null>(null);
  const [tab, setTab] = useState<ToolchainLanguage>('node');

  const saved = settingsQuery.data?.toolchain ?? DEFAULT_TOOLCHAIN;
  const current = draft ?? saved;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);

  function patchDraft(patch: Partial<ToolchainSettings>): void {
    setDraft({ ...current, ...patch });
  }

  function invalidateResults(): void {
    void queryClient.invalidateQueries({ queryKey: orgToolchainQueryKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: orgLspQueryKey(orgId) });
  }

  const save = useMutation({
    mutationFn: (request: SaveRequest) => patchOrgSettings(orgId, { toolchain: request.next }),
    onSuccess: (next, request) => {
      setDraft(next.toolchain);
      queryClient.setQueryData(orgSettingsQueryKey(orgId), next);
      invalidateResults();
      toast.add({
        title: request.notice ?? 'Toolchain settings saved',
        ...(request.description === undefined ? {} : { description: request.description }),
      });
    },
    onError: (error) => {
      toast.add({ title: 'Save failed', description: errorMessage(error) });
    },
  });

  const reprobe = useMutation({
    mutationFn: () => refreshOrgToolchain(orgId),
    onSuccess: (next) => {
      queryClient.setQueryData(orgToolchainQueryKey(orgId), next);
      void queryClient.invalidateQueries({ queryKey: orgLspQueryKey(orgId) });
      toast.add({ title: 'Toolchain re-probed' });
    },
    onError: (error) => {
      toast.add({ title: 'Refresh failed', description: errorMessage(error) });
    },
  });

  const install = useMutation({
    mutationFn: (serverId: string) => installOrgLspBinary(orgId, serverId),
    onSuccess: () => {
      invalidateResults();
      toast.add({ title: 'Binary installed' });
    },
    onError: (error) => {
      toast.add({ title: 'Install failed', description: errorMessage(error) });
    },
  });

  function pinRuntime(
    language: ToolchainLanguage,
    runtimeId: string | null,
    notice?: string,
  ): void {
    const next = {
      ...current,
      [TOOLCHAIN_RUNTIME_SETTING_KEY[language]]: runtimeId ?? 'auto',
    };
    setDraft(next);
    const copy = RUNTIME_LANGUAGE_COPY[language];
    const runtime = discovery.data?.runtimes.find((entry) => entry.id === runtimeId);
    save.mutate({
      next,
      notice:
        notice ??
        (runtimeId === null
          ? `${copy.title} now follows the latest installed version`
          : `${copy.title} ${runtime?.version ?? runtimeId} pinned`),
      description:
        'Applies to new terminals and language servers. Existing terminals keep their environment.',
    });
  }

  const pinnedMissing = TOOLCHAIN_LANGUAGES.flatMap((language) => {
    const pinned = current[TOOLCHAIN_RUNTIME_SETTING_KEY[language]];
    if (discovery.data === undefined || pinned === 'auto') {
      return [];
    }
    return discovery.data.activeRuntimes[language] === null ? [{ language, pinned }] : [];
  });

  return (
    <div className="flex w-full flex-col gap-6" data-testid="org-toolchain-pane">
      <SettingsPageHead
        title="Toolchain"
        description="Language runtimes and PATH resolution for terminals and language servers on this host."
        actions={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            disabled={reprobe.isPending}
            onClick={() => reprobe.mutate()}
            data-testid="toolchain-refresh"
          >
            <RefreshCwIcon />
            Refresh
          </Button>
        }
      />

      {discovery.isError && (
        <SettingsErrorBanner
          message={discovery.error instanceof Error ? discovery.error.message : 'Discovery failed'}
          onRetry={() => reprobe.mutate()}
        />
      )}

      {pinnedMissing.map(({ language, pinned }) => (
        <SettingsWarnBanner
          key={language}
          title={`${RUNTIME_LANGUAGE_COPY[language].title} ${pinned} is not installed`}
          testId={`toolchain-pinned-missing-${language}`}
        >
          Pick another version or use Auto. Until then the login shell decides which binary wins on
          PATH.
        </SettingsWarnBanner>
      ))}

      <SettingsSection
        label="Languages"
        description="Pin the runtime version used by terminals and language servers on this host. Changes apply to new terminals; running terminals keep their environment."
        testId="toolchain-languages"
      >
        <Tabs
          value={tab}
          onValueChange={(value) => {
            if (isLanguage(value)) {
              setTab(value);
            }
          }}
        >
          <TabsList className="w-full">
            {TOOLCHAIN_LANGUAGES.map((language) => {
              const count = discovery.data?.runtimes.filter(
                (runtime) => runtime.language === language,
              ).length;
              return (
                <TabsTrigger key={language} value={language}>
                  {RUNTIME_LANGUAGE_COPY[language].title}
                  {count === undefined ? null : (
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {count}
                    </span>
                  )}
                </TabsTrigger>
              );
            })}
          </TabsList>
          {TOOLCHAIN_LANGUAGES.map((language) => (
            <TabsContent key={language} value={language}>
              {discovery.data === undefined ? (
                <RowListSkeleton rows={3} testId="toolchain-runtimes-loading" />
              ) : (
                <OrgRuntimePanel
                  orgId={orgId}
                  language={language}
                  discovery={discovery.data}
                  settings={current}
                  pinPending={save.isPending}
                  onPin={(runtimeId, notice) => pinRuntime(language, runtimeId, notice)}
                />
              )}
            </TabsContent>
          ))}
        </Tabs>
      </SettingsSection>

      <OrgToolchainShellSection
        mode={current.mode}
        shell={current.shell}
        shells={discovery.data?.shells ?? []}
        extraPathDirs={current.extraPathDirs}
        dirty={dirty}
        pending={save.isPending}
        onPatch={patchDraft}
        onSave={() => save.mutate({ next: current })}
        onDiscard={() => setDraft(saved)}
      />

      {discovery.isPending && !discovery.data ? (
        <SettingsSection label="Dependencies" description="Resolved through the effective PATH.">
          <RowListSkeleton rows={4} testId="toolchain-loading" />
        </SettingsSection>
      ) : (
        discovery.data && (
          <OrgToolchainCommands
            discovery={discovery.data}
            overrides={current.commandOverrides}
            onOverrideChange={(command, value) => {
              const overrides = { ...current.commandOverrides };
              if (value.trim().length === 0) {
                delete overrides[command];
              } else {
                overrides[command] = value.trim();
              }
              patchDraft({ commandOverrides: overrides });
            }}
            onInstall={(serverId) => install.mutate(serverId)}
            installBusy={install.isPending}
          />
        )
      )}

      <EffectivePathSection
        dirs={discovery.data?.effectiveDirs ?? []}
        pending={discovery.isPending}
      />
    </div>
  );
}

function EffectivePathSection({ dirs, pending }: { dirs: string[]; pending: boolean }) {
  return (
    <SettingsSection
      label="Effective PATH"
      description={
        dirs.length > 0
          ? `${dirs.length} directories, in resolution order.`
          : 'Press Refresh to see the resolved order.'
      }
    >
      {pending && dirs.length === 0 ? (
        <RowListSkeleton rows={3} testId="toolchain-effective-loading" />
      ) : (
        <div
          className="flex flex-col divide-y rounded-md border"
          data-testid="toolchain-effective-dirs"
        >
          {dirs.map((dir, index) => (
            <div key={dir} className="flex items-baseline gap-3 px-3 py-1.5">
              <span className="w-4 shrink-0 text-right text-[11px] text-muted-foreground">
                {index + 1}
              </span>
              <span className="truncate font-mono text-xs">{dir}</span>
            </div>
          ))}
        </div>
      )}
    </SettingsSection>
  );
}
