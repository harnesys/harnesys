import type { FeedBlock, FeedEntry } from '@harnesys/contracts';
import {
  CheckSquare2Icon,
  ExternalLinkIcon,
  GitBranchIcon,
  LinkIcon,
  MessageSquareIcon,
  SquareIcon,
  SquareKanbanIcon,
  WorkflowIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Markdown } from '@/shared/ui/markdown';
import { FEED_TONE_BADGE_CLASS } from '../model/feed-tones';
import { FeedAttachmentGrid } from './feed-attachment-grid';

function isSafeHref(href: string | undefined): href is string {
  if (!href) {
    return false;
  }
  return href.startsWith('/') || /^https?:\/\//i.test(href) || /^mailto:/i.test(href);
}

function SafeHrefLink({
  href,
  className,
  children,
}: {
  href: string | undefined;
  className?: string;
  children: ReactNode;
}) {
  if (!isSafeHref(href)) {
    return <span className={className}>{children}</span>;
  }
  if (href.startsWith('/')) {
    return (
      <Link to={href} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

export function FeedBlockView({
  block,
  entry,
  orgId,
}: {
  block: FeedBlock;
  entry: FeedEntry;
  orgId: string;
}) {
  switch (block.type) {
    case 'markdown':
      return <Markdown text={block.text} className="text-sm" />;
    case 'status':
      return (
        <div>
          <Badge
            variant="outline"
            className={cn('h-auto py-0.5', FEED_TONE_BADGE_CLASS[block.tone])}
          >
            {block.label}
          </Badge>
        </div>
      );
    case 'fields':
      return (
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
          {block.fields.map((field, index) => (
            <div key={`${index}:${field.label}:${field.value}`} className="min-w-0">
              <dt className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                {field.label}
              </dt>
              <dd className="break-words text-xs">
                <SafeHrefLink
                  href={field.href}
                  className={
                    isSafeHref(field.href)
                      ? 'text-primary underline-offset-2 hover:underline'
                      : undefined
                  }
                >
                  {field.value}
                </SafeHrefLink>
              </dd>
            </div>
          ))}
        </dl>
      );
    case 'metrics':
      return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {block.items.map((item, index) => (
            <div
              key={`${index}:${item.label}:${item.value}`}
              className="min-w-0 rounded-lg border border-border/70 bg-muted/25 px-2.5 py-2"
            >
              <div className="truncate font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                {item.label}
              </div>
              <div className="truncate font-medium text-sm tabular-nums">{item.value}</div>
              {item.hint ? (
                <div className="truncate text-[10px] text-muted-foreground">{item.hint}</div>
              ) : null}
            </div>
          ))}
        </div>
      );
    case 'link':
      return (
        <SafeHrefLink
          href={block.href}
          className={cn(
            'flex items-start gap-2.5 rounded-lg border border-border bg-muted/20 px-2.5 py-2 transition-colors',
            isSafeHref(block.href) && 'hover:bg-muted/50',
          )}
        >
          <LinkIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 font-medium text-xs">
              <span className="min-w-0 truncate">{block.label}</span>
              {isSafeHref(block.href) ? (
                <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
              ) : null}
            </span>
            {block.description ? (
              <span className="mt-0.5 block text-[11px] text-muted-foreground leading-snug">
                {block.description}
              </span>
            ) : null}
          </span>
        </SafeHrefLink>
      );
    case 'code':
      return (
        <div className="overflow-hidden rounded-lg border border-border bg-muted/30">
          {block.language ? (
            <div className="border-border/70 border-b px-2.5 py-1 font-mono text-[10px] text-muted-foreground uppercase tracking-wide">
              {block.language}
            </div>
          ) : null}
          <pre className="overflow-x-auto p-2.5">
            <code className="font-mono text-[12px] leading-relaxed">{block.code}</code>
          </pre>
        </div>
      );
    case 'checklist':
      return (
        <ul className="space-y-1">
          {block.items.map((item, index) => (
            <li
              key={`${item.text}:${index}`}
              className="flex items-start gap-2 text-xs leading-relaxed"
            >
              {item.done ? (
                <CheckSquare2Icon className="mt-0.5 size-3.5 shrink-0 text-status-ok" aria-hidden />
              ) : (
                <SquareIcon
                  className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden
                />
              )}
              <span className={cn(item.done && 'text-muted-foreground line-through')}>
                {item.text}
              </span>
            </li>
          ))}
        </ul>
      );
    case 'attachments': {
      const attachmentsById = new Map(
        entry.attachments.map((attachment) => [attachment.id, attachment]),
      );
      const attachments = block.items
        .map((item) => attachmentsById.get(item.attachmentId))
        .filter((attachment): attachment is NonNullable<typeof attachment> => Boolean(attachment));
      const captions: Record<string, string> = {};
      for (const item of block.items) {
        if (item.caption) {
          captions[item.attachmentId] = item.caption;
        }
      }
      return (
        <FeedAttachmentGrid
          orgId={orgId}
          entryId={entry.id}
          attachments={attachments}
          captions={captions}
        />
      );
    }
    case 'divider':
      return <hr className="border-border" />;
    default:
      return null;
  }
}

export function EntryRefLinks({ entry, orgId }: { entry: FeedEntry; orgId: string }) {
  const refs = entry.refs;
  const links: Array<{ to: string; label: string; icon: typeof SquareKanbanIcon }> = [];
  if (refs.issueId && refs.boardId) {
    links.push({
      to: studioPath.board(orgId, refs.boardId),
      label: 'Open issue',
      icon: SquareKanbanIcon,
    });
  }
  if (refs.workflowId && refs.workflowRunId) {
    links.push({
      to: studioPath.workflowRun(orgId, refs.workflowId, refs.workflowRunId),
      label: 'Open run',
      icon: WorkflowIcon,
    });
  } else if (refs.workflowId) {
    links.push({
      to: studioPath.workflow(orgId, refs.workflowId),
      label: 'Open workflow',
      icon: WorkflowIcon,
    });
  }
  if (refs.threadId) {
    links.push({
      to: studioPath.thread(orgId, refs.sourceId ?? orgId, refs.threadId),
      label: 'Open thread',
      icon: MessageSquareIcon,
    });
  }
  if (refs.sourceId) {
    links.push({
      to: studioPath.gitHistory(orgId, refs.sourceId),
      label: 'Open source',
      icon: GitBranchIcon,
    });
  }
  const seen = new Set<string>();
  const unique = links.filter((link) => {
    if (seen.has(link.to)) {
      return false;
    }
    seen.add(link.to);
    return true;
  });
  if (unique.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {unique.map((link) => {
        const Icon = link.icon;
        return (
          <Link
            key={link.to}
            to={link.to}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/20 px-2 py-0.5 font-medium text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Icon className="size-3" aria-hidden />
            {link.label}
          </Link>
        );
      })}
    </div>
  );
}
