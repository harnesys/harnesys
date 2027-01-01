import type { FeedActorKind, FeedEntry } from '@harnesys/contracts';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { Markdown } from '@/shared/ui/markdown';
import { StatusDot } from '@/shared/ui/status-dot';
import { entryMetricItems, humanizeEventType, isOpaqueId } from '../model/feed-format';
import { cleanFeedMarkdown } from '../model/feed-markdown';
import { FEED_SEVERITY_LABELS } from '../model/feed-rules-helpers';
import { FEED_SEVERITY_DOT_TONE, feedCategoryIcon } from '../model/feed-tones';
import { FeedAttachmentGrid } from './feed-attachment-grid';
import { FeedDigestContent } from './feed-digest-content';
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
  const metricItems = entryMetricItems(entry);
  const bodyText = cleanFeedMarkdown(entry.body, entry.title, metricItems);
  const hasBody = bodyText.length > 0;
  const visibleBlocks = entry.blocks.filter(
    (block) =>
      block.type !== 'markdown' ||
      cleanFeedMarkdown(block.text, entry.title, metricItems).length > 0,
  );
  const hasTray = hasBody || visibleBlocks.length > 0 || unreferenced.length > 0;
  const isDigest = entry.eventType === 'digest.daily';
  const kindLabel = ACTOR_KIND_LABELS[entry.actorKind];
  const actorLabel = entry.actorLabel.trim();
  const actorText = actorLabel || kindLabel;
  const actorIsId = isOpaqueId(actorText);
  const showKind = actorLabel !== '' && actorLabel.toLowerCase() !== kindLabel.toLowerCase();
  const eventTypeLabel = humanizeEventType(entry.eventType);
  const showEventType =
    eventTypeLabel.toLowerCase() !== actorText.toLowerCase() &&
    eventTypeLabel.toLowerCase() !== kindLabel.toLowerCase();
  return (
    <article
      data-testid={`feed-entry-${entry.id}`}
      data-severity={entry.severity}
      className="group min-w-0 overflow-hidden rounded-xl border border-border/70 bg-card transition-colors hover:border-border"
    >
      <header className="flex items-start gap-3 px-4 py-3.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/30 text-muted-foreground transition-colors group-hover:text-foreground/80">
          <CategoryIcon className="size-3.5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <h3 className="min-w-0 flex-1 break-words font-semibold text-foreground text-sm leading-5 tracking-[-0.005em]">
              {entry.title}
            </h3>
            <time
              className="flex shrink-0 flex-col items-end gap-0.5 text-right"
              dateTime={entry.occurredAt}
              title={new Date(entry.occurredAt).toLocaleString()}
            >
              <span className="font-medium text-[11px] text-foreground/75 tabular-nums leading-4">
                {relativeTimeText(entry.occurredAt)}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground tabular-nums leading-3">
                {formatTime(entry.occurredAt)}
              </span>
            </time>
          </div>
          <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground leading-4">
            <span className="inline-flex items-center gap-1.5 text-foreground/70">
              <StatusDot
                tone={FEED_SEVERITY_DOT_TONE[entry.severity]}
                label={FEED_SEVERITY_LABELS[entry.severity]}
              />
              <span>{FEED_SEVERITY_LABELS[entry.severity]}</span>
            </span>
            <span className="text-muted-foreground/40" aria-hidden>
              ·
            </span>
            <span
              className={cn(
                'min-w-0 truncate font-medium text-foreground/80',
                actorIsId ? 'max-w-[10.5rem] font-mono text-[10.5px]' : 'max-w-[14rem]',
              )}
              title={actorText}
            >
              {actorText}
            </span>
            {showKind ? (
              <>
                <span className="text-muted-foreground/40" aria-hidden>
                  ·
                </span>
                <span>{kindLabel}</span>
              </>
            ) : null}
            {showEventType ? (
              <>
                <span className="text-muted-foreground/40" aria-hidden>
                  ·
                </span>
                <span
                  className="min-w-0 max-w-full truncate text-muted-foreground/70"
                  title={entry.eventType}
                >
                  {eventTypeLabel}
                </span>
              </>
            ) : null}
          </div>
        </div>
      </header>
      {hasTray ? (
        <div className="flex flex-col gap-3 border-border/50 border-t px-4 py-3.5">
          {isDigest ? (
            <>
              <FeedDigestContent entry={entry} orgId={orgId} />
              {unreferenced.length > 0 ? (
                <FeedAttachmentGrid orgId={orgId} entryId={entry.id} attachments={unreferenced} />
              ) : null}
            </>
          ) : (
            <>
              {hasBody ? <Markdown text={bodyText} className="-mx-1.5 text-sm" /> : null}
              {visibleBlocks.map((block, index) => (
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
            </>
          )}
        </div>
      ) : null}
      <EntryRefLinks entry={entry} orgId={orgId} />
    </article>
  );
}
