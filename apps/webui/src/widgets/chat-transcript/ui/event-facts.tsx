import type { AutomationKind } from '@harnesys/contracts';
import { globalTriggerKind } from '@harnesys/contracts';
import type { ThreadEventField, ThreadEventKind, ThreadEventView } from '@harnesys/studio-shared';
import { issueCode } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronDownIcon, ChevronUpIcon, ExternalLinkIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useIssueStore } from '@/entities/issue';
import { useThreadStore } from '@/entities/thread';
import { useIssueDrawerStore } from '@/features/manage-issues/model/issue-drawer.store';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { automationKindsQuery } from '@/shared/api/automations';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { formatDateTime } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/shared/ui/hover-card';

const UUID_VALUE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_LABEL = /(?:^|\.)id$|Id$/;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const WHITESPACE = /\s+/g;
const HIDDEN_FIELD_LABELS: Partial<Record<ThreadEventKind, readonly string[]>> = {
  trigger: ['orgId', 'at'],
};

export function eventIdentityText(view: ThreadEventView): string {
  if (view.kind === 'issue') {
    return view.source;
  }
  if (view.kind === 'trigger') {
    return view.badge || view.code;
  }
  if (view.kind === 'background') {
    return view.source;
  }
  return view.badge || view.source;
}

export function eventDisplayTitle(view: ThreadEventView): string {
  const title = view.title.trim();
  return title !== '' && !sameEventText(title, eventIdentityText(view)) ? title : '';
}

function sameEventText(left: string, right: string): boolean {
  const a = normalizeEventText(left);
  const b = normalizeEventText(right);
  return a !== '' && a === b;
}

function normalizeEventText(text: string): string {
  return text.trim().replace(WHITESPACE, ' ').toLowerCase();
}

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

export function EventFacts({ fields }: { fields: ThreadEventField[] }) {
  if (fields.length === 0) {
    return null;
  }
  const primary = fields.filter((field) => !isTechnicalField(field));
  const details = fields.filter(isTechnicalField);
  return (
    <div className="flex flex-col gap-1">
      {primary.length > 0 ? <FactGrid fields={primary} /> : null}
      {details.length > 0 ? <FactDetails fields={details} /> : null}
    </div>
  );
}

function FactGrid({ fields }: { fields: ThreadEventField[] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
      {fields.map((field) => (
        <FactRow key={`${field.label}:${field.value}`} field={field} />
      ))}
    </dl>
  );
}

function FactDetails({ fields }: { fields: ThreadEventField[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {open ? <FactGrid fields={fields} /> : null}
      <button
        type="button"
        className="inline-flex w-fit items-center gap-1 text-[10px] text-muted-foreground uppercase transition-colors hover:text-foreground"
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        Details · {fields.length}
        {open ? (
          <ChevronUpIcon className="size-3 shrink-0" />
        ) : (
          <ChevronDownIcon className="size-3 shrink-0" />
        )}
      </button>
    </>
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

export function visibleEventFields(
  view: ThreadEventView,
  omitValues: readonly string[] = [],
): ThreadEventField[] {
  const hidden = HIDDEN_FIELD_LABELS[view.kind] ?? [];
  const omitted = new Set(omitValues.map(normalizeEventText).filter((value) => value.length > 0));
  const seen = new Set<string>();
  const fields = view.fields
    .filter((field) => !hidden.includes(field.label))
    .filter((field) => {
      const value = normalizeEventText(field.value);
      if (value.length === 0 || omitted.has(value)) {
        return false;
      }
      const key = `${field.label}\u0000${value}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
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

function isTechnicalField(field: ThreadEventField): boolean {
  const value = field.value.trim();
  if (ID_LABEL.test(field.label)) {
    return true;
  }
  if (UUID_VALUE.test(value)) {
    return true;
  }
  return (field.label === 'at' || field.label.endsWith('At')) && ISO_TIMESTAMP.test(value);
}

function FactRow({ field }: { field: ThreadEventField }) {
  const timeZone = useOrgTimeZone();
  const value = field.value.trim();
  const isMessage = field.label === 'message';
  const instant = !isMessage && ISO_TIMESTAMP.test(value) ? formatDateTime(value, timeZone) : null;
  const shortened = instant === null && !isMessage && UUID_VALUE.test(value);
  const shown = instant ?? (shortened ? `${value.slice(0, 8)}…${value.slice(-4)}` : value);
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

export function useTriggerKindMeta(view: ThreadEventView): AutomationKind | null {
  const orgId = useOrgId();
  const kinds = useQuery({
    ...automationKindsQuery(orgId ?? ''),
    enabled: Boolean(orgId) && view.kind === 'trigger',
  });
  const globalKind = globalTriggerKind(view.source, view.code);
  return (kinds.data ?? []).find((kind) => kind.kind === globalKind) ?? null;
}

function TriggerIdentity({ view }: { view: ThreadEventView }) {
  const name = view.badge || view.code;
  return name ? (
    <span className="max-w-[18rem] truncate rounded bg-muted/60 px-1.5 py-px font-medium text-[11px] text-foreground/80">
      {name}
    </span>
  ) : null;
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
