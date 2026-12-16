import type { KnowledgeSearchHit } from '@harnesys/studio-shared';
import {
  AlertTriangleIcon,
  BrainCircuitIcon,
  LoaderCircleIcon,
  SearchIcon,
  SearchXIcon,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { cn } from '@/shared/lib/utils';

interface SemanticSearchResultsProps {
  query: string;
  pending: boolean;
  hits: KnowledgeSearchHit[];
  error: Error | null;
  selectedIndex: number;
  onSelect: (index: number) => void;
  onOpen: (hit: KnowledgeSearchHit) => void;
  showSource: boolean;
}

export function SemanticSearchResults({
  query,
  pending,
  hits,
  error,
  selectedIndex,
  onSelect,
  onOpen,
  showSource,
}: SemanticSearchResultsProps) {
  if (query.length === 0) {
    return (
      <SemanticPlaceholder
        icon={<BrainCircuitIcon />}
        text="Type to search indexed knowledge across your sources."
      />
    );
  }
  if (error) {
    return <SemanticPlaceholder icon={<AlertTriangleIcon />} text={error.message} />;
  }
  if (pending && hits.length === 0) {
    return (
      <SemanticPlaceholder icon={<LoaderCircleIcon className="animate-spin" />} text="Searching…" />
    );
  }
  if (hits.length === 0) {
    return <SemanticPlaceholder icon={<SearchXIcon />} text="No matches found." />;
  }
  return (
    <div
      className="min-h-0 flex-1 overflow-auto rounded-lg border"
      data-testid="semantic-search-results"
    >
      {hits.map((hit, index) => (
        <SemanticHitRow
          key={`${hit.sourceId}:${hit.id}`}
          hit={hit}
          selected={index === selectedIndex}
          showSource={showSource}
          onSelect={() => {
            onSelect(index);
          }}
          onOpen={() => {
            onOpen(hit);
          }}
        />
      ))}
    </div>
  );
}

function SemanticHitRow({
  hit,
  selected,
  showSource,
  onSelect,
  onOpen,
}: {
  hit: KnowledgeSearchHit;
  selected: boolean;
  showSource: boolean;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (selected) {
      ref.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);
  const title = hit.title ?? hit.uri ?? hit.id;
  return (
    <button
      ref={ref}
      type="button"
      title={hit.uri ? 'Double-click to open' : undefined}
      data-testid="semantic-search-hit"
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'flex w-full items-start gap-2 px-2 py-1.5 text-left outline-none',
        selected ? 'bg-live/10' : 'hover:bg-muted/60',
      )}
      onClick={onSelect}
      onDoubleClick={onOpen}
    >
      <SearchIcon className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-xs">{title}</span>
          {showSource ? (
            <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
              {hit.sourceName}
            </span>
          ) : null}
        </span>
        {hit.uri && hit.uri !== title ? (
          <span className="truncate font-mono text-[10px] text-muted-foreground">{hit.uri}</span>
        ) : null}
        <span className="line-clamp-3 whitespace-pre-wrap text-[11px] text-muted-foreground leading-snug">
          {hit.text}
        </span>
      </span>
    </button>
  );
}

function SemanticPlaceholder({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-center text-muted-foreground text-xs"
      data-testid="semantic-search-placeholder"
    >
      <span className="opacity-60 [&>svg]:size-5">{icon}</span>
      <span className="max-w-72">{text}</span>
    </div>
  );
}
