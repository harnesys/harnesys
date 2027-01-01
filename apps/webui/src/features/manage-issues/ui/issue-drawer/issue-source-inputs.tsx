import type { Source } from '@harnesys/contracts';
import { CheckIcon, ChevronDownIcon, CloudIcon, FolderGit2Icon, FolderIcon } from 'lucide-react';
import { useState } from 'react';
import { openAttachGitDialog } from '@/features/attach-git';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';

function sourceIconOf(source: Source): React.ReactNode {
  if (source.vcs != null) {
    return <FolderGit2Icon className="size-4 text-muted-foreground" />;
  }
  if (source.distribution.kind !== 'host-bound') {
    return <CloudIcon className="size-4 text-muted-foreground" />;
  }
  return <FolderIcon className="size-4 text-muted-foreground" />;
}

export function SourcePicker({
  sources,
  paths,
  selectedId,
  disabled,
  onSelect,
}: {
  sources: Source[];
  paths: (string | null | undefined)[];
  selectedId: string;
  disabled: boolean;
  onSelect: (sourceId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = sources.find((source) => source.id === selectedId) ?? null;
  let triggerLabel = 'Select source';
  if (selected) {
    triggerLabel = selected.name;
  } else if (sources.length === 0) {
    triggerLabel = 'No sources yet';
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={disabled}
        className="flex h-7 min-w-0 flex-1 select-none items-center justify-between gap-1.5 whitespace-nowrap rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-left text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50"
        aria-label="Issue source"
        data-testid="issue-source-select"
      >
        {selected ? (
          sourceIconOf(selected)
        ) : (
          <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1 truncate text-left">{triggerLabel}</span>
        {selected?.isDefault ? (
          <span className="shrink-0 text-muted-foreground text-xs">default</span>
        ) : null}
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[min(24rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] p-2"
      >
        <div className="flex max-h-80 flex-col overflow-y-auto">
          {sources.length === 0 ? (
            <div className="px-2 py-1.5 text-muted-foreground text-xs">
              No sources yet —{' '}
              <button
                type="button"
                className="underline underline-offset-2 hover:underline"
                onClick={() => {
                  setOpen(false);
                  void openAttachGitDialog();
                }}
              >
                attach a git repository
              </button>
            </div>
          ) : (
            <div className="mt-1 px-2 py-1 font-mono text-[10px] text-muted-foreground uppercase tracking-wide">
              Sources
            </div>
          )}
          {sources.map((source, index) => (
            <button
              key={source.id}
              type="button"
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
              data-testid={`issue-source-option-${source.id}`}
              onClick={() => {
                setOpen(false);
                onSelect(source.id);
              }}
            >
              <span className="shrink-0">{sourceIconOf(source)}</span>
              <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{source.name}</span>
                  {source.isDefault ? (
                    <span className="shrink-0 text-muted-foreground text-xs">default</span>
                  ) : null}
                </span>
                <span className="truncate font-mono text-muted-foreground text-xs">
                  {paths[index] ?? 'Source path unavailable'}
                </span>
              </span>
              {source.id === selectedId ? <CheckIcon className="ml-auto size-4 shrink-0" /> : null}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
