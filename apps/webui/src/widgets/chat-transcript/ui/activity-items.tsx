import { FileTextIcon, Link2Icon, ShieldAlertIcon, WebhookIcon } from 'lucide-react';
import type { FeedChunk, FeedItem } from '@/entities/session';
import { useChatPreferences } from '@/shared/lib/chat-preferences';
import { toolRevealClassName } from '../model/tool-reveal';
import { ActivityLine } from './activity-line';
import { ActivityRail } from './activity-rail';
import { AskLine } from './ask-line';
import { ThinkingLine } from './thinking-line';
import { ToolGroup } from './tool-group';

export function ActivityItems({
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
  const alwaysShowTools = useChatPreferences((state) => state.alwaysShowTools);
  const revealClassName = toolRevealClassName(alwaysShowTools);
  return (
    <ActivityRail live={live}>
      {items.length === 0 && pending ? (
        <ThinkingLine text="" live={live} threadId={threadId} />
      ) : null}
      {items.map((item, index) => {
        const itemLive = live && index === items.length - 1;
        if (item.type === 'group') {
          const groupProps = {
            chunks: item.chunks,
            live: itemLive,
            runLive: live,
            threadId,
            onOpenSpawn,
          };
          if (revealClassName === undefined) {
            return <ToolGroup key={item.key} {...groupProps} />;
          }
          return (
            <div key={item.key} data-slot="tool-reveal" className={revealClassName}>
              <div className="min-h-0 overflow-hidden">
                <ToolGroup {...groupProps} />
              </div>
            </div>
          );
        }
        return (
          <StandaloneChunk key={item.key} chunk={item.chunk} live={itemLive} threadId={threadId} />
        );
      })}
    </ActivityRail>
  );
}

function guardLabel(action: string | undefined): string {
  if (action === 'quarantine') {
    return 'Content quarantined';
  }
  if (action === 'block') {
    return 'Content blocked';
  }
  return action === 'tag' ? 'Content flagged' : 'Content guard';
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
    const event = chunk.event;
    const percent = Math.round((event.score ?? 0) * 100);
    const where = event.tool ?? event.origin ?? event.seam;
    const hint =
      event.skipped === undefined
        ? `${event.label ?? 'flagged'} · ${where} · ${percent}%`
        : `${event.skipped} · ${where}`;
    return (
      <ActivityLine
        key={chunk.key}
        icon={ShieldAlertIcon}
        label={guardLabel(event.action)}
        hint={hint}
      />
    );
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
