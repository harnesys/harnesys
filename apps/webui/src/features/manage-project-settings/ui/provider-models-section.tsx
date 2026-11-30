import type { DiscoveredModelView, ProviderPublic } from '@harnesys/studio-shared';
import { PlusIcon, RefreshCwIcon, SearchIcon, XIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { openAddModelDialog } from '@/features/manage-model';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { type ModelRow, modelRows } from './model-rows';
import {
  type ModelAttachInput,
  type ModelDetachInput,
  type ModelPatchInput,
  ProviderModelRow,
} from './provider-model-row';
export function ProviderModelsSection({
  orgId,
  selected,
  found,
  discovering,
  onDiscover,
  onAttach,
  onPatchModel,
  onDetach,
}: {
  orgId: string;
  selected: ProviderPublic;
  found: DiscoveredModelView[] | null;
  discovering: boolean;
  onDiscover: () => void;
  onAttach: (input: ModelAttachInput) => void;
  onPatchModel: (input: ModelPatchInput) => void;
  onDetach: (input: ModelDetachInput) => void;
}) {
  const [modelSearch, setModelSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const rows = modelRows(selected.models, found);
  const needle = modelSearch.trim().toLowerCase();
  const filteredRows = needle
    ? rows.filter((row) => row.name.toLowerCase().includes(needle))
    : rows;
  const attached = filteredRows.filter((row) => row.saved);
  const available = filteredRows.filter((row) => !row.saved);
  return (
    <div className="mt-8">
      <div className="flex h-8 items-center gap-1">
        <p className="font-medium text-sm">Models</p>
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label="Search models"
            aria-pressed={searchOpen}
            onClick={() => {
              setSearchOpen((open) => {
                if (open) {
                  setModelSearch('');
                } else {
                  setTimeout(() => searchRef.current?.focus(), 0);
                }
                return !open;
              });
            }}
          >
            {searchOpen ? <XIcon /> : <SearchIcon />}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            data-testid="discover-models"
            disabled={discovering}
            onClick={onDiscover}
          >
            <RefreshCwIcon />
            {discovering ? 'Discovering…' : 'Discover'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            data-testid="add-model"
            onClick={() => {
              void openAddModelDialog({
                orgId,
                id: selected.id,
                name: selected.name,
                driver: selected.driver,
              }).then((draft) => {
                if (!draft) {
                  return;
                }
                const { name, kind, ...fields } = draft;
                onAttach({
                  providerId: selected.id,
                  name,
                  kind,
                  metadata: fields,
                });
              });
            }}
          >
            <PlusIcon />
            Add model
          </Button>
        </div>
      </div>
      {searchOpen ? (
        <div className="relative mt-2 mb-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchRef}
            placeholder="Search models…"
            value={modelSearch}
            onChange={(e) => setModelSearch(e.target.value)}
            className="pr-8 pl-8 text-sm"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setSearchOpen(false);
                setModelSearch('');
              }
            }}
          />
        </div>
      ) : null}
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Discover to list what the provider returns, then attach the ones you want.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {attached.length > 0 ? (
            <ModelGroup
              label="Attached"
              orgId={orgId}
              rows={attached}
              providerId={selected.id}
              providerName={selected.name}
              driver={selected.driver}
              onAttach={onAttach}
              onPatchModel={onPatchModel}
              onDetach={onDetach}
            />
          ) : null}
          {available.length > 0 ? (
            <ModelGroup
              label="From provider"
              orgId={orgId}
              rows={available}
              providerId={selected.id}
              providerName={selected.name}
              driver={selected.driver}
              onAttach={onAttach}
              onPatchModel={onPatchModel}
              onDetach={onDetach}
            />
          ) : null}
          {attached.length === 0 && available.length === 0 ? (
            <p className="text-muted-foreground text-sm">No models match “{modelSearch}”.</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
function ModelGroup({
  label,
  orgId,
  rows,
  providerId,
  providerName,
  driver,
  onAttach,
  onPatchModel,
  onDetach,
}: {
  label: string;
  orgId: string;
  rows: ModelRow[];
  providerId: string;
  providerName: string;
  driver: string;
  onAttach: (input: ModelAttachInput) => void;
  onPatchModel: (input: ModelPatchInput) => void;
  onDetach: (input: ModelDetachInput) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <p className="flex h-7 items-center gap-2 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        {label}
        <span className="font-mono normal-case">{rows.length}</span>
      </p>
      {rows.map((row) => (
        <ProviderModelRow
          key={row.stored?.id ?? `found:${row.name}`}
          row={row}
          orgId={orgId}
          providerId={providerId}
          providerName={providerName}
          driver={driver}
          onAttach={onAttach}
          onPatchModel={onPatchModel}
          onDetach={onDetach}
        />
      ))}
    </div>
  );
}
