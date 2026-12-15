import { useEffect, useRef } from 'react';
import { fileBasename } from '@/features/open-file';
import { cn } from '@/shared/lib/utils';
import { FileTypeIcon } from '@/shared/ui/icons';
import { Spinner } from '@/shared/ui/spinner';
import type { ReferencePeekItem } from '../model/reference-peek';

interface ReferenceUsageListProps {
  loading: boolean;
  failed: boolean;
  items: ReferencePeekItem[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  onOpen: (item: ReferencePeekItem) => void;
}

export function ReferenceUsageList({
  loading,
  failed,
  items,
  selectedIndex,
  onSelect,
  onOpen,
}: ReferenceUsageListProps) {
  if (loading) {
    return (
      <div className="flex h-full min-h-[72px] items-center justify-center gap-2 text-muted-foreground text-xs">
        <Spinner className="size-3.5" />
        Finding usages…
      </div>
    );
  }
  if (failed) {
    return (
      <div className="flex h-full min-h-[72px] items-center justify-center text-muted-foreground text-xs">
        Could not load usages for this symbol.
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="flex h-full min-h-[72px] items-center justify-center text-muted-foreground text-xs">
        No usages found.
      </div>
    );
  }
  return items.map((item, index) => (
    <ReferenceUsageRow
      key={item.key}
      item={item}
      selected={index === selectedIndex}
      onSelect={() => {
        onSelect(index);
      }}
      onOpen={() => {
        onOpen(item);
      }}
    />
  ));
}

interface ReferenceUsageRowProps {
  item: ReferencePeekItem;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
}

function ReferenceUsageRow({ item, selected, onSelect, onOpen }: ReferenceUsageRowProps) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (selected) {
      ref.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);
  return (
    <button
      ref={ref}
      type="button"
      role="option"
      aria-selected={selected}
      title={`${item.path}:${item.range.startLineNumber}`}
      data-testid="reference-peek-item"
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left font-mono text-xs outline-none',
        selected ? 'bg-live/15' : 'hover:bg-muted/70',
      )}
      onClick={onSelect}
      onDoubleClick={onOpen}
    >
      <FileTypeIcon name={fileBasename(item.path)} />
      <span className="shrink-0 font-medium text-foreground">{fileBasename(item.path)}</span>
      <span className="w-8 shrink-0 text-right text-muted-foreground tabular-nums">
        {item.range.startLineNumber}
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        <ReferenceLineText item={item} />
      </span>
    </button>
  );
}

function ReferenceLineText({ item }: { item: ReferencePeekItem }) {
  const raw = item.lineText;
  const text = raw.trim();
  if (text.length === 0) {
    return <span className="text-muted-foreground/60">(empty line)</span>;
  }
  const leading = raw.length - raw.trimStart().length;
  const from = clampColumn(item.range.startColumn - 1 - leading, text.length);
  const end =
    item.range.startLineNumber === item.range.endLineNumber
      ? clampColumn(item.range.endColumn - 1 - leading, text.length)
      : text.length;
  const to = Math.max(from, end);
  return (
    <>
      {text.slice(0, from)}
      {to > from ? (
        <span className="rounded-[2px] bg-live/25 text-foreground">{text.slice(from, to)}</span>
      ) : null}
      {text.slice(to)}
    </>
  );
}

function clampColumn(value: number, max: number): number {
  return Math.max(0, Math.min(value, max));
}
