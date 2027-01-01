import type { FeedBlock, FeedEntry } from '@harnesys/contracts';
import { cn } from '@/shared/lib/utils';
import { Markdown } from '@/shared/ui/markdown';
import { StatusDot } from '@/shared/ui/status-dot';
import { buildDigestView, type DigestField, type DigestSectionKind } from '../model/feed-digest';
import { entryMetricItems, formatDigestFieldValue } from '../model/feed-format';
import { cleanFeedMarkdown } from '../model/feed-markdown';
import { FEED_TONE_BADGE_CLASS, FEED_TONE_DOT_TONE } from '../model/feed-tones';
import { FeedBlockView, SafeHrefLink } from './feed-entry-blocks';

function DigestFieldRow({ field, kind }: { field: DigestField; kind: DigestSectionKind }) {
  const displayValue = formatDigestFieldValue(field.value, kind);
  const body = (
    <>
      <span className="min-w-0 flex-1 break-words text-foreground text-sm leading-snug">
        {field.label}
      </span>
      <span
        className="max-w-[46%] shrink-0 break-words text-right text-[11px] text-muted-foreground tabular-nums leading-4"
        title={field.value}
      >
        {displayValue}
      </span>
    </>
  );
  const rowClass = '-mx-2 flex items-start justify-between gap-4 rounded-lg px-2 py-1.5';
  if (!field.href) {
    return <div className={rowClass}>{body}</div>;
  }
  return (
    <SafeHrefLink
      href={field.href}
      className={cn(
        rowClass,
        'transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
      )}
    >
      {body}
    </SafeHrefLink>
  );
}

export function FeedDigestContent({ entry, orgId }: { entry: FeedEntry; orgId: string }) {
  const view = buildDigestView(entry);
  const metrics = entryMetricItems(entry);
  const bodyText = cleanFeedMarkdown(entry.body, entry.title, metrics);
  const markdownBlocks: string[] = [];
  const linkBlocks: Array<Extract<FeedBlock, { type: 'link' }>> = [];
  const otherBlocks: FeedBlock[] = [];
  for (const block of entry.blocks) {
    if (block.type === 'markdown') {
      const text = cleanFeedMarkdown(block.text, entry.title, metrics);
      if (text.length > 0) {
        markdownBlocks.push(text);
      }
    } else if (block.type === 'link') {
      linkBlocks.push(block);
    } else if (block.type !== 'status' && block.type !== 'metrics' && block.type !== 'fields') {
      otherBlocks.push(block);
    }
  }
  const hasSummary = Boolean(view.status) || view.metrics.length > 0;

  return (
    <div className="flex flex-col gap-4">
      {bodyText.length > 0 ? <Markdown text={bodyText} className="-mx-1.5 text-sm" /> : null}
      {markdownBlocks.map((text, index) => (
        <Markdown
          // Markdown blocks are immutable; position is a stable key.
          key={`${entry.id}:digest-markdown:${index}`}
          text={text}
          className="-mx-1.5 text-sm"
        />
      ))}
      {hasSummary ? (
        <section className="flex flex-col gap-3.5 rounded-xl border border-border/60 bg-background/30 p-3.5">
          {view.status ? (
            <span
              className={cn(
                'inline-flex w-fit items-center gap-1.5 rounded-md border px-2 py-1 font-medium text-xs leading-none',
                FEED_TONE_BADGE_CLASS[view.status.tone],
              )}
            >
              <StatusDot tone={FEED_TONE_DOT_TONE[view.status.tone]} />
              <span>{view.status.label}</span>
            </span>
          ) : null}
          {view.metrics.length > 0 ? (
            <dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4">
              {view.metrics.map((item, index) => (
                <div key={`${index}:${item.label}:${item.value}`} className="min-w-0">
                  <dt
                    className="truncate text-[11px] text-muted-foreground leading-4"
                    title={item.label}
                  >
                    {item.label}
                  </dt>
                  <dd
                    className="mt-1.5 truncate font-medium font-mono text-xl tabular-nums leading-none tracking-[-0.02em]"
                    title={item.value}
                  >
                    {item.value}
                  </dd>
                  {item.hint ? (
                    <div
                      className="mt-1.5 truncate text-[11px] text-muted-foreground leading-4"
                      title={item.hint}
                    >
                      {item.hint}
                    </div>
                  ) : null}
                </div>
              ))}
            </dl>
          ) : null}
        </section>
      ) : null}
      {view.sections.map((section, sectionIndex) => (
        <section key={`${section.title}:${sectionIndex}`} className="flex flex-col gap-1.5">
          <header className="flex items-center justify-between gap-3 rounded-lg border border-border/50 bg-muted/30 px-2.5 py-1.5">
            <h4 className="font-semibold text-[11px] text-muted-foreground uppercase leading-4 tracking-[0.06em]">
              {section.title}
            </h4>
            {section.total !== undefined && section.total > section.fields.length ? (
              <span className="shrink-0 text-[10.5px] text-muted-foreground tabular-nums leading-4">
                Showing {section.fields.length} of {section.total}
              </span>
            ) : null}
          </header>
          <ul className="flex flex-col">
            {section.fields.map((field, index) => (
              <li
                key={`${index}:${field.label}:${field.value}`}
                className="border-border/50 border-b last:border-b-0"
              >
                <DigestFieldRow field={field} kind={section.kind} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {otherBlocks.map((block, index) => (
        <FeedBlockView
          // Blocks are immutable; position is a stable key.
          key={`${entry.id}:digest-block:${index}`}
          block={block}
          entry={entry}
          orgId={orgId}
        />
      ))}
      {linkBlocks.map((block, index) => (
        <FeedBlockView
          // Blocks are immutable; position is a stable key.
          key={`${entry.id}:digest-link:${index}`}
          block={block}
          entry={entry}
          orgId={orgId}
        />
      ))}
    </div>
  );
}
