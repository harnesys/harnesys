import type { AccountsListResponse } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { ChevronRightIcon } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { type AddonSourceEntry, browseOrgAddonSourceKind } from '@/shared/api/addon-sources';
import { accountsQuery } from '@/shared/api/apps';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsErrorBanner, SettingsWarnBanner } from '@/shared/ui/settings-kit';
import type { AddonSourceKindOption } from '../model/use-addon-source-tabs';

export interface AddonSourceSelection {
  addonId: string;
  sourceKindId: string;
  folderId: string;
  name: string;
  accountId?: string;
}

export interface AddonSourceSelectProps {
  orgId: string;
  options: AddonSourceKindOption[];
  selectedValue: string;
  onSelectKind: (value: string) => void;
  accountId: string | undefined;
  onAccountChange: (accountId: string | undefined) => void;
  onSelection: (selection: AddonSourceSelection | null) => void;
  onDefaultName: (name: string) => void;
}

interface BrowsePathEntry {
  id: string;
  name: string;
}

export function AddonSourceSelect({
  orgId,
  options,
  selectedValue,
  onSelectKind,
  accountId,
  onAccountChange,
  onSelection,
  onDefaultName,
}: AddonSourceSelectProps) {
  const selected = options.find((option) => valueFor(option) === selectedValue) ?? null;
  useEffect(() => {
    if (options.length === 0) {
      return;
    }
    if (options.some((option) => valueFor(option) === selectedValue)) {
      return;
    }
    const first = options[0];
    onSelectKind(valueFor(first));
    onSelection(null);
    onAccountChange(first.kind.accountIds[0]);
  }, [selectedValue, options, onSelectKind, onSelection, onAccountChange]);
  const kindItems = options.map((option) => ({
    value: valueFor(option),
    label: option.kind.title,
  }));
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <span className="font-medium text-sm">Add-on source</span>
        <Select
          items={kindItems}
          value={selectedValue}
          onValueChange={(next) => {
            if (typeof next !== 'string') {
              return;
            }
            const option = options.find((item) => valueFor(item) === next);
            onSelectKind(next);
            onSelection(null);
            onAccountChange(option?.kind.accountIds[0]);
          }}
        >
          <SelectTrigger size="sm" className="w-full" aria-label="Add-on source kind">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="w-full" align="start">
            {options.map((option) => (
              <SelectItem key={valueFor(option)} value={valueFor(option)}>
                {option.addonTitle} · {option.kind.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {selected ? (
        <AddonKindBrowser
          key={selectedValue}
          orgId={orgId}
          option={selected}
          accountId={accountId}
          onAccountChange={onAccountChange}
          onSelection={onSelection}
          onDefaultName={onDefaultName}
        />
      ) : (
        <p className="text-muted-foreground text-xs">Choose an add-on source kind.</p>
      )}
    </div>
  );
}

function AddonKindBrowser({
  orgId,
  option,
  accountId,
  onAccountChange,
  onSelection,
  onDefaultName,
}: {
  orgId: string;
  option: AddonSourceKindOption;
  accountId: string | undefined;
  onAccountChange: (accountId: string | undefined) => void;
  onSelection: (selection: AddonSourceSelection | null) => void;
  onDefaultName: (name: string) => void;
}) {
  const { kind, addonId } = option;
  const accounts = useQuery(accountsQuery(orgId));
  if (kind.connection && kind.accountIds.length === 0) {
    return (
      <SettingsWarnBanner title="Bind an account first">
        This source kind uses the {kind.connection} connection. Bind an account before browsing.
      </SettingsWarnBanner>
    );
  }
  const accountSelect =
    kind.accountIds.length > 1 ? (
      <Select
        value={accountId ?? ''}
        onValueChange={(next) => {
          if (typeof next === 'string') {
            onAccountChange(next);
          }
        }}
      >
        <SelectTrigger size="sm" className="w-full" aria-label="Account">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="w-full" align="start">
          {kind.accountIds.map((id) => (
            <SelectItem key={id} value={id}>
              {accountLabel(accounts.data, id)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    ) : null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {accountSelect}
      {kind.mount === 'git' ? (
        <GitKindList
          orgId={orgId}
          addonId={addonId}
          option={option}
          accountId={accountId}
          onSelection={onSelection}
          onDefaultName={onDefaultName}
        />
      ) : (
        <CloudKindBrowser
          orgId={orgId}
          addonId={addonId}
          option={option}
          accountId={accountId}
          onSelection={onSelection}
          onDefaultName={onDefaultName}
        />
      )}
    </div>
  );
}

function CloudKindBrowser({
  orgId,
  addonId,
  option,
  accountId,
  onSelection,
  onDefaultName,
}: {
  orgId: string;
  addonId: string;
  option: AddonSourceKindOption;
  accountId: string | undefined;
  onSelection: (selection: AddonSourceSelection | null) => void;
  onDefaultName: (name: string) => void;
}) {
  const [path, setPath] = useState<BrowsePathEntry[]>([]);
  const folderId = path.length > 0 ? path[path.length - 1]?.id : undefined;
  const browse = useQuery({
    queryKey: [
      'addon-source-kind-browse',
      orgId,
      addonId,
      option.kind.id,
      accountId ?? '',
      folderId ?? 'root',
    ] as const,
    queryFn: () =>
      browseOrgAddonSourceKind(orgId, addonId, option.kind.id, {
        ...(folderId ? { folderId } : {}),
        ...(accountId ? { accountId } : {}),
      }),
  });
  const rootLabel = option.kind.rootTitle ?? 'Root';
  const currentName = path.length > 0 ? (path[path.length - 1]?.name ?? '') : rootLabel;
  const canSelectRoot = option.kind.supportsRootMount === true;
  const select = () => {
    const folder = folderId ?? 'root';
    onSelection({
      addonId,
      sourceKindId: option.kind.id,
      folderId: folder,
      name: currentName,
      ...(accountId ? { accountId } : {}),
    });
    onDefaultName(currentName);
  };
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-0.5 text-xs">
        <button
          type="button"
          className="rounded px-1 py-0.5 hover:bg-muted"
          onClick={() => {
            setPath([]);
            onSelection(null);
          }}
        >
          {rootLabel}
        </button>
        {path.map((entry, index) => (
          <Fragment key={entry.id}>
            <ChevronRightIcon className="size-3 text-muted-foreground" aria-hidden />
            <button
              type="button"
              className="max-w-40 truncate rounded px-1 py-0.5 hover:bg-muted"
              onClick={() => {
                setPath((current) => current.slice(0, index + 1));
                onSelection(null);
              }}
            >
              {entry.name}
            </button>
          </Fragment>
        ))}
      </div>
      {browse.isError ? (
        <SettingsErrorBanner
          message={browse.error instanceof Error ? browse.error.message : String(browse.error)}
          onRetry={() => void browse.refetch()}
        />
      ) : null}
      {browse.isPending ? (
        <p className="px-1 text-muted-foreground text-xs" role="status">
          Loading...
        </p>
      ) : null}
      <div className="flex max-h-52 min-w-0 flex-col overflow-y-auto rounded-md border p-1">
        {(browse.data?.entries ?? [])
          .filter((entry) => entry.kind === 'folder')
          .map((entry) => (
            <button
              key={entry.id}
              type="button"
              className="flex min-w-0 items-center gap-2 rounded px-1.5 py-1 text-left text-[13px] hover:bg-muted"
              onClick={() => {
                setPath((current) => [...current, { id: entry.id, name: entry.name }]);
                onSelection(null);
              }}
            >
              <span className="truncate">{entry.name}</span>
            </button>
          ))}
        {!browse.isPending && (browse.data?.entries ?? []).length === 0 ? (
          <p className="p-2 text-center text-muted-foreground text-xs">No folders</p>
        ) : null}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={path.length === 0 && !canSelectRoot}
        onClick={select}
      >
        Use this folder
      </Button>
      <p className="text-muted-foreground text-xs">
        Source name: <span className="font-mono">{currentName || 'Unavailable'}</span>
      </p>
    </div>
  );
}

function GitKindList({
  orgId,
  addonId,
  option,
  accountId,
  onSelection,
  onDefaultName,
}: {
  orgId: string;
  addonId: string;
  option: AddonSourceKindOption;
  accountId: string | undefined;
  onSelection: (selection: AddonSourceSelection | null) => void;
  onDefaultName: (name: string) => void;
}) {
  const [filter, setFilter] = useState('');
  const browse = useQuery({
    queryKey: [
      'addon-source-kind-browse',
      orgId,
      addonId,
      option.kind.id,
      accountId ?? '',
      'root',
    ] as const,
    queryFn: () =>
      browseOrgAddonSourceKind(orgId, addonId, option.kind.id, {
        ...(accountId ? { accountId } : {}),
      }),
  });
  const entries = (browse.data?.entries ?? []).filter((entry) =>
    entry.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const choose = (entry: AddonSourceEntry) => {
    onSelection({
      addonId,
      sourceKindId: option.kind.id,
      folderId: entry.id,
      name: entry.name,
      ...(accountId ? { accountId } : {}),
    });
    onDefaultName(entry.name);
  };
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Input
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        placeholder="Filter repositories"
        aria-label="Filter repositories"
        className="h-7 text-[13px]"
      />
      {browse.isError ? (
        <SettingsErrorBanner
          message={browse.error instanceof Error ? browse.error.message : String(browse.error)}
          onRetry={() => void browse.refetch()}
        />
      ) : null}
      {browse.isPending ? (
        <p className="px-1 text-muted-foreground text-xs" role="status">
          Loading...
        </p>
      ) : null}
      <div className="flex max-h-52 min-w-0 flex-col overflow-y-auto rounded-md border p-1">
        {entries.map((entry) => (
          <div key={entry.id} className="flex min-w-0 items-center gap-2 px-1 py-1">
            <span className="min-w-0 flex-1 truncate text-[13px]">{entry.name}</span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => choose(entry)}
              aria-label={`Select ${entry.name}`}
            >
              Select
            </Button>
          </div>
        ))}
        {!browse.isPending && entries.length === 0 ? (
          <p className="p-2 text-center text-muted-foreground text-xs">No repositories available</p>
        ) : null}
      </div>
    </div>
  );
}

function valueFor(option: AddonSourceKindOption): string {
  return `${option.addonId}:${option.kind.id}`;
}

function accountLabel(accounts: AccountsListResponse | undefined, id: string): string {
  const account = accounts?.accounts.find((entry) => entry.id === id);
  return account?.label || account?.externalAccountId || 'Unavailable';
}
