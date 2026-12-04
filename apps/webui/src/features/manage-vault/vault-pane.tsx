import type { VaultEntry, VaultEntryKind } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRoundIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useProviders } from '@/features/manage-project-settings/model/use-providers';
import { deleteVaultEntry, putVaultEntry, vaultQuery, vaultQueryKeyFor } from '@/shared/api/vault';
import { studioPath } from '@/shared/config/routes';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import {
  SettingsFilterCount,
  SettingsPageHead,
  SettingsPanel,
  SettingsSearch,
  SettingsToolbar,
} from '@/shared/ui/settings-page';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { toast } from '@/shared/ui/toast';
import { VaultEntryFormSheet } from './vault-entry-form-sheet';
import {
  deleteDescription,
  providersUsingSecret,
  VAULT_FILTER_LABELS,
  VAULT_FILTERS,
  type VaultEntryInput,
  type VaultFilter,
  vaultEntryKey,
  vaultKindLabel,
  vaultReference,
} from './vault-entry-model';
import { VaultEntrySheet } from './vault-entry-sheet';
import { VaultEmptyRow, VaultList } from './vault-list';

interface VaultValueUpdate {
  entry: VaultEntry;
  value: string;
}

export function VaultPane({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const vault = useQuery(vaultQuery(orgId));
  const providers = useProviders(orgId).data ?? [];
  const [filter, setFilter] = useState<VaultFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKind, setFormKind] = useState<VaultEntryKind>('secret');
  const [formError, setFormError] = useState<string | null>(null);

  const items = vault.data?.items ?? [];
  const normalizedSearch = search.trim().toLowerCase();
  const searching = normalizedSearch.length > 0;
  const secrets = items.filter((entry) => entry.kind === 'secret');
  const variables = items.filter((entry) => entry.kind === 'variable');
  const visibleSecrets = secrets.filter((entry) => matchesQuery(entry, normalizedSearch));
  const visibleVariables = variables.filter((entry) => matchesQuery(entry, normalizedSearch));
  const noMatches =
    searching && items.length > 0 && visibleSecrets.length + visibleVariables.length === 0;
  const showSecrets = sectionVisible(
    filter,
    'secret',
    items.length,
    visibleSecrets.length,
    searching,
  );
  const showVariables = sectionVisible(
    filter,
    'variable',
    items.length,
    visibleVariables.length,
    searching,
  );
  const filterCounts: Record<VaultFilter, number> = {
    all: items.length,
    secret: secrets.length,
    variable: variables.length,
  };
  const selectedEntry = selectedKey
    ? (items.find((entry) => vaultEntryKey(entry) === selectedKey) ?? null)
    : null;

  const createMutation = useMutation({
    mutationFn: (input: VaultEntryInput) =>
      putVaultEntry(orgId, input.name, { kind: input.kind, value: input.value }),
    onSuccess: async (_result, input) => {
      await queryClient.invalidateQueries({ queryKey: vaultQueryKeyFor(orgId) });
      setFormError(null);
      setFormOpen(false);
      setSearch('');
      toast.add({
        title: `${vaultKindLabel(input.kind)} saved`,
        description: input.name,
      });
    },
    onError: (err: Error) => {
      setFormError(err.message || 'Failed to save vault entry');
    },
  });

  const updateMutation = useMutation({
    mutationFn: (input: VaultValueUpdate) =>
      putVaultEntry(orgId, input.entry.name, { kind: input.entry.kind, value: input.value }),
    onSuccess: async (_result, input) => {
      await queryClient.invalidateQueries({ queryKey: vaultQueryKeyFor(orgId) });
      setSelectedKey(null);
      toast.add({
        title: `${vaultKindLabel(input.entry.kind)} updated`,
        description: input.entry.name,
      });
    },
    onError: (err: Error) => {
      toast.add({ title: err.message || 'Failed to update vault entry' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (entryName: string) => deleteVaultEntry(orgId, entryName),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: vaultQueryKeyFor(orgId) });
      setSelectedKey(null);
    },
    onError: (err: Error) => {
      toast.add({ title: err.message || 'Failed to delete vault entry' });
    },
  });

  const openNewEntry = (kind: VaultEntryKind) => {
    setSelectedKey(null);
    setFormError(null);
    setFormKind(kind);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setFormError(null);
  };

  const onDelete = (entry: VaultEntry) => {
    void alert
      .confirm({
        title: `Delete ${entry.kind} “${entry.name}”?`,
        description: deleteDescription(entry, providersUsingSecret(entry, providers)),
        confirmText: 'Delete',
        variant: 'destructive',
      })
      .then((ok) => {
        if (ok) {
          deleteMutation.mutate(entry.name);
        }
      });
  };

  return (
    <div className="flex w-full flex-col gap-6" data-testid="vault-pane">
      <SettingsPageHead
        title="Secrets"
        count={items.length}
        description="Encrypted values that providers, MCP servers, and add-ons reference by name. Secrets are write-only; variables can be read back by authorized members."
        actions={
          <Button onClick={() => openNewEntry('secret')} data-testid="vault-add">
            <PlusIcon />
            New entry
          </Button>
        }
      />
      <SettingsToolbar>
        <SettingsSearch
          value={search}
          onValueChange={setSearch}
          placeholder="Search name or reference"
          ariaLabel="Search secrets"
          className="sm:w-72"
        />
        <Tabs
          className="ml-auto"
          value={filter}
          onValueChange={(value) => {
            if (VAULT_FILTERS.some((item) => item === value)) {
              setFilter(value);
            }
          }}
        >
          <TabsList aria-label="Filter by kind">
            {VAULT_FILTERS.map((value) => (
              <TabsTrigger key={value} value={value}>
                {VAULT_FILTER_LABELS[value]}
                <SettingsFilterCount value={filterCounts[value]} />
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </SettingsToolbar>
      {vault.isError ? (
        <SettingsErrorBanner
          message={
            vault.error instanceof Error
              ? vault.error.message
              : 'Could not load secrets and variables'
          }
          onRetry={() => void vault.refetch()}
          testId="vault-error"
        />
      ) : null}
      {vault.isPending ? <RowListSkeleton rows={4} testId="vault-loading" /> : null}
      {noMatches ? (
        <SettingsEmpty
          title="No entries match"
          description="Try a different name or reference."
          action={
            <Button type="button" variant="outline" size="sm" onClick={() => setSearch('')}>
              Clear search
            </Button>
          }
          testId="vault-no-matches"
        />
      ) : null}
      {!vault.isPending && !vault.isError && !noMatches && showSecrets ? (
        <SettingsPanel
          title="Secrets"
          count={searching ? visibleSecrets.length : secrets.length}
          description={
            <>
              Referenced as <code className="font-mono text-foreground/80">secret:NAME</code> from
              providers and integrations.
            </>
          }
          testId="vault-section-secrets"
        >
          {visibleSecrets.length > 0 ? (
            <VaultList
              entries={visibleSecrets}
              providers={providers}
              onOpen={(entry) => setSelectedKey(vaultEntryKey(entry))}
            />
          ) : (
            <VaultEmptyRow kind="secret" />
          )}
        </SettingsPanel>
      ) : null}
      {!vault.isPending && !vault.isError && !noMatches && showVariables ? (
        <SettingsPanel
          title="Variables"
          count={searching ? visibleVariables.length : variables.length}
          description={
            <>
              Non-secret values, referenced as{' '}
              <code className="font-mono text-foreground/80">var:NAME</code>.
            </>
          }
          testId="vault-section-variables"
        >
          {visibleVariables.length > 0 ? (
            <VaultList
              entries={visibleVariables}
              providers={providers}
              onOpen={(entry) => setSelectedKey(vaultEntryKey(entry))}
            />
          ) : (
            <VaultEmptyRow kind="variable" />
          )}
        </SettingsPanel>
      ) : null}
      {!vault.isPending && !vault.isError ? (
        <p className="flex items-center gap-2 text-muted-foreground text-xs">
          <KeyRoundIcon className="size-3.5 shrink-0" />
          <span>
            Rotating a secret updates every consumer on its next request. Provider keys are linked
            from{' '}
            <Link
              to={studioPath.settings(orgId, 'providers')}
              className="underline underline-offset-2 hover:text-foreground"
            >
              Providers
            </Link>
            .
          </span>
        </p>
      ) : null}
      <VaultEntrySheet
        orgId={orgId}
        providers={providers}
        entry={selectedEntry}
        busy={updateMutation.isPending}
        deleting={deleteMutation.isPending}
        onClose={() => setSelectedKey(null)}
        onSave={(entry, value) => updateMutation.mutate({ entry, value })}
        onDelete={onDelete}
      />
      <VaultEntryFormSheet
        open={formOpen}
        initialKind={formKind}
        pending={createMutation.isPending}
        error={formError}
        onClose={closeForm}
        onSubmit={(input) => {
          setFormError(null);
          createMutation.mutate(input);
        }}
      />
    </div>
  );
}

function sectionVisible(
  filter: VaultFilter,
  kind: VaultEntryKind,
  total: number,
  matched: number,
  searching: boolean,
): boolean {
  if (filter !== 'all' && filter !== kind) {
    return false;
  }
  return total === 0 || matched > 0 || !searching;
}

function matchesQuery(entry: VaultEntry, query: string): boolean {
  if (query.length === 0) {
    return true;
  }
  return vaultReference(entry.name, entry.kind).toLowerCase().includes(query);
}
