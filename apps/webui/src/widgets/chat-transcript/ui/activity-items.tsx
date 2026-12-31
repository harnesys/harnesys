import { FileTextIcon, Link2Icon, WebhookIcon } from 'lucide-react';
import { memo, useMemo } from 'react';
import type { FeedChunk, FeedItem } from '@/entities/session';
import { useChatPreferences } from '@/shared/lib/chat-preferences';
import { filterHiddenToolItems } from '../model/tool-display-filter';
import { ActivityLine } from './activity-line';
import { ActivityRail } from './activity-rail';
import { AskLine } from './ask-line';
import { GuardLine } from './guard-line';
import { ThinkingLine } from './thinking-line';
import { ToolGroup } from './tool-group';

function ActivityItemsImpl({
  items,
  live,
  pending = false,
  threadId,
  onOpenSpawn,
}: {
  items: FeedItem[];
  live: boolean;
  pending?: boolean;
  threadId?: string;
  onOpenSpawn?: (spawnId: string, agentId: string) => void;
}) {
  const rules = useChatPreferences((state) => state.toolDisplay);
  const visibleItems = useMemo(() => filterHiddenToolItems(items, rules), [items, rules]);
  if (visibleItems.length === 0 && !pending) {
    return null;
  }
  return (
    <ActivityRail live={live}>
      {visibleItems.length === 0 && pending ? (
        <ThinkingLine text="" live={live} threadId={threadId} />
      ) : null}
      {visibleItems.map((item, index) => {
        const itemLive = live && index === visibleItems.length - 1;
        if (item.type === 'group') {
          return (
            <ToolGroup
              key={item.key}
              chunks={item.chunks}
              live={itemLive}
              runLive={live}
              threadId={threadId}
              onOpenSpawn={onOpenSpawn}
            />
          );
        }
        return (
          <StandaloneChunk key={item.key} chunk={item.chunk} live={itemLive} threadId={threadId} />
        );
      })}
    </ActivityRail>
  );
}

function StandaloneChunk({
  chunk,
  live,
  threadId,
}: {
  chunk: FeedChunk & { type: 'text' | 'ask' | 'source' | 'file' | 'hook' | 'guard' };
  live: boolean;
  threadId?: string;
}) {
  if (chunk.type === 'text') {
    return <ThinkingLine text={chunk.event.text} live={live} threadId={threadId} />;
  }
  if (chunk.type === 'ask') {
    return <AskLine event={chunk.event} live={live} />;
  }
  if (chunk.type === 'hook') {
    const event = chunk.event;
    const hint = event.summary ?? `${event.event} · ${event.handlerType}`;
    return <ActivityLine key={chunk.key} icon={WebhookIcon} label="Hook" hint={hint} />;
  }
  if (chunk.type === 'guard') {
    return <GuardLine key={chunk.key} event={chunk.event} live={live} />;
  }
  if (chunk.type === 'source') {
    const src = chunk.event.source as Record<string, unknown> | undefined;
    const url = typeof src?.url === 'string' ? src.url : String(src ?? '');
    return (
      <ActivityLine key={chunk.key} icon={Link2Icon} label="Source" hint={url} hasContent>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="break-all text-[13px] text-muted-foreground underline decoration-border underline-offset-2 transition-colors hover:text-foreground"
        >
          {url}
        </a>
      </ActivityLine>
    );
  }
  const fileHint = String((chunk.event as { file?: unknown }).file ?? '');
  return <ActivityLine key={chunk.key} icon={FileTextIcon} label="File" hint={fileHint} />;
}

export const ActivityItems = memo(ActivityItemsImpl);
