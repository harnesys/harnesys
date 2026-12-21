import { useQuery } from '@tanstack/react-query';
import { KeyRoundIcon, PlusIcon, SearchIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { vaultQuery } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import {
  isValidScriptEnvKey,
  type ScriptEnvRow,
  scriptEnvRowsToRecord,
  scriptEnvToRows,
  vaultPlaceholder,
} from '../model/workflow-script-env';
import { InspectorField } from './workflow-inspector-fields';

function ScriptEnvVaultPicker({
  orgId,
  testId,
  onPick,
}: {
  orgId: string;
  testId: string;
  onPick: (placeholder: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { data, isLoading, isError } = useQuery(vaultQuery(orgId));
  const entries = [...(data?.items ?? [])].sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'secret' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
  const query = search.trim().toLowerCase();
  const filtered = entries.filter((entry) => entry.name.toLowerCase().includes(query));
  const secrets = filtered.filter((entry) => entry.kind === 'secret');
  const variables = filtered.filter((entry) => entry.kind === 'variable');

  const pick = (kind: 'secret' | 'variable', name: string) => {
    onPick(vaultPlaceholder(kind, name));
    setOpen(false);
    setSearch('');
  };

  const renderBody = () => {
    if (isLoading && entries.length === 0) {
      return <p className="px-2 py-2 text-muted-foreground text-xs">Loading Vault entries…</p>;
    }
    if (isError) {
      return (
        <p className="px-2 py-2 text-muted-foreground text-xs">Could not load Vault entries.</p>
      );
    }
    if (filtered.length === 0) {
      return (
        <p className="px-2 py-2 text-muted-foreground text-xs">
          {entries.length === 0 ? 'No Vault entries' : 'No matching Vault entries.'}
        </p>
      );
    }
    return (
      <>
        {renderGroup('Secrets', secrets)}
        {renderGroup('Variables', variables)}
      </>
    );
  };

  const renderGroup = (label: string, items: typeof filtered) =>
    items.length === 0 ? null : (
      <div className="mt-1 first:mt-0">
        <p className="px-2 py-0.5 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
          {label}
        </p>
        {items.map((entry) => (
          <button
            key={`${entry.kind}:${entry.name}`}
            type="button"
            data-testid={`${testId}-entry-${entry.kind}-${entry.name}`}
            onClick={() => pick(entry.kind, entry.name)}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-accent"
          >
            <span className="min-w-0 flex-1 truncate font-mono text-xs">{entry.name}</span>
            <span className="shrink-0 text-[9px] text-muted-foreground">
              {entry.kind === 'secret' ? 'Secret' : 'Variable'}
            </span>
          </button>
        ))}
      </div>
    );

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setSearch('');
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Insert Vault reference"
            title={
              orgId.length === 0
                ? 'No Vault entries (open an organization first)'
                : 'Insert Vault reference'
            }
            className="absolute top-0 right-0 h-7 w-7"
            data-testid={testId}
          />
        }
      >
        <KeyRoundIcon className="size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-2">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            placeholder="Search Vault entries"
            className="h-7 pl-7 text-xs"
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="mt-1 max-h-56 overflow-y-auto">{renderBody()}</div>
        <p className="mt-1 border-t px-2 pt-1.5 text-[10px] text-muted-foreground">
          Selecting an entry replaces the value with a reference.
        </p>
      </PopoverContent>
    </Popover>
  );
}

export function ScriptEnvField({
  value,
  onChange,
  orgId,
}: {
  value: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  orgId: string;
}) {
  const [rows, setRows] = useState<ScriptEnvRow[]>(() => {
    const initial = scriptEnvToRows(value);
    return initial.length === 0 ? [{ key: '', value: '' }] : initial;
  });
  const previousValueRef = useRef(value);
  const lastEmittedRef = useRef<string | null>(null);

  useEffect(() => {
    if (previousValueRef.current === value) {
      return;
    }
    previousValueRef.current = value;
    const external = JSON.stringify(value);
    if (lastEmittedRef.current === external) {
      return;
    }
    lastEmittedRef.current = null;
    const next = scriptEnvToRows(value);
    setRows(next.length === 0 ? [{ key: '', value: '' }] : next);
  }, [value]);

  const commit = (nextRows: ScriptEnvRow[]) => {
    const normalized = nextRows.length === 0 ? [{ key: '', value: '' }] : nextRows;
    setRows(normalized);
    const nextRecord = scriptEnvRowsToRecord(normalized);
    if (JSON.stringify(nextRecord) === JSON.stringify(scriptEnvRowsToRecord(rows))) {
      return;
    }
    lastEmittedRef.current = JSON.stringify(nextRecord);
    onChange(nextRecord);
  };

  const updateRow = (index: number, patch: Partial<ScriptEnvRow>) => {
    commit(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
  };

  const hasInvalidKey = rows.some(
    (row) => row.key.trim().length > 0 && !isValidScriptEnvKey(row.key),
  );

  return (
    <InspectorField
      label="Environment"
      description={`Use \`\${secret:NAME}\` or \`\${var:NAME}\` to resolve Vault values at runtime. Secrets are never stored in the workflow and are redacted from script output.`}
    >
      <div className="flex flex-col gap-1.5" data-testid="wf-node-script-env">
        {rows.map((row, index) => (
          <div
            key={index}
            className="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.35fr)_auto] items-center gap-1"
          >
            <Input
              value={row.key}
              placeholder="API_KEY"
              aria-label={`Environment key ${index + 1}`}
              aria-invalid={
                (row.key.trim().length > 0 && !isValidScriptEnvKey(row.key)) || undefined
              }
              className="h-7 min-w-0 font-mono text-xs"
              data-testid={`wf-node-script-env-key-${index}`}
              onChange={(event) => updateRow(index, { key: event.target.value })}
            />
            <div className="relative min-w-0">
              <Input
                value={row.value}
                placeholder="value or ${secret:NAME}"
                aria-label={`Environment value ${index + 1}`}
                className="h-7 min-w-0 pr-8 font-mono text-xs"
                data-testid={`wf-node-script-env-value-${index}`}
                onChange={(event) => updateRow(index, { value: event.target.value })}
              />
              <ScriptEnvVaultPicker
                orgId={orgId}
                testId={`wf-node-script-env-vault-${index}`}
                onPick={(placeholder) => updateRow(index, { value: placeholder })}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove environment variable ${index + 1}`}
              title="Remove variable"
              className="h-7 w-7"
              data-testid={`wf-node-script-env-remove-${index}`}
              onClick={() => commit(rows.filter((_, rowIndex) => rowIndex !== index))}
            >
              <Trash2Icon className="size-3.5 text-muted-foreground" />
            </Button>
          </div>
        ))}
        {hasInvalidKey ? (
          <p className="text-[10px] text-destructive">
            Environment keys must match API_KEY (A-Z, 0-9, _).
          </p>
        ) : null}
        <div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            data-testid="wf-node-script-env-add"
            onClick={() => commit([...rows, { key: '', value: '' }])}
          >
            <PlusIcon className="size-3" />
            Add variable
          </Button>
        </div>
      </div>
    </InspectorField>
  );
}
