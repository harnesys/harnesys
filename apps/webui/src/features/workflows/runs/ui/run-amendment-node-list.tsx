import { LockIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import type { SpecNodeEntry } from '../model/run-amendment-spec';

export interface RunAmendmentNodeListProps {
  entries: readonly SpecNodeEntry[];
  selectedKey: string | null;
  lockedNodeIds: readonly string[];
  lockedReasons: Readonly<Record<string, string>>;
  onSelect: (key: string) => void;
}

export function RunAmendmentNodeList({
  entries,
  selectedKey,
  lockedNodeIds,
  lockedReasons,
  onSelect,
}: RunAmendmentNodeListProps) {
  return (
    <div
      className="flex max-h-96 min-h-0 flex-col gap-1 overflow-y-auto rounded-md border p-1"
      role="listbox"
      aria-label="Workflow nodes"
      data-testid="run-amendment-node-list"
    >
      {entries.map((entry) => {
        const locked = lockedNodeIds.includes(entry.node.id);
        const selected = entry.key === selectedKey;
        const reason = lockedReasons[entry.node.id] ?? 'Locked';
        return (
          <button
            key={entry.key}
            type="button"
            role="option"
            aria-selected={selected}
            className={cn(
              'flex min-w-0 items-center gap-2 rounded px-2 py-1.5 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent',
              selected && 'bg-accent',
              locked && 'opacity-75',
            )}
            data-testid="run-amendment-node"
            data-node-id={entry.node.id}
            data-node-key={entry.key}
            data-locked={locked ? 'true' : 'false'}
            title={locked ? reason : undefined}
            onClick={() => onSelect(entry.key)}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{entry.label}</span>
              <span className="truncate font-mono text-[10px] text-muted-foreground">
                {entry.nodeType}:{entry.node.id}
              </span>
              <span className="truncate text-[10px] text-muted-foreground">{entry.scopeLabel}</span>
            </span>
            {locked ? (
              <LockIcon
                aria-hidden="true"
                className="size-3 shrink-0 text-muted-foreground"
                data-testid="run-amendment-node-lock"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
