import type { ThreadEventField, ThreadEventKind, ThreadEventView } from '@harnesys/studio-shared';
import { issueCode } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronDownIcon, ChevronUpIcon, ExternalLinkIcon, ZapIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useIssueStore } from '@/entities/issue';
import { useThreadStore } from '@/entities/thread';
import { AddonMark } from '@/features/manage-addons/addon-mark';
import { useIssueDrawerStore } from '@/features/manage-issues/model/issue-drawer.store';
import { getActiveOrgId } from '@/shared/api/active-org';
import { orgAddonsQuery } from '@/shared/api/addons';
import { useStudioNavigation } from '@/shared/config/navigation';
import { studioPath } from '@/shared/config/routes';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/shared/ui/hover-card';

const UUID_VALUE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HIDDEN_FIELD_LABELS: Partial<Record<ThreadEventKind, readonly string[]>> = {
  trigger: ['orgId', 'at'],
};

export function EventIdentity({ view, threadId }: { view: ThreadEventView; threadId?: string }) {
  if (view.kind === 'issue') {
    return <IssueIdentity view={view} />;
  }
  if (view.kind === 'trigger') {
    return <TriggerIdentity view={view} />;
  }
  if (view.kind === 'background') {
    return <BackgroundIdentity view={view} threadId={threadId} />;
  }
  const name = view.badge || view.source;
  return name ? <span className="truncate font-medium text-foreground/80">{name}</span> : null;
}

const STATUS_TONE: Record<'failed' | 'stopped' | 'finished' | 'neutral', string> = {
  failed: 'text-destructive border-destructive/40 bg-destructive/10',
  stopped: 'text-muted-foreground border-border/60 bg-muted/40',
  finished: 'text-emerald-600 dark:text-emerald-400 border-emerald-500/40 bg-emerald-500/10',
  neutral: 'text-muted-foreground border-border/60 bg-muted/30',
};

export function EventStatus({ status }: { status: string }) {
  if (!status) {
    return null;
  }
  const lowered = status.toLowerCase();
  const tone =
    lowered === 'failed' || lowered === 'stopped' || lowered === 'finished' ? lowered : 'neutral';
  return (
    <span
      className={cn(
        'shrink-0 rounded border px-1.5 py-px font-mono text-[10px] uppercase',
        STATUS_TONE[tone],
      )}
    >
      {status}
    </span>
  );
}

export function EventFacts({ view }: { view: ThreadEventView }) {
  const fields = visibleFields(view);
  if (fields.length === 0) {
    return null;
  }
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
      {fields.map((field) => (
        <FactRow key={`${field.label}:${field.value}`} field={field} />
      ))}
    </dl>
  );
}

export function EventPayloadDisclosure({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-md border border-border/60 bg-muted/30">
      <button
        type="button"
        className="flex w-full items-center gap-1.5 px-2 py-1 text-[10px] text-muted-foreground uppercase transition-colors hover:text-foreground"
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        Payload
        {open ? (
          <ChevronUpIcon className="size-3 shrink-0" />
        ) : (
          <ChevronDownIcon className="size-3 shrink-0" />
        )}
      </button>
      {open ? (
        <pre className="overflow-x-auto whitespace-pre-wrap border-border/60 border-t px-2 py-1.5 font-mono text-[11px] leading-4">
          {text}
        </pre>
      ) : null}
    </div>
  );
}

export function isJsonLikeBody(body: string): boolean {
  const trimmed = body.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return false;
  }
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

function visibleFields(view: ThreadEventView): ThreadEventField[] {
  const hidden = HIDDEN_FIELD_LABELS[view.kind] ?? [];
  const fields = view.fields.filter((field) => !hidden.includes(field.label));
  return fields
    .map((field, index) => ({ field, index }))
    .sort((a, b) => factRank(a.field) - factRank(b.field) || a.index - b.index)
    .map(({ field }) => field);
}

function factRank(field: ThreadEventField): number {
  if (field.label === 'message') {
    return 0;
  }
  return UUID_VALUE.test(field.value.trim()) ? 2 : 1;
}

function FactRow({ field }: { field: ThreadEventField }) {
  const value = field.value.trim();
  const isMessage = field.label === 'message';
  const shortened = !isMessage && UUID_VALUE.test(value);
  const shown = shortened ? `${value.slice(0, 8)}…${value.slice(-4)}` : value;
  const cell = field.href ? (
    <a
      href={field.href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-w-0 items-center gap-1 text-live hover:underline"
    >
      <span className={cn('truncate', !isMessage && 'font-mono')}>{shown}</span>
      <ExternalLinkIcon className="size-3 shrink-0" />
    </a>
  ) : (
    <span className={cn('block min-w-0', isMessage ? 'break-words' : 'truncate font-mono')}>
      {shown}
    </span>
  );
  return (
    <>
      <dt className="text-muted-foreground">{field.label}</dt>
      <dd className="min-w-0 text-foreground/90">
        <FieldHover field={field} shown={shown}>
          {cell}
        </FieldHover>
      </dd>
    </>
  );
}

function FieldHover({
  field,
  shown,
  children,
}: {
  field: ThreadEventField;
  shown: string;
  children: ReactNode;
}) {
  const full = field.value.trim();
  if (full === shown && !field.href) {
    return children;
  }
  return (
    <HoverCard>
      <HoverCardTrigger render={<span className="block min-w-0 cursor-default" />}>
        {children}
      </HoverCardTrigger>
      <HoverCardContent
        side="bottom"
        align="start"
        className="max-w-80 p-2.5 text-[11px] leading-4"
      >
        <p className="mb-1 font-medium text-[12px]">{field.label}</p>
        <p className="break-words text-muted-foreground">{full}</p>
        {field.href ? (
          <a href={field.href} target="_blank" rel="noreferrer" className="mt-1 block truncate">
            {field.href}
          </a>
        ) : null}
      </HoverCardContent>
    </HoverCard>
  );
}

function IssueIdentity({ view }: { view: ThreadEventView }) {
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
      {view.source ? <BoardName name={view.source} /> : null}
    </>
  );
}

function BoardName({ name }: { name: string }) {
  return <span className="truncate text-muted-foreground">{name}</span>;
}

function TriggerIdentity({ view }: { view: ThreadEventView }) {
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
          className="h-4 max-w-[16rem] gap-1 overflow-hidden px-1.5 py-0 font-normal text-[10px]"
          aria-label={`Subscription ${badgeText}`}
        >
          <ZapIcon className="size-2.5 shrink-0" />
          <span className="truncate">{badgeText}</span>
        </Badge>
      ) : null}
    </>
  );
}

function BackgroundIdentity({ view, threadId }: { view: ThreadEventView; threadId?: string }) {
  const agentId = useThreadStore((state) => (threadId ? state.byId(threadId)?.agentId : undefined));
  const { openSpawn } = useStudioNavigation();
  const open =
    agentId && threadId && view.code ? () => openSpawn(agentId, threadId, view.code) : undefined;
  return (
    <>
      {view.source ? (
        <span className="truncate font-medium text-foreground/80">{view.source}</span>
      ) : null}
      <SpawnCode code={view.code} open={open} />
    </>
  );
}

function SpawnCode({ code, open }: { code: string; open?: () => void }) {
  if (!code) {
    return null;
  }
  const short = code.slice(0, 8);
  if (!open) {
    return <span className="font-mono text-muted-foreground">{short}</span>;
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
