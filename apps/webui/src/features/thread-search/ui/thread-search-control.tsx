import type { ThreadSearchHit } from '@harnesys/contracts';
import { SearchIcon, XIcon } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { requestMessageJump } from '@/features/message-quote';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent } from '@/shared/ui/popover';
import { Spinner } from '@/shared/ui/spinner';
import { authorLabel, highlightThreadText } from '../model/highlight';
import { useThreadSearch } from '../model/use-thread-search';

interface Selection {
  key: string;
  index: number;
}

export function ThreadSearchControl({ threadId }: { threadId: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<Selection>({ key: '', index: 0 });
  const anchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const { debounced, enabled, data, error, isPending, isFetching } = useThreadSearch(
    threadId,
    open ? query : '',
  );
  const hits = data?.hits ?? [];
  const selected = selection.key === debounced ? selection.index : 0;
  const activeIndex = hits.length === 0 ? -1 : Math.min(selected, hits.length - 1);
  const activeHit = activeIndex >= 0 ? hits[activeIndex] : undefined;

  const close = () => {
    setOpen(false);
    setQuery('');
    setSelection({ key: '', index: 0 });
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (anchorRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
      setQuery('');
      setSelection({ key: '', index: 0 });
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open]);

  const jump = (hit: ThreadSearchHit) => {
    requestMessageJump(threadId, hit.threadSeq);
    close();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (hits.length === 0) {
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelection({ key: debounced, index: Math.min(activeIndex + 1, hits.length - 1) });
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelection({ key: debounced, index: Math.max(activeIndex - 1, 0) });
      return;
    }
    if (event.key === 'Enter' && activeHit !== undefined) {
      event.preventDefault();
      jump(activeHit);
    }
  };

  return (
    <Popover open={open}>
      <div ref={anchorRef} className="flex items-center">
        {open ? (
          <div className="relative flex items-center">
            <SearchIcon className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
            <Input
              autoFocus
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Search messages"
              aria-label="Search thread messages"
              data-testid="thread-search-input"
              className="h-7 w-44 pr-7 pl-7 text-xs sm:w-64"
            />
            {query.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="absolute right-0.5 size-6 text-muted-foreground"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                }}
              >
                <XIcon className="size-3" />
              </Button>
            ) : null}
          </div>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label="Search thread"
            title="Search thread"
            data-testid="thread-search-open"
            onClick={() => {
              setOpen(true);
            }}
          >
            <SearchIcon />
          </Button>
        )}
      </div>
      {open && debounced.length > 0 ? (
        <PopoverContent
          ref={popoverRef}
          anchor={anchorRef}
          align="end"
          side="bottom"
          sideOffset={6}
          className="w-[min(26rem,calc(100vw-1rem))] p-1.5"
          data-testid="thread-search-popover"
        >
          <SearchResults
            query={debounced}
            enabled={enabled}
            isPending={isPending}
            isFetching={isFetching}
            error={error}
            hits={hits}
            hasMore={data?.hasMore === true}
            activeIndex={activeIndex}
            onHover={(index) => {
              setSelection({ key: debounced, index });
            }}
            onSelect={jump}
          />
        </PopoverContent>
      ) : null}
    </Popover>
  );
}

function SearchResults({
  query,
  enabled,
  isPending,
  isFetching,
  error,
  hits,
  hasMore,
  activeIndex,
  onHover,
  onSelect,
}: {
  query: string;
  enabled: boolean;
  isPending: boolean;
  isFetching: boolean;
  error: Error | null;
  hits: ThreadSearchHit[];
  hasMore: boolean;
  activeIndex: number;
  onHover: (index: number) => void;
  onSelect: (hit: ThreadSearchHit) => void;
}) {
  if (!enabled) {
    return (
      <p className="px-2 py-2 text-muted-foreground text-xs">Search messages in this thread…</p>
    );
  }
  if (error !== null) {
    return (
      <p className="px-2 py-2 text-destructive text-xs" data-testid="thread-search-error">
        {error.message || 'Search failed'}
      </p>
    );
  }
  if (isPending) {
    return (
      <div className="flex items-center gap-2 px-2 py-2 text-muted-foreground text-xs">
        <Spinner className="size-3" />
        Searching…
      </div>
    );
  }
  if (hits.length === 0) {
    return (
      <p className="px-2 py-2 text-muted-foreground text-xs" data-testid="thread-search-empty">
        No matches
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1" data-testid="thread-search-results">
      <div className="flex max-h-80 flex-col gap-1 overflow-y-auto">
        {hits.map((hit, index) => (
          <button
            key={`${hit.threadSeq}:${index}`}
            type="button"
            data-testid={`thread-search-hit-${hit.threadSeq}`}
            title={hit.text}
            onMouseEnter={() => {
              onHover(index);
            }}
            onClick={() => {
              onSelect(hit);
            }}
            className={cn(
              'flex w-full flex-col gap-1 rounded-md border border-border/60 bg-card/70 px-2.5 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              index === activeIndex && 'border-ring/60 bg-accent',
            )}
          >
            <span className="truncate font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
              {authorLabel(hit)}
            </span>
            <span className="line-clamp-3 whitespace-pre-wrap break-words text-foreground/90 text-xs leading-relaxed">
              <HighlightedText text={hit.text} query={query} />
            </span>
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between px-1.5 text-[10px] text-muted-foreground">
        <span>
          {hits.length} {hits.length === 1 ? 'match' : 'matches'}
        </span>
        {isFetching ? <Spinner className="size-2.5" /> : null}
        {hasMore ? <span>Refine your search for more</span> : null}
      </div>
    </div>
  );
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightThreadText(text, query).map((segment, index) =>
        segment.match ? (
          <mark
            key={`${index}:${segment.text}`}
            className="rounded-sm bg-live/25 px-0.5 text-foreground"
          >
            {segment.text}
          </mark>
        ) : (
          <span key={`${index}:${segment.text}`}>{segment.text}</span>
        ),
      )}
    </>
  );
}
