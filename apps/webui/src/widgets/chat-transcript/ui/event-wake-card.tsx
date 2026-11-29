import type { ThreadEventField, ThreadEventKind, ThreadEventView } from '@harnesys/studio-shared';
import { issueCode } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import type { LucideIcon } from 'lucide-react';
import {
  CalendarClockIcon,
  ClockIcon,
  ExternalLinkIcon,
  MessageSquareTextIcon,
  SquareKanbanIcon,
  WebhookIcon,
  WorkflowIcon,
  ZapIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useIssueStore } from '@/entities/issue';
import { useThreadStore } from '@/entities/thread';
import { AddonMark } from '@/features/manage-addons/addon-mark';
import { useIssueDrawerStore } from '@/features/manage-issues/model/issue-drawer.store';
import { getActiveOrgId } from '@/shared/api/active-org';
import { orgAddonsQuery } from '@/shared/api/addons';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { studioPath } from '@/shared/config/routes';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/shared/ui/hover-card';
import { ThreadMarkdown } from '../model/thread-markdown';
import { FeedNotice, type FeedNoticeTone } from './feed-notice';

const KIND_TONE: Record<ThreadEventKind, FeedNoticeTone> = {
  issue: 'live',
  trigger: 'info',
  background: 'neutral',
  schedule: 'violet',
  webhook: 'success',
};
const KIND_ICON: Record<ThreadEventKind, LucideIcon> = {
  issue: SquareKanbanIcon,
  trigger: ZapIcon,
  background: WorkflowIcon,
  schedule: CalendarClockIcon,
  webhook: WebhookIcon,
};
const KIND_LABEL: Record<ThreadEventKind, string> = {
  issue: 'Issue',
  trigger: 'Trigger',
  background: 'Background',
  schedule: 'Schedule',
  webhook: 'Webhook',
};

export function EventWakeCard({
  view,
  threadId,
  actions,
}: {
  view: ThreadEventView;
  threadId?: string;
  actions?: ReactNode;
}) {
  const tone = view.status.toLowerCase() === 'failed' ? 'danger' : KIND_TONE[view.kind];
  const hasContent = Boolean(view.title || view.fields.length || view.body || view.notes.length);
  return (
    <div className="flex w-full flex-col items-end gap-2">
      <FeedNotice
        tone={tone}
        icon={KIND_ICON[view.kind]}
        label={KIND_LABEL[view.kind]}
        meta={<EventWakeMeta view={view} threadId={threadId} />}
        footer={<EventWakeFooter view={view} />}
        className="w-full max-w-[min(100%,40rem)]"
      >
        {hasContent ? (
          <div className="flex flex-col gap-2">
            {view.title ? <p className="font-medium text-sm leading-snug">{view.title}</p> : null}
            {view.fields.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {view.fields.map((field) => (
                  <FieldChip key={`${field.label}:${field.value}`} field={field} />
                ))}
              </div>
            ) : null}
            {view.body ? (
              <div className="text-sm leading-relaxed">
                <ThreadMarkdown text={view.body} threadId={threadId} />
              </div>
            ) : null}
            {view.notes.map((note, index) => (
              <div
                key={`${note.kind}:${index}`}
                className={cn(
                  'rounded-md border px-2 py-1.5',
                  note.kind === 'failure'
                    ? 'border-destructive/40 bg-destructive/10'
                    : 'border-border/60 bg-muted/40',
                )}
              >
                <p className="mb-1 text-[10px] text-muted-foreground uppercase">
                  {noteLabel(view.kind, note.kind)}
                </p>
                <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-4">
                  {note.text}
                </pre>
              </div>
            ))}
          </div>
        ) : null}
      </FeedNotice>
      {actions}
    </div>
  );
}

function noteLabel(kind: ThreadEventKind, note: 'output' | 'failure'): string {
  const prefix = kind === 'trigger' ? 'Pre-run ' : '';
  return note === 'failure' ? `${prefix}Failure` : `${prefix}Output`;
}

function EventWakeMeta({ view, threadId }: { view: ThreadEventView; threadId?: string }) {
  if (view.kind === 'issue') {
    return <IssueMeta view={view} />;
  }
  if (view.kind === 'trigger') {
    return <TriggerMeta view={view} />;
  }
  if (view.kind === 'background') {
    return <BackgroundMeta view={view} threadId={threadId} />;
  }
  return (
    <>
      {view.badge ? <span className="truncate">{view.badge}</span> : null}
      {view.source ? <span className="truncate">{view.source}</span> : null}
      <StatusChip status={view.status} />
    </>
  );
}

function StatusChip({ status }: { status: string }) {
  return status ? (
    <span className="font-mono text-muted-foreground/80 uppercase">{status}</span>
  ) : null;
}

function IssueMeta({ view }: { view: ThreadEventView }) {
  const openIssue = useIssueDrawerStore((state) => state.openIssue);
  const { openBoard } = useStudioNavigation();
  const issueId = view.code || null;
  const boardId = useIssueStore((state) => (issueId ? state.byId(issueId)?.boardId : undefined));
  function open(): void {
    if (!issueId) {
      return;
    }
    if (boardId) {
      openBoard(boardId);
    }
    openIssue(issueId);
  }
  return (
    <>
      {issueId ? (
        <button
          type="button"
          className="inline-flex min-w-0 items-center gap-1 truncate font-mono text-foreground/80 transition-colors hover:text-foreground"
          title="Open issue on board"
          onClick={open}
        >
          {issueCode(issueId)}
          <ExternalLinkIcon className="size-3 shrink-0" />
        </button>
      ) : null}
      {view.source ? <span className="truncate">{view.source}</span> : null}
      <StatusChip status={view.status} />
      {view.badge ? (
        <span className="rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground uppercase">
          {view.badge}
        </span>
      ) : null}
    </>
  );
}

function TriggerMeta({ view }: { view: ThreadEventView }) {
  const orgId = getActiveOrgId();
  const navigate = useNavigate();
  const addons = useQuery({ ...orgAddonsQuery(orgId ?? ''), enabled: Boolean(orgId) });
  const addon = addons.data?.items.find((item) => item.addonId === view.source);
  const badgeText = view.badge || view.code;
  const openAddon =
    view.source && orgId ? () => navigate(studioPath.addon(orgId, view.source)) : undefined;
  return (
    <>
      <AddonMark size="sm" icon={addon?.icon} color={addon?.color} />
      {openAddon ? (
        <button
          type="button"
          className="inline-flex min-w-0 items-center gap-1 truncate font-medium text-foreground/80 transition-colors hover:text-foreground"
          title="Open add-on"
          onClick={openAddon}
        >
          {addon?.title || view.source}
          <ExternalLinkIcon className="size-3 shrink-0" />
        </button>
      ) : (
        <span className="truncate font-medium text-foreground/80">
          {addon?.title || view.source || 'Add-on'}
        </span>
      )}
      {badgeText ? (
        <Badge
          variant="secondary"
          className="h-4 gap-1 px-1.5 py-0 font-normal text-[10px]"
          aria-label={`Trigger ${badgeText}`}
        >
          <ZapIcon className="size-2.5" />
          {badgeText}
        </Badge>
      ) : null}
      <StatusChip status={view.status} />
    </>
  );
}

function BackgroundMeta({ view, threadId }: { view: ThreadEventView; threadId?: string }) {
  const orgId = useOrgId();
  const { openSpawn } = useStudioNavigation();
  const projectId = useThreadStore((state) =>
    threadId ? state.byId(threadId)?.projectId : undefined,
  );
  const open =
    orgId && projectId && threadId && view.code
      ? () => openSpawn(projectId, threadId, view.code)
      : undefined;
  return (
    <>
      {view.source ? (
        <span className="inline-flex min-w-0 items-center gap-1 truncate font-medium text-foreground/80">
          {view.source}
        </span>
      ) : null}
      <SpawnCode code={view.code} open={open} />
      <StatusChip status={view.status} />
    </>
  );
}

function SpawnCode({ code, open }: { code: string; open?: () => void }) {
  if (!code) {
    return null;
  }
  const short = code.slice(0, 8);
  if (!open) {
    return <span className="font-mono">{short}</span>;
  }
  return (
    <button
      type="button"
      className="inline-flex min-w-0 items-center gap-1 truncate font-mono text-muted-foreground transition-colors hover:text-foreground"
      title="Open spawn output"
      onClick={open}
    >
      {short}
      <ExternalLinkIcon className="size-3 shrink-0" />
    </button>
  );
}

function EventWakeFooter({ view }: { view: ThreadEventView }) {
  const left = view.at ? (
    <span className="inline-flex items-center gap-1" title={view.at}>
      <ClockIcon className="size-3 shrink-0" />
      {relativeTimeText(view.at)}
    </span>
  ) : null;
  const right = view.instructions ? <InstructionsBadge text={view.instructions} /> : null;
  if (!left && !right) {
    return null;
  }
  return (
    <>
      {left}
      {right ? <span className="ml-auto">{right}</span> : null}
    </>
  );
}

function FieldChip({ field }: { field: ThreadEventField }) {
  const chip = (
    <Badge
      variant="outline"
      className="h-auto max-w-[18rem] gap-1 px-1.5 py-0.5 font-normal text-[10px]"
    >
      <span className="text-muted-foreground">{field.label}</span>
      <span className="truncate">{field.value}</span>
    </Badge>
  );
  return (
    <HoverCard>
      <HoverCardTrigger
        render={
          field.href ? (
            <a href={field.href} target="_blank" rel="noreferrer">
              {chip}
            </a>
          ) : (
            chip
          )
        }
      />
      <HoverCardContent
        side="bottom"
        align="start"
        className="max-w-80 p-2.5 text-[11px] leading-4"
      >
        <p className="mb-1 font-medium text-[12px]">{field.label}</p>
        <p className="whitespace-pre-wrap break-words text-muted-foreground">{field.value}</p>
        {field.href ? (
          <a
            href={field.href}
            target="_blank"
            rel="noreferrer"
            className="mt-1 block truncate text-live hover:underline"
          >
            {field.href}
          </a>
        ) : null}
      </HoverCardContent>
    </HoverCard>
  );
}

function InstructionsBadge({ text }: { text: string }) {
  return (
    <HoverCard>
      <HoverCardTrigger
        render={
          <Badge
            variant="secondary"
            className="h-4 cursor-default gap-1 px-1.5 py-0 font-normal text-[10px]"
            aria-label="Event instructions"
          >
            <MessageSquareTextIcon className="size-2.5" />
            Instructions
          </Badge>
        }
      />
      <HoverCardContent
        side="bottom"
        align="end"
        className="max-h-80 w-96 overflow-y-auto p-3 text-[11px] leading-4"
      >
        <p className="mb-1.5 font-medium text-[12px]">Instructions</p>
        <pre className="whitespace-pre-wrap font-sans text-muted-foreground">{text}</pre>
      </HoverCardContent>
    </HoverCard>
  );
}
