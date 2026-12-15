import type { AgentChangeListDelta } from '@harnesys/studio-shared';
import { ArrowRightIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { isUuidText, shortTechnicalValue } from '../model/notification-fact';

const ITEM_LIMIT = 8;
const SOURCE_UNKNOWN = '(source path unavailable on this host)';

export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="text-[12px] text-muted-foreground">{children}</p>;
}

export function ChangeArrow() {
  return <ArrowRightIcon className="size-3 shrink-0 text-muted-foreground/60" aria-hidden />;
}

export function PlainPair({
  before,
  after,
  mono = true,
}: {
  before: string;
  after: string;
  mono?: boolean;
}) {
  return (
    <span
      className={cn(
        'flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5',
        mono ? 'font-mono text-[11.5px]' : 'text-[12.5px]',
      )}
    >
      <span className="min-w-0 break-words text-muted-foreground">{before}</span>
      <ChangeArrow />
      <span className="min-w-0 break-words text-foreground/90">{after}</span>
    </span>
  );
}

export function DeltaList({
  delta,
  formatValue,
  emptyLabel = 'No change',
}: {
  delta: AgentChangeListDelta;
  formatValue?: (value: string) => string;
  emptyLabel?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const total = delta.added.length + delta.removed.length;
  if (total === 0) {
    return <EmptyNote>{emptyLabel}</EmptyNote>;
  }
  const cap = expanded ? Number.POSITIVE_INFINITY : ITEM_LIMIT;
  const added = delta.added.slice(0, cap).map((item) => (formatValue ? formatValue(item) : item));
  const removed = delta.removed
    .slice(0, cap)
    .map((item) => (formatValue ? formatValue(item) : item));
  return (
    <div className="flex flex-col gap-1">
      {added.length > 0 ? <DeltaLine prefix="+" items={added} tone="added" /> : null}
      {removed.length > 0 ? <DeltaLine prefix="−" items={removed} tone="removed" /> : null}
      {total > ITEM_LIMIT ? (
        <button
          type="button"
          className="self-start rounded text-[11px] text-muted-foreground transition-colors hover:text-foreground"
          aria-expanded={expanded}
          onClick={() => {
            setExpanded((value) => !value);
          }}
        >
          {expanded ? 'Show less' : `Show all ${total}`}
        </button>
      ) : null}
    </div>
  );
}

function DeltaLine({
  prefix,
  items,
  tone,
}: {
  prefix: string;
  items: string[];
  tone: 'added' | 'removed';
}) {
  return (
    <div className="flex min-w-0 gap-2 font-mono text-[11.5px] leading-relaxed">
      <span
        aria-hidden
        className={cn(
          'w-2 shrink-0',
          tone === 'added' ? 'text-foreground/70' : 'text-muted-foreground',
        )}
      >
        {prefix}
      </span>
      <span
        className={cn(
          'min-w-0 break-words',
          tone === 'added' ? 'text-foreground/90' : 'text-muted-foreground',
        )}
      >
        {items.join(', ')}
      </span>
    </div>
  );
}

export function SourceValue({
  value,
  resolveSource,
}: {
  value: string;
  resolveSource: (raw: string) => string | null;
}) {
  const resolved = value === SOURCE_UNKNOWN ? null : resolveSource(value);
  const text = resolved ?? (isUuidText(value) ? shortTechnicalValue(value) : value);
  return (
    <span
      className="min-w-0 break-all font-mono text-[11.5px] text-foreground/85"
      title={resolved ? value : undefined}
    >
      {text}
    </span>
  );
}

export function sourceDisplay(
  value: string,
  resolveSource: (raw: string) => string | null,
): string {
  if (value === SOURCE_UNKNOWN) {
    return value;
  }
  const resolved = resolveSource(value);
  if (resolved) {
    return resolved;
  }
  return isUuidText(value) ? shortTechnicalValue(value) : value;
}
