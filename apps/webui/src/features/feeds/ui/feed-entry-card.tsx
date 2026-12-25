import type { FeedActorKind, FeedEntry } from '@harnesys/contracts';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { Markdown } from '@/shared/ui/markdown';
import { FEED_SEVERITY_LABELS } from '../model/feed-rules-helpers';
import {
  FEED_SEVERITY_ACCENT_CLASS,
  FEED_SEVERITY_BADGE_CLASS,
  FEED_SEVERITY_ICON_TINT_CLASS,
  feedCategoryIcon,
} from '../model/feed-tones';
import { FeedAttachmentGrid } from './feed-attachment-grid';
import { EntryRefLinks, FeedBlockView } from './feed-entry-blocks';

const ACTOR_KIND_LABELS: Record<FeedActorKind, string> = {
  user: 'Person',
  agent: 'Agent',
  addon: 'Add-on',
  system: 'System',
};

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function FeedEntryCard({ entry, orgId }: { entry: FeedEntry; orgId: string }) {
  const CategoryIcon = feedCategoryIcon(entry.category);
  const referenced = new Set<string>();
  for (const block of entry.blocks) {
    if (block.type === 'attachments') {
      for (const item of block.items) {
        referenced.add(item.attachmentId);
      }
    }
  }
  const unreferenced = entry.attachments.filter((attachment) => !referenced.has(attachment.id));
  const hasBody = entry.body.trim().length > 0;
  return (
    <article
      data-testid={`feed-entry-${entry.id}`}
      data-severity={entry.severity}
      className={cn(
        'overflow-hidden rounded-xl border border-border border-l-4 bg-card text-card-foreground shadow-xs',
        FEED_SEVERITY_ACCENT_CLASS[entry.severity],
      )}
    >
      <div className="flex items-start gap-2.5 px-3 pt-3 sm:px-4">
        <span
          className={cn(
            'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg',
            FEED_SEVERITY_ICON_TINT_CLASS[entry.severity],
          )}
        >
          <CategoryIcon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <h3 className="min-w-0 flex-1 font-medium text-sm leading-5">{entry.title}</h3>
            <time
              className="shrink-0 text-[11px] text-muted-foreground tabular-nums"
              dateTime={entry.occurredAt}
              title={new Date(entry.occurredAt).toLocaleString()}
            >
              {relativeTimeText(entry.occurredAt)} · {formatTime(entry.occurredAt)}
            </time>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <span
              className={cn(
                'rounded-full border px-1.5 py-px font-medium text-[9px] uppercase tracking-wide',
                FEED_SEVERITY_BADGE_CLASS[entry.severity],
              )}
            >
              {FEED_SEVERITY_LABELS[entry.severity]}
            </span>
            <span className="truncate font-medium text-foreground/80">
              {entry.actorLabel || ACTOR_KIND_LABELS[entry.actorKind]}
            </span>
            <span className="text-muted-foreground/60">·</span>
            <span>{ACTOR_KIND_LABELS[entry.actorKind]}</span>
            <span className="text-muted-foreground/60">·</span>
            <span className="font-mono text-[10px] text-muted-foreground/70">
              {entry.eventType}
            </span>
          </div>
        </div>
      </div>
      <div className="space-y-2.5 px-3 pt-2 pb-3 sm:px-4">
        {hasBody ? <Markdown text={entry.body} className="text-sm" /> : null}
        {entry.blocks.map((block, index) => (
          <FeedBlockView
            // Blocks are immutable for an entry, so position is a stable key.
            key={`${entry.id}:block:${index}`}
            block={block}
            entry={entry}
            orgId={orgId}
          />
        ))}
        {unreferenced.length > 0 ? (
          <FeedAttachmentGrid orgId={orgId} entryId={entry.id} attachments={unreferenced} />
        ) : null}
        <EntryRefLinks entry={entry} orgId={orgId} />
      </div>
    </article>
  );
}
