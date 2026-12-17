import { ChevronRightIcon, WrenchIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';
import { Markdown } from '@/shared/ui/markdown';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/shared/ui/message-scroller';
import type { EvalToolItem, EvalToolStatus, EvalTranscriptItem } from '../model/use-eval-stream';

const MAX_PAYLOAD_CHARS = 4000;

function payloadText(value: unknown): string {
  const text =
    typeof value === 'string' ? value : (JSON.stringify(value, null, 2) ?? String(value));
  if (text.length <= MAX_PAYLOAD_CHARS) {
    return text;
  }
  return `${text.slice(0, MAX_PAYLOAD_CHARS)}\n… truncated`;
}

function toolStatusLabel(status: EvalToolStatus): string {
  if (status === 'running') {
    return 'Running';
  }
  if (status === 'ok') {
    return 'OK';
  }
  return 'Error';
}

function toolStatusClass(status: EvalToolStatus): string {
  if (status === 'running') {
    return 'border-live/30 bg-live/10 text-live';
  }
  if (status === 'ok') {
    return 'border-status-ok/30 bg-status-ok/10 text-status-ok';
  }
  return 'border-destructive/30 bg-destructive/10 text-destructive';
}

function toolInputSummary(input: unknown): string | null {
  if (input === undefined || input === null) {
    return null;
  }
  if (typeof input === 'string') {
    const firstLine = input.split('\n')[0]?.trim() ?? '';
    return firstLine.length > 0 ? firstLine : null;
  }
  if (typeof input === 'object' && !Array.isArray(input)) {
    const record = input as Record<string, unknown>;
    for (const key of ['command', 'cmd', 'path', 'file', 'filePath', 'url', 'query', 'pattern']) {
      const value = record[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        return value.trim();
      }
    }
  }
  try {
    const text = JSON.stringify(input);
    return text && text !== '{}' ? text : null;
  } catch {
    return null;
  }
}

function ToolCard({ item }: { item: EvalToolItem }) {
  const [open, setOpen] = useState(false);
  const statusLabel = toolStatusLabel(item.status);
  const statusClass = toolStatusClass(item.status);
  const summary = toolInputSummary(item.input);
  const hasDetails = item.input !== undefined || item.output !== undefined || Boolean(item.error);
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="overflow-hidden rounded-lg border border-border/60 bg-card/60"
    >
      <CollapsibleTrigger
        type="button"
        aria-expanded={open}
        aria-label={`${open ? 'Collapse' : 'Expand'} tool ${item.name}`}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <ChevronRightIcon
          className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`}
        />
        <WrenchIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono text-xs" title={item.name}>
          {item.name}
        </span>
        {summary ? (
          <span
            className="hidden min-w-0 max-w-40 truncate text-[11px] text-muted-foreground sm:block"
            title={summary}
          >
            {summary}
          </span>
        ) : null}
        <Badge variant="outline" className={`shrink-0 ${statusClass}`}>
          {statusLabel}
        </Badge>
      </CollapsibleTrigger>
      {hasDetails ? (
        <CollapsibleContent className="border-border/60 border-t">
          {open ? (
            <div className="flex flex-col gap-2 p-2.5">
              {item.input !== undefined ? (
                <ToolPayload label="Input" text={payloadText(item.input)} />
              ) : null}
              {item.error ? (
                <ToolPayload label="Error" text={item.error} tone="destructive" />
              ) : null}
              {item.output !== undefined ? (
                <ToolPayload label="Output" text={payloadText(item.output)} />
              ) : null}
            </div>
          ) : null}
        </CollapsibleContent>
      ) : null}
    </Collapsible>
  );
}

function ToolPayload({ label, text, tone }: { label: string; text: string; tone?: 'destructive' }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span
        className={
          tone === 'destructive'
            ? 'font-medium text-[10px] text-destructive uppercase tracking-wide'
            : 'font-medium text-[10px] text-muted-foreground uppercase tracking-wide'
        }
      >
        {label}
      </span>
      <pre
        className={
          tone === 'destructive'
            ? 'max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-destructive/5 p-2 font-mono text-[11px] text-destructive'
            : 'max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/50 p-2 font-mono text-[11px]'
        }
      >
        {text}
      </pre>
    </div>
  );
}

function ReasoningBlock({ text }: { text: string }) {
  return (
    <details className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
      <summary className="cursor-pointer select-none font-medium text-muted-foreground text-xs">
        Reasoning
      </summary>
      <div className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap text-muted-foreground text-xs leading-relaxed">
        {text}
      </div>
    </details>
  );
}

function TranscriptItemView({
  item,
  live,
  streaming,
}: {
  item: EvalTranscriptItem;
  live: boolean;
  streaming: boolean;
}) {
  if (item.kind === 'text') {
    return <Markdown text={item.text} streaming={live && streaming} className="px-0 text-[13px]" />;
  }
  if (item.kind === 'reasoning') {
    return <ReasoningBlock text={item.text} />;
  }
  if (item.kind === 'tool') {
    return <ToolCard item={item} />;
  }
  return (
    <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
      <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-wide">
        {item.code}
      </div>
      <div className="mt-1 whitespace-pre-wrap text-muted-foreground text-xs leading-relaxed">
        {item.message}
      </div>
    </div>
  );
}

export function EvalTranscript({
  items,
  finalText,
  live,
  placeholder,
}: {
  items: EvalTranscriptItem[];
  finalText: string | null;
  live: boolean;
  placeholder: string;
}) {
  const showFinalText = finalText !== null && finalText.length > 0;
  const visibleItems = showFinalText ? items.filter((item) => item.kind !== 'text') : items;
  const empty = visibleItems.length === 0 && !showFinalText;
  const lastItem = visibleItems[visibleItems.length - 1];
  return (
    <MessageScrollerProvider
      autoScroll
      defaultScrollPosition="end"
      scrollPreviousItemPeek={32}
      scrollEdgeThreshold={24}
    >
      <MessageScroller className="min-h-0 flex-1">
        <MessageScrollerViewport>
          <MessageScrollerContent className="gap-3 p-3">
            {visibleItems.map((item) => (
              <MessageScrollerItem key={item.id} messageId={item.id}>
                <TranscriptItemView item={item} live={live} streaming={lastItem?.id === item.id} />
              </MessageScrollerItem>
            ))}
            {showFinalText ? (
              <MessageScrollerItem messageId="final-text">
                <Markdown text={finalText} streaming={live} className="px-0 text-[13px]" />
              </MessageScrollerItem>
            ) : null}
            {empty ? (
              <MessageScrollerItem messageId="empty">
                <p className="py-6 text-center text-muted-foreground text-xs">{placeholder}</p>
              </MessageScrollerItem>
            ) : null}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}
