import type { ThreadEventKind, ThreadEventView } from '@harnesys/studio-shared';
import type { LucideIcon } from 'lucide-react';
import {
  CalendarClockIcon,
  ClockIcon,
  ExternalLinkIcon,
  MessageSquareTextIcon,
  ShieldCheckIcon,
  SparklesIcon,
  SquareKanbanIcon,
  WebhookIcon,
  WorkflowIcon,
  ZapIcon,
} from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { useOpenThreadTab } from '@/features/ide';
import { useOrgId } from '@/shared/config/location';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/shared/ui/hover-card';
import { IconRef } from '@/shared/ui/icon';
import { ThreadMarkdown } from '../model/thread-markdown';
import {
  EventFacts,
  EventIdentity,
  EventPayloadDisclosure,
  EventStatus,
  eventDisplayTitle,
  eventIdentityText,
  isJsonLikeBody,
  useTriggerKindMeta,
  visibleEventFields,
} from './event-facts';
import { FeedNotice, type FeedNoticeTone } from './feed-notice';
import { WorkflowRunThreadCard } from './workflow-run-thread-card';

const KIND_TONE: Record<ThreadEventKind, FeedNoticeTone> = {
  issue: 'live',
  trigger: 'info',
  background: 'neutral',
  schedule: 'violet',
  webhook: 'success',
  approval: 'info',
  skill_update: 'violet',
  workflow: 'violet',
};
const KIND_ICON: Record<ThreadEventKind, LucideIcon> = {
  issue: SquareKanbanIcon,
  trigger: ZapIcon,
  background: WorkflowIcon,
  schedule: CalendarClockIcon,
  webhook: WebhookIcon,
  approval: ShieldCheckIcon,
  skill_update: SparklesIcon,
  workflow: WorkflowIcon,
};
const KIND_LABEL: Record<ThreadEventKind, string> = {
  issue: 'Issue',
  trigger: 'Trigger',
  background: 'Background',
  schedule: 'Schedule',
  webhook: 'Webhook',
  approval: 'Approval',
  skill_update: 'Skill update',
  workflow: 'Workflow',
};

function EventWakeCardImpl({
  view,
  threadId,
  actions,
}: {
  view: ThreadEventView;
  threadId?: string;
  actions?: ReactNode;
}) {
  if (view.kind === 'workflow') {
    return <WorkflowEventCard view={view} threadId={threadId} actions={actions} />;
  }
  return <GenericEventWakeCard view={view} threadId={threadId} actions={actions} />;
}

function WorkflowEventCard({
  view,
  threadId,
  actions,
}: {
  view: ThreadEventView;
  threadId?: string;
  actions?: ReactNode;
}) {
  const orgId = useOrgId();
  const workflowId = view.source.trim();
  const runId = view.code.trim();
  if (!orgId || !workflowId || !runId) {
    return <GenericEventWakeCard view={view} threadId={threadId} actions={actions} />;
  }
  const failed = view.status.toLowerCase() === 'failed';
  const KindIcon = KIND_ICON.workflow;
  return (
    <div
      className="flex w-full max-w-[min(100%,40rem)] flex-col gap-1.5"
      data-testid="workflow-run-thread-card"
      data-workflow-id={workflowId}
      data-run-id={runId}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 px-1 text-[11px] text-muted-foreground leading-4">
        <KindIcon
          className={cn('size-3 shrink-0', failed ? 'text-destructive' : 'text-muted-foreground')}
        />
        <span className="font-medium">{KIND_LABEL.workflow}</span>
        {view.at ? (
          <>
            <span className="text-border">·</span>
            <EventTime at={view.at} />
          </>
        ) : null}
      </div>
      <WorkflowRunThreadCard
        orgId={orgId}
        workflowId={workflowId}
        runId={runId}
        workflowName={view.badge.trim() || view.title.trim() || undefined}
        className="w-full"
      />
      {actions}
    </div>
  );
}

function GenericEventWakeCard({
  view,
  threadId,
  actions,
}: {
  view: ThreadEventView;
  threadId?: string;
  actions?: ReactNode;
}) {
  const failed = view.status.toLowerCase() === 'failed';
  const tone = failed ? 'danger' : KIND_TONE[view.kind];
  const triggerKind = useTriggerKindMeta(view);
  return (
    <div className="flex w-full flex-col gap-1.5">
      <FeedNotice
        tone={tone}
        icon={KIND_ICON[view.kind]}
        iconSlot={
          triggerKind ? (
            <IconRef icon={triggerKind.icon || 'zap'} className="size-3 shrink-0" />
          ) : undefined
        }
        label={triggerKind?.label || KIND_LABEL[view.kind]}
        labelColor={triggerKind?.color || undefined}
        meta={<EventHeader view={view} threadId={threadId} />}
        footer={<EventFooter view={view} threadId={threadId} />}
        className="max-w-[min(100%,40rem)]"
        collapsible
        plain
      >
        <EventContent view={view} threadId={threadId} />
      </FeedNotice>
      {actions}
    </div>
  );
}

function EventHeader({ view, threadId }: { view: ThreadEventView; threadId?: string }) {
  return (
    <>
      <EventIdentity view={view} threadId={threadId} />
      <EventStatus status={view.status} />
    </>
  );
}

function EventTime({ at }: { at: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1" title={at}>
      <ClockIcon className="size-3 shrink-0" />
      {relativeTimeText(at)}
    </span>
  );
}

function EventContent({ view, threadId }: { view: ThreadEventView; threadId?: string }) {
  const title = eventDisplayTitle(view);
  const fields = visibleEventFields(view, [eventIdentityText(view), title]);
  const hasContent = Boolean(title || fields.length || view.body || view.notes.length);
  if (!hasContent) {
    return null;
  }
  const rawPayload = view.kind === 'trigger' && fields.length > 0 && isJsonLikeBody(view.body);
  return (
    <div className="flex flex-col gap-2">
      {title ? <EventTitle title={title} /> : null}
      <EventFacts fields={fields} />
      {view.body ? <EventBody view={view} threadId={threadId} raw={rawPayload} /> : null}
      {view.notes.map((note, index) => (
        <EventNote key={`${note.kind}:${index}`} kind={view.kind} note={note} />
      ))}
    </div>
  );
}

function EventBody({
  view,
  threadId,
  raw,
}: {
  view: ThreadEventView;
  threadId?: string;
  raw: boolean;
}) {
  if (raw) {
    return <EventPayloadDisclosure text={view.body} />;
  }
  return (
    <div className="text-sm leading-relaxed">
      <ThreadMarkdown text={view.body} threadId={threadId} />
    </div>
  );
}

function EventTitle({ title }: { title: string }) {
  return <p className="break-words font-medium text-sm leading-snug">{title}</p>;
}

function EventNote({
  kind,
  note,
}: {
  kind: ThreadEventKind;
  note: { kind: 'output' | 'failure'; text: string };
}) {
  const prefix = kind === 'trigger' ? 'Pre-run ' : '';
  const label = note.kind === 'failure' ? `${prefix}Failure` : `${prefix}Output`;
  return (
    <div
      className={cn(
        'rounded-md border px-2 py-1.5',
        note.kind === 'failure'
          ? 'border-destructive/40 bg-destructive/10'
          : 'border-border/60 bg-muted/40',
      )}
    >
      <p className="mb-1 text-[10px] text-muted-foreground uppercase">{label}</p>
      <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-4">
        {note.text}
      </pre>
    </div>
  );
}

function EventFooter({ view, threadId }: { view: ThreadEventView; threadId?: string }) {
  const orgId = useOrgId();
  const openThreadTab = useOpenThreadTab();
  const time = view.at ? <EventTime at={view.at} /> : null;
  const instructions = view.instructions ? <InstructionsBadge text={view.instructions} /> : null;
  const childThreadId =
    view.kind === 'background'
      ? view.fields.find((field) => field.label.toLowerCase() === 'thread')?.value.trim()
      : undefined;
  const openChildThread =
    threadId && childThreadId && orgId
      ? () => openThreadTab(orgId, null, childThreadId)
      : undefined;
  if (!time && !instructions && !openChildThread) {
    return null;
  }
  return (
    <>
      {time}
      {openChildThread ? (
        <button
          type="button"
          className="inline-flex shrink-0 items-center gap-1 text-live text-xs hover:underline"
          onClick={openChildThread}
        >
          Open subagent thread
          <ExternalLinkIcon className="size-3 shrink-0" />
        </button>
      ) : null}
      {instructions ? <span className="ml-auto">{instructions}</span> : null}
    </>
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

export const EventWakeCard = memo(EventWakeCardImpl);
