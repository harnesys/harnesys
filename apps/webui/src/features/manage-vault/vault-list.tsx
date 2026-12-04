import type { VaultEntry, VaultEntryKind } from '@harnesys/contracts';
import { BracesIcon, KeyRoundIcon } from 'lucide-react';
import { RowList } from '@/shared/ui/capability-rows';
import { EntityIconTile } from '@/shared/ui/entity-card';
import { vaultReference } from './vault-entry-model';

export function VaultEmptyRow({ kind }: { kind: VaultEntryKind }) {
  const secret = kind === 'secret';
  return (
    <div className="flex min-w-0 items-center gap-3 px-4 py-3">
      <EntityIconTile size="sm" tone={secret ? 'accent' : 'neutral'}>
        {secret ? <KeyRoundIcon /> : <BracesIcon />}
      </EntityIconTile>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="font-medium text-sm">No {secret ? 'secrets' : 'variables'} yet</p>
        <p className="text-muted-foreground text-xs leading-4">
          {secret
            ? 'Add an API key or token; it is never shown again after saving.'
            : 'Add shared, non-secret configuration.'}
        </p>
      </div>
    </div>
  );
}

export function VaultList({
  entries,
  onOpen,
}: {
  entries: VaultEntry[];
  onOpen: (entry: VaultEntry) => void;
}) {
  return (
    <RowList>
      {entries.map((entry) => {
        const secret = entry.kind === 'secret';
        return (
          <button
            key={`${entry.kind}:${entry.name}`}
            type="button"
            className="flex min-w-0 items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
            data-testid={`vault-row-${entry.name}`}
            onClick={() => onOpen(entry)}
          >
            <EntityIconTile size="sm" tone={secret ? 'accent' : 'neutral'}>
              {secret ? <KeyRoundIcon /> : <BracesIcon />}
            </EntityIconTile>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate font-medium text-sm leading-5">{entry.name}</span>
              <span className="truncate font-mono text-muted-foreground text-xs leading-4">
                {vaultReference(entry.name, entry.kind)}
              </span>
            </span>
          </button>
        );
      })}
    </RowList>
  );
}
