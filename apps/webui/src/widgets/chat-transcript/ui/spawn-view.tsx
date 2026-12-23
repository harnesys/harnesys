import type { SessionEvent } from '@harnesys/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcwIcon, SquareIcon } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import {
  agentColorClass,
  agentCompactionMarks,
  primaryModelIdOf,
  useAgentStore,
} from '@/entities/agent';
import {
  createSpawnFold,
  spawnProcess,
  spawnProcessOwned,
  spawnSettleFromReport,
  spawnSnapshot,
  spawnTaskText,
  splitRuns,
} from '@/entities/session';
import { useThreadStore } from '@/entities/thread';
import { useThreadEvents } from '@/features/desk';
import type { IdeTab } from '@/features/ide';
import { useOpenSpawnTab } from '@/features/ide';
import { cancelRun, getRunSubtree, retryRun } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { providersQuery } from '@/shared/api/providers';
import { useOrgId } from '@/shared/config/location';
import { entityColorDotStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { AppBackground } from '@/shared/ui/app-background';
import { Button } from '@/shared/ui/button';
import {
  MessageScroller,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/shared/ui/message-scroller';
import { useTheme } from '@/shared/ui/theme-provider';
import { toast } from '@/shared/ui/toast';
import { composerUsage, modelContextWindow } from '@/widgets/chat-composer';
import { RetryBanner } from '@/widgets/thread-run-status';
import { agentFallbackName } from '../model/agent-label';
import { runContinuityStates } from '../model/run-continuity';
import { mergeSpawnSubtreeEvents } from '../model/spawn-events';
import { spawnFallback } from '../model/spawn-fallback';
import { useSyncedThread } from '../model/thread-sync';
import { EventStatus } from './event-facts';
import { RunTurn } from './run-turn';
import { SpawnDock } from './spawn-dock';
import { SpawnHeader } from './spawn-header';

const EMPTY_EVENTS: SessionEvent[] = [];

function spawnsOf(events: SessionEvent[]) {
  const fold = createSpawnFold();
  for (const event of events) {
    spawnSettleFromReport(fold, event, undefined);
    const runId = typeof event.runId === 'string' ? event.runId : '';
    if (runId !== '' && fold.spawnIds.has(runId)) {
      spawnProcessOwned(fold, event, runId, undefined);
      continue;
    }
    if (
      event.type === 'agent.spawned' ||
      event.type === 'agent.completed' ||
      event.type === 'agent.failed'
    ) {
      spawnProcess(fold, event, undefined);
    }
  }
  return spawnSnapshot(fold);
}

function usageEventsOf(events: SessionEvent[], spawnId: string): SessionEvent[] {
  return events.filter(
    (event) =>
      !(
        (event.type === 'agent.spawned' ||
          event.type === 'agent.completed' ||
          event.type === 'agent.failed') &&
        event.spawnId === spawnId
      ),
  );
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
  const parentEvents = useThreadEvents(threadId);
  const snapshotEvents = subtreeQuery.data?.events ?? EMPTY_EVENTS;
  const events = useMemo(
    () =>
      parentEvents.length === 0 && snapshotEvents.length === 0
        ? EMPTY_EVENTS
        : mergeSpawnSubtreeEvents(snapshotEvents, parentEvents, spawnId),
    [parentEvents, snapshotEvents, spawnId],
  );
  const spawns = spawnsOf(events);
  const spawn = spawns.find((item) => item.spawnId === spawnId);
  const agent = useAgentStore((state) => (spawn ? state.byId(spawn.agentId) : undefined));
  const thread = useThreadStore((state) => state.byId(threadId));
  const parentAgent = useAgentStore((state) => {
    const parentAgentId = thread?.agentId ?? null;
    return parentAgentId ? state.byId(parentAgentId) : undefined;
  });
  const activeRun = useThreadStore((state) => state.byId(threadId)?.activeRun ?? null);
  const orgId = useOrgId() ?? getActiveOrgId() ?? '';
  const { background } = useTheme();
  const providers =
    useQuery({
      ...providersQuery(orgId),
      enabled: Boolean(orgId),
    }).data ?? [];
  const modelId = primaryModelIdOf(agent?.primaryModel, providers);
  const contextWindow = modelContextWindow(modelId, providers);
  const compaction = agentCompactionMarks(agent ?? null, modelId, providers, contextWindow);
  const usage = composerUsage(usageEventsOf(events, spawnId), contextWindow);
  const spawnedEvent = events.find(
    (
      ev,
    ): ev is SessionEvent & {
      type: 'agent.spawned';
    } => ev.type === 'agent.spawned' && ev.spawnId === spawnId,
  );
  const spawnedTask = spawnedEvent ? spawnTaskText(spawnedEvent.taskInput) : undefined;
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
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="ide-spawn">
      <AppBackground variant={background} />
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        <SpawnHeader
          spawn={spawn}
          agent={agent ?? null}
          task={spawnedTask}
          entries={events.length}
        />
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <div className="absolute inset-0">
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
          </div>
        </div>
        <div className="mx-auto w-full max-w-3xl px-4">
          <RetryBanner threadId={threadId} runId={spawnId} />
        </div>
        <SpawnDock
          spawn={spawn}
          task={spawnedTask}
          orgId={orgId || null}
          parentThread={thread ?? null}
          parentAgent={parentAgent ?? null}
          activeRun={activeRun}
          usage={usage}
          compaction={compaction}
          contextWindow={contextWindow}
          actions={actions}
        />
      </div>
    </div>
  );
}
