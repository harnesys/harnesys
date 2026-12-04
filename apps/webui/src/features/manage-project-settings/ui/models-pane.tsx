import type { DiscoveredModelView, ProviderExportBundle } from '@harnesys/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DownloadIcon, KeyRoundIcon, PlusIcon, UploadIcon } from 'lucide-react';
import type { ChangeEvent } from 'react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { ModelSelect } from '@/features/manage-agent/ui/model-select';
import { catalogQuery } from '@/shared/api';
import { orgSettingsQuery, orgSettingsQueryKey, patchOrgSettings } from '@/shared/api/org-skills';
import { studioPath } from '@/shared/config/routes';
import { alert, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { EntityAddCard, EntityCardGrid } from '@/shared/ui/entity-card';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { toast } from '@/shared/ui/toast';
import {
  useAttachProviderModel,
  useCreateProvider,
  useDeleteProvider,
  useDetachProviderModel,
  useDiscoverProviderModels,
  useExportProviders,
  useImportProviders,
  useProviders,
  useUpdateProvider,
  useUpdateProviderModel,
} from '../model/use-providers';
import { ProviderCard } from './provider-card';
import { ProviderDetailSheet } from './provider-detail-sheet';
import { driverDefaultUrl, providerMatchesQuery } from './provider-display';
import { ProviderForm } from './provider-form';
import { type ProviderFilter, ProvidersToolbar } from './providers-toolbar';

export function ModelsPane({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const catalog = useQuery(catalogQuery).data;
  const providersQuery = useProviders(orgId);
  const providers = providersQuery.data ?? [];
  const settingsQuery = useQuery(orgSettingsQuery(orgId));
  const defaultModelId = settingsQuery.data?.defaultModelId ?? '';
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ProviderFilter>('all');
  const [foundByProvider, setFoundByProvider] = useState<Record<string, DiscoveredModelView[]>>({});
  const create = useCreateProvider(orgId);
  const update = useUpdateProvider(orgId);
  const remove = useDeleteProvider(orgId);
  const discover = useDiscoverProviderModels(orgId);
  const attach = useAttachProviderModel(orgId);
  const patchModel = useUpdateProviderModel(orgId);
  const detach = useDetachProviderModel(orgId);
  const exportProviders = useExportProviders(orgId);
  const importProviders = useImportProviders(orgId);
  const importFileRef = useRef<HTMLInputElement>(null);
  const selected = selectedProviderId
    ? (providers.find((item) => item.id === selectedProviderId) ?? null)
    : null;
  const enabledCount = providers.filter((item) => item.enabled).length;
  const counts: Record<ProviderFilter, number> = {
    all: providers.length,
    enabled: enabledCount,
    disabled: providers.length - enabledCount,
  };
  const needle = search.trim().toLowerCase();
  const visible = providers.filter((item) => {
    if (filter === 'enabled' && !item.enabled) {
      return false;
    }
    if (filter === 'disabled' && item.enabled) {
      return false;
    }
    if (!needle) {
      return true;
    }
    return providerMatchesQuery(item, needle, driverDefaultUrl(item.driver, catalog));
  });

  function openCreateProvider() {
    void dialog
      .open(ProviderForm, {
        title: 'Add provider',
        description: 'Pick the driver and the API, Token Plan, Coding Plan, or region host.',
        className: 'sm:max-w-sm',
      })
      .then((draft) => {
        if (!draft) {
          return;
        }
        void create.mutateAsync(draft).then((provider) => {
          setSelectedProviderId(provider.id);
        });
      });
  }

  async function handleExport() {
    try {
      const bundle = await exportProviders.mutateAsync();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'harnesys-providers.json';
      anchor.click();
      URL.revokeObjectURL(url);
      toast.add({
        title: 'Providers exported',
        description: `${bundle.providers.length} providers`,
      });
    } catch (err) {
      toast.add({
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'unknown error',
      });
    }
  }

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    try {
      const bundle = JSON.parse(await file.text()) as ProviderExportBundle;
      const result = await importProviders.mutateAsync(bundle);
      toast.add({
        title: 'Providers imported',
        description: `providers: ${result.providersCreated} created, ${result.providersUpdated} updated; models: ${result.modelsCreated} created, ${result.modelsUpdated} updated`,
      });
    } catch (err) {
      toast.add({
        title: 'Import failed',
        description: err instanceof Error ? err.message : 'invalid file',
      });
    }
  }

  function handleDeleteProvider(id: string, name: string) {
    void alert
      .confirm({
        title: `Delete ${name}?`,
        description:
          'Its attached models are removed. Agents that use them cannot start new runs until another model is chosen.',
        confirmText: 'Delete',
        variant: 'destructive',
      })
      .then((confirmed) => {
        if (!confirmed) {
          return;
        }
        void remove.mutateAsync(id).then(() => {
          setFoundByProvider((current) => {
            const next = { ...current };
            delete next[id];
            return next;
          });
          setSelectedProviderId((current) => (current === id ? null : current));
        });
      });
  }

  async function saveDefaultModel(modelId: string | null): Promise<void> {
    try {
      const next = await patchOrgSettings(orgId, { defaultModelId: modelId ?? '' });
      queryClient.setQueryData(orgSettingsQueryKey(orgId), next);
    } catch (error) {
      toast.add({
        title: 'Default model',
        description: error instanceof Error ? error.message : 'Could not save',
      });
    }
  }

  return (
    <div className="flex w-full flex-col gap-6" data-testid="models-pane">
      <div className="flex flex-col gap-6">
        <SettingsPageHead
          title="Providers"
          count={providers.length}
          description="LLM and embedding endpoints available to every agent. A provider owns its connection, its vault key, and the models agents can pick."
          actions={
            <>
              <Button
                variant="outline"
                data-testid="providers-export"
                disabled={exportProviders.isPending || providers.length === 0}
                onClick={() => void handleExport()}
              >
                <DownloadIcon />
                Export
              </Button>
              <Button
                variant="outline"
                data-testid="providers-import"
                disabled={importProviders.isPending}
                onClick={() => importFileRef.current?.click()}
              >
                <UploadIcon />
                Import
              </Button>
              <input
                ref={importFileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                data-testid="providers-import-file"
                onChange={(event) => void handleImportFile(event)}
              />
              <Button onClick={openCreateProvider}>
                <PlusIcon />
                Add provider
              </Button>
            </>
          }
        />
        <ProvidersToolbar
          search={search}
          onSearchChange={setSearch}
          filter={filter}
          onFilterChange={setFilter}
          counts={counts}
        />
        <Field className="max-w-md rounded-lg border border-border/60 p-3">
          <FieldLabel htmlFor="default-model">Default model for new agents</FieldLabel>
          <ModelSelect
            id="default-model"
            orgId={orgId}
            value={defaultModelId || null}
            triggerClassName="w-full"
            onChange={(value) => void saveDefaultModel(value)}
          />
          <FieldDescription>
            Seeds missing model nodes when an agent is created. Existing agents keep the model
            stored in their graph.
          </FieldDescription>
        </Field>

        {providersQuery.isError ? (
          <SettingsErrorBanner
            message={
              providersQuery.error instanceof Error
                ? providersQuery.error.message
                : 'Could not load providers'
            }
            onRetry={() => void providersQuery.refetch()}
            testId="providers-error"
          />
        ) : null}
        {providersQuery.isPending ? <RowListSkeleton rows={3} testId="providers-loading" /> : null}

        {providersQuery.isSuccess ? (
          <>
            {providers.length > 0 && visible.length === 0 ? (
              <SettingsEmpty
                title="No providers match"
                description="Try a different name, driver, URL, or status filter."
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearch('');
                      setFilter('all');
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : null}
            <EntityCardGrid className="lg:grid-cols-3">
              {visible.map((provider) => (
                <ProviderCard
                  key={provider.id}
                  provider={provider}
                  defaultUrl={driverDefaultUrl(provider.driver, catalog)}
                  onOpen={() => setSelectedProviderId(provider.id)}
                />
              ))}
              <EntityAddCard
                title="Add provider"
                description="Connect an LLM or embedding endpoint"
                onClick={openCreateProvider}
              />
            </EntityCardGrid>
            <p className="flex items-center gap-2 text-muted-foreground text-xs">
              <KeyRoundIcon className="size-3.5 shrink-0" />
              <span>
                API keys live in the vault, not on this page. Rotating a secret updates every
                provider that references it.{' '}
                <Link
                  to={studioPath.settings(orgId, 'secrets')}
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  Open Secrets
                </Link>
              </span>
            </p>
          </>
        ) : null}
      </div>

      <ProviderDetailSheet
        provider={selected}
        orgId={orgId}
        catalog={catalog}
        found={selected ? (foundByProvider[selected.id] ?? null) : null}
        discovering={discover.isPending}
        deleting={remove.isPending}
        onClose={() => setSelectedProviderId(null)}
        onUpdate={(patch) => update.mutate(patch)}
        onDiscover={() => {
          if (!selected) {
            return;
          }
          void discover.mutateAsync(selected.id).then((result) => {
            setFoundByProvider((current) => ({ ...current, [selected.id]: result.found }));
          });
        }}
        onAttach={(input) => attach.mutate(input)}
        onPatchModel={(input) => patchModel.mutate(input)}
        onDetach={(input) => detach.mutate(input)}
        onDelete={() => {
          if (selected) {
            handleDeleteProvider(selected.id, selected.name);
          }
        }}
      />
    </div>
  );
}
