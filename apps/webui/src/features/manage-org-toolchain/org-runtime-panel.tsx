import type {
  ToolchainDiscovery,
  ToolchainLanguage,
  ToolchainRuntimeMutationResponse,
  ToolchainRuntimeVersion,
  ToolchainSettings,
} from '@harnesys/contracts';
import { TOOLCHAIN_RUNTIME_SETTING_KEY } from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { orgLspQueryKey } from '@/shared/api/org-lsp';
import {
  installOrgRuntime,
  orgToolchainQueryKey,
  reinstallOrgRuntime,
  removeOrgRuntime,
  updateOrgRuntime,
} from '@/shared/api/org-toolchain';
import { alert } from '@/shared/services/overlay';
import { SettingsEmpty } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';
import { RuntimeInstallForm } from './runtime-install-form';
import { RUNTIME_LANGUAGE_COPY } from './runtime-labels';
import { RuntimeVersionList } from './runtime-version-list';

interface OrgRuntimePanelProps {
  orgId: string;
  language: ToolchainLanguage;
  discovery: ToolchainDiscovery;
  settings: ToolchainSettings;
  pinPending: boolean;
  onPin: (runtimeId: string | null, notice?: string) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

function updateNotice(
  title: string,
  response: ToolchainRuntimeMutationResponse,
  runtimeId: string,
): string {
  if (!response.changed) {
    return `${title} ${response.runtime.version} is already up to date`;
  }
  if (response.runtime.id === runtimeId) {
    return `${title} toolchain updated`;
  }
  return `${title} updated to ${response.runtime.version}`;
}

export function OrgRuntimePanel({
  orgId,
  language,
  discovery,
  settings,
  pinPending,
  onPin,
}: OrgRuntimePanelProps) {
  const queryClient = useQueryClient();
  const copy = RUNTIME_LANGUAGE_COPY[language];
  const [installVersion, setInstallVersion] = useState('');
  const runtimes = discovery.runtimes.filter((runtime) => runtime.language === language);

  function applyDiscovery(next: ToolchainDiscovery): void {
    queryClient.setQueryData(orgToolchainQueryKey(orgId), next);
    void queryClient.invalidateQueries({ queryKey: orgLspQueryKey(orgId) });
  }

  function invalidateDiscovery(): void {
    void queryClient.invalidateQueries({ queryKey: orgToolchainQueryKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: orgLspQueryKey(orgId) });
  }

  const install = useMutation({
    mutationFn: () => installOrgRuntime(orgId, language, installVersion.trim()),
    onSuccess: (response) => {
      applyDiscovery(response.discovery);
      setInstallVersion('');
      toast.add({ title: `${copy.title} ${response.runtime.version} installed` });
    },
    onError: (error) => {
      toast.add({ title: 'Install failed', description: errorMessage(error) });
    },
  });

  const update = useMutation({
    mutationFn: (runtimeId: string) => updateOrgRuntime(orgId, language, runtimeId),
    onSuccess: (response, runtimeId) => {
      applyDiscovery(response.discovery);
      const pinnedId = settings[TOOLCHAIN_RUNTIME_SETTING_KEY[language]];
      if (response.changed && pinnedId === runtimeId) {
        if (response.runtime.id !== runtimeId) {
          onPin(
            response.runtime.id,
            `${copy.title} updated to ${response.runtime.version} and pinned`,
          );
          return;
        }
        toast.add({ title: `${copy.title} updated` });
        return;
      }
      toast.add({ title: updateNotice(copy.title, response, runtimeId) });
    },
    onError: (error) => {
      toast.add({ title: 'Update failed', description: errorMessage(error) });
    },
  });

  const reinstall = useMutation({
    mutationFn: (runtimeId: string) => reinstallOrgRuntime(orgId, language, runtimeId),
    onSuccess: (response) => {
      applyDiscovery(response.discovery);
      toast.add({ title: `${copy.title} ${response.runtime.version} reinstalled` });
    },
    onError: (error) => {
      toast.add({ title: 'Reinstall failed', description: errorMessage(error) });
    },
  });

  const remove = useMutation({
    mutationFn: (runtime: ToolchainRuntimeVersion) => removeOrgRuntime(orgId, language, runtime.id),
    onSuccess: (_result, runtime) => {
      invalidateDiscovery();
      toast.add({ title: `${copy.title} ${runtime.version} removed` });
    },
    onError: (error) => {
      toast.add({ title: 'Remove failed', description: errorMessage(error) });
    },
  });

  async function confirmRemove(runtime: ToolchainRuntimeVersion): Promise<void> {
    const confirmed = await alert.confirm({
      title: `Remove ${copy.title} ${runtime.version}?`,
      description: `Deletes ${runtime.binDir}. Terminals already running keep their current environment until restarted.`,
      confirmText: 'Remove version',
      variant: 'destructive',
      testId: 'toolchain-runtime-remove-dialog',
    });
    if (confirmed) {
      remove.mutate(runtime);
    }
  }

  const pending =
    pinPending || install.isPending || update.isPending || reinstall.isPending || remove.isPending;

  return (
    <div className="flex flex-col gap-4" data-testid={`toolchain-language-${language}`}>
      <p className="text-muted-foreground text-xs">{copy.description}</p>

      {runtimes.length === 0 ? (
        <SettingsEmpty
          title={copy.emptyTitle}
          description={copy.emptyDescription}
          testId={`toolchain-${language}-empty`}
        />
      ) : (
        <RuntimeVersionList
          runtimes={runtimes}
          activeRuntimeId={discovery.activeRuntimes[language]}
          pinnedId={settings[TOOLCHAIN_RUNTIME_SETTING_KEY[language]]}
          pending={pending}
          onUse={onPin}
          onUpdate={(runtimeId) => update.mutate(runtimeId)}
          onReinstall={(runtimeId) => reinstall.mutate(runtimeId)}
          onRemove={(runtimeId) => {
            const runtime = runtimes.find((entry) => entry.id === runtimeId);
            if (runtime !== undefined) {
              void confirmRemove(runtime);
            }
          }}
        />
      )}

      <div className="flex flex-col gap-1.5 border-border/40 border-t pt-3">
        <p className="font-medium text-sm">Install version</p>
        <p className="text-muted-foreground text-xs leading-relaxed">{copy.installHelp}</p>
        <RuntimeInstallForm
          language={language}
          installer={discovery.installers[language]}
          value={installVersion}
          pending={install.isPending}
          placeholder={copy.installPlaceholder}
          onValueChange={setInstallVersion}
          onInstall={() => install.mutate()}
        />
      </div>
    </div>
  );
}
