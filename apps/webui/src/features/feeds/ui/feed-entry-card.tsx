import type { FeedActorKind, FeedEntry } from '@harnesys/contracts';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Markdown } from '@/shared/ui/markdown';
import { StatusDot } from '@/shared/ui/status-dot';
import { FEED_SEVERITY_LABELS } from '../model/feed-rules-helpers';
import { FEED_SEVERITY_DOT_TONE, feedCategoryIcon } from '../model/feed-tones';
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
  const hasRefs =
    Boolean(entry.refs.issueId && entry.refs.boardId) ||
    Boolean(entry.refs.workflowId) ||
    Boolean(entry.refs.threadId) ||
    Boolean(entry.refs.sourceId);
  const hasContent = hasBody || entry.blocks.length > 0 || unreferenced.length > 0 || hasRefs;
  const kindLabel = ACTOR_KIND_LABELS[entry.actorKind];
  const actorLabel = entry.actorLabel.trim();
  const actorText = actorLabel || kindLabel;
  const showKind = actorLabel !== '' && actorLabel.toLowerCase() !== kindLabel.toLowerCase();
  return (
    <article
      data-testid={`feed-entry-${entry.id}`}
      data-severity={entry.severity}
      className="flex min-w-0 items-start gap-3 rounded-xl bg-card/50 px-4 py-3.5 transition-colors hover:bg-card/70"
    >
      <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-muted-foreground">
        <CategoryIcon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className="min-w-0 flex-1 font-medium text-sm leading-5">{entry.title}</h3>
          <time
            className="shrink-0 whitespace-nowrap text-muted-foreground text-xs tabular-nums"
            dateTime={entry.occurredAt}
            title={new Date(entry.occurredAt).toLocaleString()}
          >
            {relativeTimeText(entry.occurredAt)} · {formatTime(entry.occurredAt)}
          </time>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground text-xs">
          <span className="inline-flex items-center gap-1.5">
            <StatusDot
              tone={FEED_SEVERITY_DOT_TONE[entry.severity]}
              label={FEED_SEVERITY_LABELS[entry.severity]}
            />
            <span>{FEED_SEVERITY_LABELS[entry.severity]}</span>
          </span>
          <span className="text-muted-foreground/40" aria-hidden>
            ·
          </span>
          <span className="min-w-0 truncate font-medium text-foreground/75">{actorText}</span>
          {showKind ? (
            <>
              <span className="text-muted-foreground/40" aria-hidden>
                ·
              </span>
              <span>{kindLabel}</span>
            </>
          ) : null}
          <span className="text-muted-foreground/40" aria-hidden>
            ·
          </span>
          <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground/70">
            {entry.eventType}
          </span>
        </div>
        {hasContent ? (
          <div className="flex flex-col gap-3 pt-3">
            {hasBody ? <Markdown text={entry.body} className="-mx-1.5 text-sm" /> : null}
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
        ) : null}
      </div>
    </article>
  );
}
