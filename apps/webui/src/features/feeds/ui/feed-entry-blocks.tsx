import type { FeedBlock, FeedEntry } from '@harnesys/contracts';
import hljs from 'highlight.js/lib/common';
import {
  CheckIcon,
  CheckSquare2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  LinkIcon,
  MessageSquareIcon,
  SquareIcon,
  SquareKanbanIcon,
  WorkflowIcon,
} from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Markdown } from '@/shared/ui/markdown';
import { StatusDot } from '@/shared/ui/status-dot';
import { stripDuplicateLeadingHeading } from '../model/feed-markdown';
import { FEED_TONE_BADGE_CLASS, FEED_TONE_DOT_TONE } from '../model/feed-tones';
import { FeedAttachmentGrid } from './feed-attachment-grid';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function highlightCode(text: string, language: string | undefined): string {
  if (language !== undefined && hljs.getLanguage(language) !== undefined) {
    return hljs.highlight(text, { language, ignoreIllegals: true }).value;
  }
  const detected = hljs.highlightAuto(text);
  return detected.value.length > 0 ? detected.value : escapeHtml(text);
}

function FeedCodeBlock({ code, language }: { code: string; language?: string }) {
  const [collapsed, setCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);
  const normalizedLanguage = language?.trim().toLowerCase() || undefined;
  const html = useMemo(() => highlightCode(code, normalizedLanguage), [code, normalizedLanguage]);
  const lineCount = code.split('\n').length;
  const label = normalizedLanguage ?? 'code';
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };
  return (
    <div className="feed-code overflow-hidden rounded-lg border border-border bg-muted/30">
      <div className="flex items-center gap-1 border-border/70 border-b py-1 pr-1.5 pl-1">
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          aria-expanded={!collapsed}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1.5 py-0.5 text-left font-mono text-[10px] text-muted-foreground uppercase tracking-wide transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <ChevronDownIcon
            className={cn('size-3 shrink-0 transition-transform', collapsed && '-rotate-90')}
            aria-hidden
          />
          <span className="truncate">{label}</span>
          <span className="shrink-0 font-sans text-[10px] text-muted-foreground/70 normal-case tracking-normal">
            {lineCount} {lineCount === 1 ? 'line' : 'lines'}
          </span>
        </button>
        <Button
          variant="ghost"
          size="icon-xs"
          className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
          onClick={onCopy}
          title={copied ? 'Copied' : 'Copy code'}
          aria-label="Copy code"
        >
          {copied ? (
            <CheckIcon className="size-3 text-status-ok" />
          ) : (
            <CopyIcon className="size-3" />
          )}
        </Button>
      </div>
      {collapsed ? null : (
        <pre className="max-h-96 overflow-auto p-2.5">
          <code
            className="hljs font-mono text-[12px] leading-relaxed"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        </pre>
      )}
    </div>
  );
}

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
    case 'markdown': {
      const text = stripDuplicateLeadingHeading(block.text, entry.title);
      return text.trim().length > 0 ? <Markdown text={text} className="-mx-1.5 text-sm" /> : null;
    }
    case 'status':
      return (
        <span
          className={cn(
            'inline-flex w-fit items-center gap-1.5 rounded-md border px-2 py-1 font-medium text-xs leading-none',
            FEED_TONE_BADGE_CLASS[block.tone],
          )}
        >
          <StatusDot tone={FEED_TONE_DOT_TONE[block.tone]} />
          <span>{block.label}</span>
        </span>
      );
    case 'fields':
      return (
        <div className="overflow-hidden rounded-lg border border-border/60 bg-card/40">
          <dl className="-mr-px -mb-px grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
            {block.fields.map((field, index) => (
              <div
                key={`${index}:${field.label}:${field.value}`}
                className="min-w-0 border-border/50 border-r border-b px-3 py-2"
              >
                <dt
                  className="truncate text-[11px] text-muted-foreground leading-4"
                  title={field.label}
                >
                  {field.label}
                </dt>
                <dd className="mt-0.5 break-words text-sm leading-snug">
                  <SafeHrefLink
                    href={field.href}
                    className={
                      isSafeHref(field.href)
                        ? 'rounded-sm text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50'
                        : undefined
                    }
                  >
                    {field.value}
                  </SafeHrefLink>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      );
    case 'metrics':
      return (
        <div className="overflow-hidden rounded-lg border border-border/60 bg-card/40">
          <div className="-mr-px -mb-px grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))]">
            {block.items.map((item, index) => (
              <div
                key={`${index}:${item.label}:${item.value}`}
                className="min-w-0 border-border/50 border-r border-b px-3 py-2.5"
              >
                <div
                  className="truncate text-[11px] text-muted-foreground leading-4"
                  title={item.label}
                >
                  {item.label}
                </div>
                <div
                  className="mt-1.5 truncate font-medium font-mono text-xl tabular-nums leading-none tracking-[-0.02em]"
                  title={item.value}
                >
                  {item.value}
                </div>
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
          </div>
        </div>
      );
    case 'link': {
      const safe = isSafeHref(block.href);
      const internal = safe && block.href.startsWith('/');
      let trailingIcon: ReactNode = null;
      if (safe) {
        trailingIcon = internal ? (
          <ChevronRightIcon
            className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
            aria-hidden
          />
        ) : (
          <ExternalLinkIcon
            className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
            aria-hidden
          />
        );
      }
      return (
        <SafeHrefLink
          href={block.href}
          className={cn(
            'group flex items-center gap-3 rounded-lg border border-border/60 bg-card/40 px-3 py-2.5 transition-colors',
            safe &&
              'hover:border-border hover:bg-card/80 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
            !safe && 'opacity-80',
          )}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border/60 bg-muted/40 text-muted-foreground transition-colors group-hover:text-foreground">
            <LinkIcon className="size-3.5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-sm leading-5">{block.label}</span>
            {block.description ? (
              <span className="mt-0.5 block text-muted-foreground text-xs leading-snug">
                {block.description}
              </span>
            ) : null}
          </span>
          {trailingIcon}
        </SafeHrefLink>
      );
    }
    case 'code':
      return <FeedCodeBlock code={block.code} language={block.language} />;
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
              <span className="min-w-0 break-words text-foreground/90">{item.text}</span>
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
      return <hr className="border-border/60" />;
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
    <div className="flex flex-wrap items-center gap-1 border-border/60 border-t px-3 py-1.5">
      {unique.map((link) => {
        const Icon = link.icon;
        return (
          <Button
            key={link.to}
            variant="ghost"
            size="xs"
            nativeButton={false}
            render={<Link to={link.to} />}
            className="text-muted-foreground hover:text-foreground"
          >
            <Icon aria-hidden />
            {link.label}
          </Button>
        );
      })}
    </div>
  );
}
