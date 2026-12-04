import { useQuery } from '@tanstack/react-query';
import { RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import { accountsQuery, appsQuery, catalogQuery } from '@/shared/api/apps';
import { Button } from '@/shared/ui/button';
import { EntityCardGrid } from '@/shared/ui/entity-card';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import {
  SettingsFilterCount,
  SettingsPageHead,
  SettingsSearch,
  SettingsToolbar,
} from '@/shared/ui/settings-page';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { ProviderCard } from './provider-card.tsx';
import { isConnected, providerSearchText, providerViews } from './provider-views.ts';

type AppsFilter = 'all' | 'connected' | 'not-connected';

const FILTERS: Array<{ value: AppsFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'connected', label: 'Connected' },
  { value: 'not-connected', label: 'Not connected' },
];

export function AppsPane({ orgId }: { orgId: string }) {
  const catalogResult = useQuery(catalogQuery(orgId));
  const appsResult = useQuery(appsQuery(orgId));
  const accountsResult = useQuery(accountsQuery(orgId));
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AppsFilter>('all');

  const catalog = catalogResult.data;
  const loadError = catalogResult.error ?? appsResult.error ?? accountsResult.error;
  const pending = catalogResult.isPending || appsResult.isPending || accountsResult.isPending;

  const refresh = () => {
    void catalogResult.refetch();
    void appsResult.refetch();
    void accountsResult.refetch();
  };

  const providers = catalog
    ? providerViews(
        catalog,
        appsResult.data?.apps ?? [],
        accountsResult.data?.accounts ?? [],
      ).filter((view) => view.provider.appKinds.length + view.provider.accountKinds.length > 0)
    : [];

  const query = search.trim().toLowerCase();
  const visible = providers.filter((view) => {
    const connected = isConnected(view.counts);
    if (filter === 'connected' && !connected) {
      return false;
    }
    if (filter === 'not-connected' && connected) {
      return false;
    }
    return query === '' || providerSearchText(view.provider).includes(query);
  });

  const connectedCount = providers.filter((view) => isConnected(view.counts)).length;
  const filterCounts: Record<AppsFilter, number> = {
    all: providers.length,
    connected: connectedCount,
    'not-connected': providers.length - connectedCount,
  };
  const clearFilters = () => {
    setSearch('');
    setFilter('all');
  };

  return (
    <div className="flex w-full flex-col gap-6" data-testid="manage-apps-pane">
      <SettingsPageHead
        title="Apps"
        count={pending || !catalog ? undefined : providers.length}
        description="Provider applications and connected accounts shared by every add-on. Connect once here; add-ons request access to the account they need."
        actions={
          <Button type="button" variant="outline" onClick={refresh} data-testid="apps-refresh">
            <RefreshCwIcon />
            Refresh
          </Button>
        }
      />
      {loadError ? (
        <SettingsErrorBanner
          message={loadError.message}
          onRetry={refresh}
          testId="manage-apps-error"
        />
      ) : null}
      {!loadError && (pending || !catalog) ? (
        <RowListSkeleton rows={3} testId="manage-apps-loading" />
      ) : null}
      {!loadError && !pending && catalog ? (
        <>
          {providers.length > 0 ? (
            <SettingsToolbar>
              <SettingsSearch
                value={search}
                onValueChange={setSearch}
                placeholder="Search apps"
                ariaLabel="Search apps"
              />
              <Tabs
                className="ml-auto"
                value={filter}
                onValueChange={(next) => {
                  if (next === 'all' || next === 'connected' || next === 'not-connected') {
                    setFilter(next);
                  }
                }}
              >
                <TabsList>
                  {FILTERS.map((item) => (
                    <TabsTrigger key={item.value} value={item.value}>
                      {item.label}
                      <SettingsFilterCount value={filterCounts[item.value]} />
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </SettingsToolbar>
          ) : null}
          {providers.length === 0 ? (
            <SettingsEmpty
              title="No providers installed"
              description="Install an integration that registers apps and accounts."
              testId="apps-empty"
            />
          ) : null}
          {providers.length > 0 && visible.length === 0 ? (
            <SettingsEmpty
              title="No matching apps"
              description="Nothing matches this search or connection filter."
              action={
                <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
              testId="apps-empty"
            />
          ) : null}
          {visible.length > 0 ? (
            <div data-testid="apps-grid">
              <EntityCardGrid className="lg:grid-cols-3">
                {visible.map((view) => (
                  <ProviderCard key={view.provider.id} orgId={orgId} view={view} />
                ))}
              </EntityCardGrid>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
