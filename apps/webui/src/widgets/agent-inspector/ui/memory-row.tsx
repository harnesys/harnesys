import { CheckIcon, CircleDashedIcon, PencilIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';
import { Button } from '@/shared/ui/button';

export type MemoryIndexState = 'indexed' | 'stale' | 'missing' | 'failed';

interface MemoryRowProps {
  title: string;
  text: string;
  source: string;
  updatedAt: string;
  badge?: string;
  busy: boolean;
  testId?: string;
  indexState?: MemoryIndexState;
  indexHint?: string;
  indexing?: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onReindex?: () => void;
}

function IndexStateIcon({ state }: { state: MemoryIndexState }) {
  if (state === 'indexed') {
    return <CheckIcon className="size-3.5 text-emerald-500/80" />;
  }
  if (state === 'stale') {
    return <RefreshCwIcon className="size-3.5 text-amber-500/90" />;
  }
  if (state === 'failed') {
    return <CircleDashedIcon className="size-3.5 text-destructive" />;
  }
  return <CircleDashedIcon className="size-3.5 text-muted-foreground/60" />;
}

export function MemoryRow({
  title,
  text,
  source,
  updatedAt,
  badge,
  busy,
  testId,
  indexState,
  indexHint,
  indexing,
  onEdit,
  onDelete,
  onReindex,
}: MemoryRowProps) {
  const timeZone = useOrgTimeZone();
  return (
    <div
      className="group/row flex flex-col gap-1 rounded-md border border-transparent px-2 py-2 transition-colors hover:border-border/60 hover:bg-muted/40"
      data-testid={testId}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {badge ? (
          <span className="shrink-0 font-mono text-[9px] text-muted-foreground uppercase tracking-wide">
            {badge}
          </span>
        ) : null}
        <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{title}</span>
        {indexState || indexing ? (
          <span
            className="flex w-4 shrink-0 items-center justify-center"
            title={indexing ? 'Indexing…' : indexHint}
            data-testid={indexing ? `semantic-indexing-${title}` : `semantic-index-${indexState}`}
          >
            {indexing ? (
              <RefreshCwIcon className="size-3.5 animate-spin text-muted-foreground" />
            ) : (
              <IndexStateIcon state={indexState ?? 'missing'} />
            )}
          </span>
        ) : null}
      </div>
      <p className="line-clamp-3 whitespace-pre-wrap text-[11px] text-foreground/90 leading-snug">
        {text}
      </p>
      <div className="flex min-w-0 items-center gap-1.5">
        <p className="flex min-w-0 flex-1 items-center gap-1.5 font-mono text-[10px] text-muted-foreground/70">
          <span className="truncate">{source}</span>
          <span aria-hidden>·</span>
          <span className="shrink-0">{formatDayTime(updatedAt, timeZone)}</span>
        </p>
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100">
          {onReindex ? (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Reindex ${title}`}
              disabled={busy}
              onClick={onReindex}
            >
              <RefreshCwIcon />
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Edit ${title}`}
            disabled={busy}
            onClick={onEdit}
          >
            <PencilIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Delete ${title}`}
            disabled={busy}
            onClick={onDelete}
          >
            <Trash2Icon />
          </Button>
        </div>
      </div>
    </div>
  );
}
