import { ShieldAlertIcon, ShieldCheckIcon } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { useChatPreferences } from '@/shared/lib/chat-preferences';
import { Badge } from '@/shared/ui/badge';
import { isAutoOpen } from '../model/feed-detail-open';
import {
  type GuardFeedEvent,
  guardEventActionLabel,
  guardEventHint,
  guardEventLabelText,
  guardEventSeamText,
  guardEventWhy,
} from '../model/guard-event';
import { ActivityLine } from './activity-line';

const GUARD_EVENT_LABEL_TEXT: Record<string, string> = {
  pass: 'Passed',
  tag: 'Tagged',
  quarantine: 'Quarantined',
  block: 'Blocked',
};

function GuardLineImpl({ event, live }: { event: GuardFeedEvent; live: boolean }) {
  const feedDetail = useChatPreferences((state) => state.feedDetail);
  const flagged = event.action !== 'pass';
  const Icon = flagged ? ShieldAlertIcon : ShieldCheckIcon;
  return (
    <ActivityLine
      icon={Icon}
      label={guardEventActionLabel(event.action)}
      hint={guardEventHint(event)}
      defaultOpen={isAutoOpen(feedDetail, live)}
      hasContent
      expandLabel={{ open: 'Less', closed: 'More' }}
      indentContent={false}
      contentClassName="pl-3"
    >
      <GuardDetails event={event} />
    </ActivityLine>
  );
}

export const GuardLine = memo(GuardLineImpl);

function GuardDetails({ event }: { event: GuardFeedEvent }) {
  const flagged = event.action !== 'pass';
  const percent = Math.round((event.score ?? 0) * 100);
  const thresholdPercent =
    event.threshold === undefined ? undefined : Math.round(event.threshold * 100);
  const why = guardEventWhy(event);
  const source = [guardEventSeamText(event.seam), event.tool, event.origin]
    .filter((part): part is string => part !== undefined && part !== '')
    .join(' · ');
  return (
    <div
      className="flex max-w-2xl flex-col gap-2 rounded-md border border-border/60 bg-muted/20 p-2.5 text-xs"
      data-testid="guard-event-details"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={flagged ? 'destructive' : 'secondary'}>
          {GUARD_EVENT_LABEL_TEXT[event.action] ?? event.action}
        </Badge>
        {event.skipped === undefined ? (
          <Badge variant={flagged ? 'destructive' : 'outline'}>
            {guardEventLabelText(event.label)}
            {event.score === undefined ? '' : ` · ${percent}%`}
          </Badge>
        ) : null}
        {thresholdPercent === undefined ? null : (
          <Badge variant="outline">threshold {thresholdPercent}%</Badge>
        )}
        {event.mode === 'dry_run' ? <Badge variant="outline">Dry run</Badge> : null}
        {event.plannedAction === undefined ? null : (
          <Badge variant="outline">would {event.plannedAction}</Badge>
        )}
      </div>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-muted-foreground">
        <dt>Source</dt>
        <dd className="min-w-0 break-words text-foreground/80">{source}</dd>
        {event.findingId === undefined ? null : (
          <>
            <dt>Finding</dt>
            <dd className="min-w-0 break-all font-mono text-[11px] text-foreground/80">
              {event.findingId}
            </dd>
          </>
        )}
        {event.contentChars === undefined ? null : (
          <>
            <dt>Content</dt>
            <dd className="text-foreground/80">{event.contentChars} chars</dd>
          </>
        )}
      </dl>

      {why.length > 0 ? (
        <div className="flex flex-col gap-1 text-muted-foreground/90 leading-5">
          {why.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ) : null}

      <section className="flex flex-col gap-1">
        <div className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
          Evaluated content
        </div>
        {event.excerpt === undefined || event.excerpt === '' ? (
          <p className="text-muted-foreground/70 italic">
            The evaluated content was not recorded for this event.
          </p>
        ) : (
          <>
            <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded border border-border/50 bg-background/60 p-2 font-mono text-[11px] text-foreground/85 leading-4">
              {event.excerpt}
            </pre>
            {event.excerptTruncated ? (
              <p className="text-[10px] text-muted-foreground/70">
                Showing the first part of the content ({event.contentChars ?? 0} characters total).
              </p>
            ) : null}
          </>
        )}
      </section>

      <GuardHits event={event} />
    </div>
  );
}

function GuardHits({ event }: { event: GuardFeedEvent }) {
  const hits = event.hits ?? [];
  const signals = event.signals ?? [];
  let content: ReactNode;
  if (hits.length > 0) {
    content = (
      <ul className="flex flex-col gap-1">
        {hits.map((hit) => (
          <li
            key={`${hit.id}:${hit.line}:${hit.match}`}
            className="rounded border border-border/50 bg-background/50 px-2 py-1"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[11px] text-foreground/85">{hit.id}</span>
              <span className="min-w-0 truncate text-muted-foreground">{hit.label}</span>
              <span className="shrink-0 text-muted-foreground/70">line {hit.line}</span>
            </div>
            <code className="mt-0.5 block break-all font-mono text-[11px] text-muted-foreground/90">
              {hit.match}
            </code>
          </li>
        ))}
      </ul>
    );
  } else if (signals.length > 0) {
    content = (
      <div className="flex flex-wrap gap-1">
        {signals.map((signal) => (
          <Badge key={signal} variant="outline" className="font-mono text-[10px]">
            {signal}
          </Badge>
        ))}
      </div>
    );
  } else {
    content = <p className="text-muted-foreground/70">No heuristic rule matched.</p>;
  }
  return (
    <section className="flex flex-col gap-1">
      <div className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
        Heuristic hits
      </div>
      {content}
    </section>
  );
}
