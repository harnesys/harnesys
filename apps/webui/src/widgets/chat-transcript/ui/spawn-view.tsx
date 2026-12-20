import type { SessionEvent } from '@harnesys/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcwIcon, SquareIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { agentColorClass, useAgentStore } from '@/entities/agent';
import {
  createSpawnFold,
  type SpawnStatus,
  spawnProcess,
  spawnSnapshot,
  spawnTaskText,
  splitRuns,
} from '@/entities/session';
import { useThreadStore } from '@/entities/thread';
import { useThreadEvents } from '@/features/desk';
import type { IdeTab } from '@/features/ide';
import { useOpenSpawnTab } from '@/features/ide';
import { cancelRun, getRunSubtree, retryRun } from '@/shared/api';
import { entityColorDotStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  MessageScroller,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/shared/ui/message-scroller';
import { RunAttributionBadge } from '@/shared/ui/run-attribution-badge';
import { StatusDot } from '@/shared/ui/status-dot';
import { toast } from '@/shared/ui/toast';
import { SpawnLocationChip } from '@/widgets/chat-composer';
import { ThreadDock } from '@/widgets/thread-dock';
import { RetryBanner } from '@/widgets/thread-run-status';
import { agentFallbackName } from '../model/agent-label';
import { runContinuityStates } from '../model/run-continuity';
import { spawnFallback } from '../model/spawn-fallback';
import { useSyncedThread } from '../model/thread-sync';
import { EventStatus } from './event-facts';
import { RunTurn } from './run-turn';

const DOT_TONE: Record<SpawnStatus, 'live' | 'idle' | 'danger'> = {
  running: 'live',
  done: 'idle',
  failed: 'danger',
};
const STATUS_LABEL: Record<SpawnStatus, string> = {
  running: 'running',
  done: 'done',
  failed: 'failed',
};
const TASK_COLLAPSE_AT = 500;
const EMPTY_EVENTS: SessionEvent[] = [];

function spawnsOf(events: SessionEvent[]) {
  const fold = createSpawnFold();
  for (const event of events) {
    spawnProcess(fold, event, undefined);
  }
  return spawnSnapshot(fold);
}

interface SpawnFallbackPanelProps {
  agentId: string;
  agentName?: string;
  agentColor: string | null;
  status?: string;
  taskText?: string;
  body?: string;
}

function SpawnFallbackPanel({
  agentId,
  agentName,
  agentColor,
  status,
  taskText,
  body,
}: SpawnFallbackPanelProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-spawn-fallback">
      <div className="shrink-0 border-border/60 border-b px-3 py-2">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-2">
          <span
            aria-hidden
            className={cn('size-2 shrink-0 rounded-full', agentColorClass(agentColor))}
            style={entityColorDotStyle(agentColor)}
          />
          <span className="truncate font-medium text-[12px]" title={agentId}>
            {agentName ?? agentFallbackName(agentId)}
          </span>
          <EventStatus status={status || 'did not start'} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-8">
          {taskText ? (
            <div data-testid="ide-spawn-fallback-task">
              <div className="text-[11px] text-muted-foreground uppercase tracking-wide">Task</div>
              <div className="whitespace-pre-wrap text-[12px] text-foreground leading-5">
                {taskText}
              </div>
            </div>
          ) : null}
          {body ? (
            <div data-testid="ide-spawn-fallback-report">
              <div className="text-[11px] text-muted-foreground uppercase tracking-wide">
                Report
              </div>
              <div className="whitespace-pre-wrap text-[length:var(--chat-font-size)] text-foreground leading-6">
                {body}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SpawnMissingView({
  pending,
  events,
  spawnId,
}: {
  pending: boolean;
  events: SessionEvent[];
  spawnId: string;
}) {
  const fallback = pending ? null : spawnFallback(events, spawnId);
  const agent = useAgentStore((state) =>
    fallback ? state.byId(fallback.event.agentId) : undefined,
  );
  if (!fallback?.report) {
    return (
      <div
        className="flex flex-1 items-center justify-center text-muted-foreground text-sm"
        data-testid="ide-spawn-loading"
      >
        {pending ? 'Loading…' : 'Spawn not found'}
      </div>
    );
  }
  return (
    <SpawnFallbackPanel
      agentId={fallback.event.agentId}
      agentName={agent?.name}
      agentColor={agent?.color ?? null}
      status={fallback.report?.status}
      taskText={fallback.taskText}
      body={fallback.report?.body}
    />
  );
}

export function SpawnView({
  tab,
  threadId,
  spawnId,
}: {
  tab: IdeTab;
  threadId: string;
  spawnId: string;
}) {
  const subtreeQuery = useQuery({
    queryKey: ['run-subtree', threadId, spawnId],
    queryFn: () => getRunSubtree(threadId, spawnId),
  });
  useSyncedThread(threadId);
  const openSpawnTab = useOpenSpawnTab();
  const events = subtreeQuery.data?.events ?? EMPTY_EVENTS;
  const spawns = spawnsOf(events);
  const spawn = spawns.find((item) => item.spawnId === spawnId);
  const parentEvents = useThreadEvents(threadId);
  const agent = useAgentStore((state) => (spawn ? state.byId(spawn.agentId) : undefined));
  const thread = useThreadStore((state) => state.byId(threadId));
  const activeRun = useThreadStore((state) => state.byId(threadId)?.activeRun ?? null);
  const spawnedEvent = events.find(
    (
      ev,
    ): ev is SessionEvent & {
      type: 'agent.spawned';
    } => ev.type === 'agent.spawned' && ev.spawnId === spawnId,
  );
  const spawnedTask = spawnedEvent ? spawnTaskText(spawnedEvent.taskInput) : undefined;
  const [taskExpanded, setTaskExpanded] = useState(false);
  const taskCollapsed =
    spawnedTask !== undefined && Array.from(spawnedTask).length > TASK_COLLAPSE_AT && !taskExpanded;
  const running = spawn?.status === 'running';
  const failed = spawn?.status === 'failed';
  const queryClient = useQueryClient();
  const [stopping, setStopping] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const onStop = () => {
    setStopping(true);
    cancelRun(threadId, spawnId)
      .then(() => queryClient.invalidateQueries({ queryKey: ['run-subtree', threadId, spawnId] }))
      .catch((error) => {
        toast.add({
          title: 'Stop failed',
          description: error instanceof Error ? error.message : 'Could not stop the subagent',
          type: 'error',
        });
      })
      .finally(() => setStopping(false));
  };
  const onRetry = () => {
    setRetrying(true);
    retryRun(threadId, spawnId)
      .then(() => queryClient.invalidateQueries({ queryKey: ['run-subtree', threadId, spawnId] }))
      .catch((error) => {
        toast.add({
          title: 'Retry failed',
          description: error instanceof Error ? error.message : 'Could not retry the subagent',
          type: 'error',
        });
      })
      .finally(() => setRetrying(false));
  };
  if (!spawn) {
    return (
      <SpawnMissingView pending={subtreeQuery.isPending} events={parentEvents} spawnId={spawnId} />
    );
  }
  const onOpenSpawn = (sid: string, spawnAgentId?: string) => {
    openSpawnTab(
      tab.projectId,
      thread?.agentId ?? tab.agentId ?? null,
      threadId,
      sid,
      spawnAgentId ?? spawns.find((item) => item.spawnId === sid)?.agentId,
    );
  };
  const timelineEvents = events.filter(
    (ev) => !(ev.type === 'agent.spawned' && ev.spawnId === spawnId),
  );
  const runs = splitRuns(timelineEvents);
  const continuity = runContinuityStates(runs);
  let actions: ReactNode = null;
  if (running) {
    actions = (
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={stopping}
        className="shrink-0 gap-1.5 text-muted-foreground hover:text-destructive"
        onClick={onStop}
        data-testid="ide-spawn-stop"
      >
        <SquareIcon className="size-3 fill-current" />
        Stop
      </Button>
    );
  } else if (failed) {
    actions = (
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={retrying}
        className="shrink-0 gap-1.5 text-muted-foreground hover:text-foreground"
        onClick={onRetry}
        data-testid="ide-spawn-retry"
      >
        <RotateCcwIcon className="size-3" />
        {retrying ? 'Retrying…' : 'Retry'}
      </Button>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-spawn">
      {spawnedTask ? (
        <div className="shrink-0 border-border/60 border-b px-3 py-2" data-testid="ide-spawn-task">
          <div className="mx-auto w-full max-w-3xl">
            <div className="text-[11px] text-muted-foreground uppercase tracking-wide">Task</div>
            <div className="whitespace-pre-wrap text-[12px] text-foreground leading-5">
              {taskCollapsed
                ? Array.from(spawnedTask).slice(0, TASK_COLLAPSE_AT).join('')
                : spawnedTask}
            </div>
            {Array.from(spawnedTask).length > TASK_COLLAPSE_AT ? (
              <button
                type="button"
                onClick={() => setTaskExpanded((open) => !open)}
                className="mt-1 cursor-pointer text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                {taskExpanded ? 'Show less' : 'Show full task'}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      <MessageScrollerProvider autoScroll>
        <MessageScroller className="min-h-0 flex-1">
          <MessageScrollerViewport>
            <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-5 px-4 py-8 text-[length:var(--chat-font-size)]">
              {runs.map((run, index) => {
                const state = continuity[index];
                const mergeGap = Boolean(state?.continuesFromPrevious) && index > 0;
                return (
                  <MessageScrollerItem
                    key={run.key}
                    messageId={run.key}
                    className={mergeGap ? '-mt-2' : undefined}
                  >
                    <RunTurn
                      run={run}
                      runId={run.runId ?? spawnId}
                      streaming={Boolean(running) && index === runs.length - 1}
                      threadId={threadId}
                      onOpenSpawn={onOpenSpawn}
                      readOnly
                      continued={state?.continuesFromPrevious}
                      showMessageActions={state?.showMessageActions}
                    />
                  </MessageScrollerItem>
                );
              })}
            </MessageScrollerContent>
          </MessageScrollerViewport>
        </MessageScroller>
      </MessageScrollerProvider>
      <div className="mx-auto w-full max-w-3xl px-4">
        <RetryBanner threadId={threadId} runId={spawnId} />
      </div>
      <ThreadDock
        identity={{
          icon: <StatusDot tone={DOT_TONE[spawn.status]} className="size-2" />,
          title: (
            <span className="inline-flex items-center gap-1.5" title={spawn.agentId}>
              <span
                aria-hidden
                className={cn(
                  'size-2 shrink-0 rounded-full',
                  agentColorClass(agent?.color ?? null),
                )}
                style={entityColorDotStyle(agent?.color ?? null)}
              />
              {agent?.name ?? agentFallbackName(spawn.agentId)}
            </span>
          ),
          meta: (
            <>
              <span className="truncate">{STATUS_LABEL[spawn.status]}</span>
              <SpawnLocationChip threadId={threadId} workspace={spawn.workspace} />
              {running ? <RunAttributionBadge run={activeRun} /> : null}
            </>
          ),
          actions,
        }}
      />
    </div>
  );
}
