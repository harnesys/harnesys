import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, ChevronsUpDownIcon, PlusIcon, SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { putVaultEntry, vaultQuery, vaultQueryKeyFor } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { Separator } from '@/shared/ui/separator';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';

const SECRET_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

interface SecretRefFieldProps {
  orgId: string;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  testId?: string;
}

export function SecretRefField({
  orgId,
  value,
  onChange,
  id,
  placeholder = 'Choose a Vault secret',
  disabled = false,
  invalid = false,
  testId,
}: SecretRefFieldProps) {
  const queryClient = useQueryClient();
  const { data } = useQuery(vaultQuery(orgId));
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftValue, setDraftValue] = useState('');
  const [busy, setBusy] = useState(false);
  const secrets = (data?.items ?? [])
    .filter((entry) => entry.kind === 'secret')
    .sort((a, b) => a.name.localeCompare(b.name));
  const filtered = secrets.filter((entry) =>
    entry.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const pick = (name: string) => {
    onChange(`secret:${name}`);
    setOpen(false);
  };

  const create = async () => {
    const name = draftName.trim();
    if (!SECRET_NAME_PATTERN.test(name)) {
      toast.add({
        title: 'Invalid secret name',
        description: 'Start with a letter; use letters, digits, dashes, and underscores.',
      });
      return;
    }
    if (draftValue.length === 0) {
      return;
    }
    setBusy(true);
    try {
      const entry = await putVaultEntry(orgId, name, { kind: 'secret', value: draftValue });
      await queryClient.invalidateQueries({ queryKey: vaultQueryKeyFor(orgId) });
      pick(entry.name);
      setDraftName('');
      setDraftValue('');
      setCreating(false);
      toast.add({ title: 'Secret saved', description: `secret:${entry.name}` });
    } catch (err) {
      toast.add({
        title: 'Could not save secret',
        description: err instanceof Error ? err.message : 'Vault request failed',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setCreating(false);
          setSearch('');
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            id={id}
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            aria-invalid={invalid || undefined}
            className="w-full justify-between font-normal"
            data-testid={testId}
          />
        }
      >
        <span
          className={`min-w-0 truncate ${value ? 'font-mono text-xs' : 'text-muted-foreground'}`}
        >
          {value || placeholder}
        </span>
        <ChevronsUpDownIcon className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-2">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            placeholder="Search secrets"
            className="pl-8"
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="mt-2 max-h-56 overflow-y-auto">
          {filtered.length === 0 ? (
            <p className="px-2 py-2 text-muted-foreground text-xs">
              {secrets.length === 0 ? 'No secrets in the Vault yet.' : 'No matching secrets.'}
            </p>
          ) : (
            filtered.map((entry) => (
              <button
                key={entry.name}
                type="button"
                onClick={() => pick(entry.name)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{entry.name}</span>
                {value === `secret:${entry.name}` ? (
                  <CheckIcon className="size-4 shrink-0 text-status-ok" />
                ) : null}
              </button>
            ))
          )}
        </div>
        <Separator className="my-2" />
        {creating ? (
          <div className="flex flex-col gap-2">
            <Input
              value={draftName}
              placeholder="Secret name"
              autoFocus
              onChange={(event) => setDraftName(event.target.value)}
            />
            <Textarea
              value={draftValue}
              placeholder="Secret value"
              autoComplete="off"
              spellCheck={false}
              className="max-h-32 min-h-20 resize-y font-mono text-xs"
              onChange={(event) => setDraftValue(event.target.value)}
            />
            <div className="flex justify-end gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setCreating(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busy || draftName.trim().length === 0 || draftValue.length === 0}
                onClick={() => void create()}
              >
                Create
              </Button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setCreating(true);
              setDraftName(search.trim());
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
          >
            <PlusIcon className="size-4 shrink-0" />
            Create new secret...
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
