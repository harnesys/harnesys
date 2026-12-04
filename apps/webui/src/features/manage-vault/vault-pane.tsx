import type { VaultEntry, VaultEntryKind } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { deleteVaultEntry, putVaultEntry, vaultQuery, vaultQueryKeyFor } from '@/shared/api/vault';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { SettingsPanel, SettingsSearch, SettingsToolbar } from '@/shared/ui/settings-page';
import { toast } from '@/shared/ui/toast';
import { VaultEntryFormSheet } from './vault-entry-form-sheet';
import {
  type VaultEntryInput,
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
    searching && items.length > 0 && visibleSecrets.length === 0 && visibleVariables.length === 0;
  const showSecrets = items.length === 0 || visibleSecrets.length > 0 || !searching;
  const showVariables = items.length === 0 || visibleVariables.length > 0 || !searching;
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
        description:
          entry.kind === 'secret'
            ? 'Providers or MCP configs that reference this secret will stop resolving until you recreate it.'
            : 'References to this variable will resolve empty until you recreate it.',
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
      <SettingsToolbar>
        <SettingsSearch
          value={search}
          onValueChange={setSearch}
          placeholder="Search name or reference"
          ariaLabel="Search secrets"
          className="sm:w-72"
        />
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
          actions={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => openNewEntry('secret')}
              data-testid="vault-add"
            >
              <PlusIcon />
              Add secret
            </Button>
          }
          testId="vault-section-secrets"
        >
          {visibleSecrets.length > 0 ? (
            <VaultList
              entries={visibleSecrets}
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
          actions={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => openNewEntry('variable')}
              data-testid="vault-add-variable"
            >
              <PlusIcon />
              Add variable
            </Button>
          }
          testId="vault-section-variables"
        >
          {visibleVariables.length > 0 ? (
            <VaultList
              entries={visibleVariables}
              onOpen={(entry) => setSelectedKey(vaultEntryKey(entry))}
            />
          ) : (
            <VaultEmptyRow kind="variable" />
          )}
        </SettingsPanel>
      ) : null}
      <VaultEntrySheet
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

function matchesQuery(entry: VaultEntry, query: string): boolean {
  if (query.length === 0) {
    return true;
  }
  return vaultReference(entry.name, entry.kind).toLowerCase().includes(query);
}
