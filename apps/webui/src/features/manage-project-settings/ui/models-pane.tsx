import type { DiscoveredModelView, ProviderExportBundle } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { PlusIcon, UploadIcon } from 'lucide-react';
import type { ChangeEvent } from 'react';
import { useRef, useState } from 'react';
import { catalogQuery } from '@/shared/api';
import { alert, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { EntityAddCard, EntityCardGrid } from '@/shared/ui/entity-card';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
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
  const catalog = useQuery(catalogQuery).data;
  const providersQuery = useProviders(orgId);
  const providers = providersQuery.data ?? [];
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
        description: 'Pick the driver and the API, Coding Plan, or region host.',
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
        description: 'Stored models on this provider leave the list.',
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

  return (
    <div className="flex w-full flex-col gap-6" data-testid="models-pane">
      <div className="flex flex-col gap-6">
        <ProvidersToolbar
          search={search}
          onSearchChange={setSearch}
          filter={filter}
          onFilterChange={setFilter}
          counts={counts}
          exporting={exportProviders.isPending}
          exportDisabled={providers.length === 0}
          onExport={() => void handleExport()}
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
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
              <Button size="sm" onClick={openCreateProvider}>
                <PlusIcon />
                Add provider
              </Button>
            </>
          }
        />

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
            <EntityCardGrid>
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
