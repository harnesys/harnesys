import { ChevronRightIcon, ChevronUpIcon, SquareIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AgentRefAvatar, useAgentStore } from '@/entities/agent';
import { formatDuration, type SpawnInfo, useFeedSpawns } from '@/entities/session';
import { useOpenSpawnTab, useOpenThreadTab } from '@/features/ide';
import { ApiError, cancelRun, stopDelegateThread } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { InputGroupAddon } from '@/shared/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { StatusDot } from '@/shared/ui/status-dot';
import { toast } from '@/shared/ui/toast';

function BackgroundAgentRow({
  spawn,
  now,
  stopping,
  onStop,
  onOpen,
}: {
  spawn: SpawnInfo;
  now: number;
  stopping: boolean;
  onStop: (spawn: SpawnInfo) => void;
  onOpen: (spawn: SpawnInfo) => void;
}) {
  const agent = useAgentStore((state) => state.byId(spawn.agentId));
  const name = spawn.agentName ?? agent?.name ?? spawn.agentId.slice(0, 8);
  const startedAt = spawn.spawnedAt ?? spawn.lastSeenAt;
  const detail =
    spawn.lastActivity ||
    (spawn.delegated === true
      ? (spawn.taskText ?? 'delegated child thread')
      : `${spawn.steps} steps`);
  return (
    <div className="group flex items-center gap-0.5 rounded-lg pr-1 transition-colors hover:bg-accent/60">
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left outline-none focus-visible:bg-accent/60"
        title="Open subagent thread"
        onClick={() => onOpen(spawn)}
      >
        <AgentRefAvatar
          agentId={spawn.agentId}
          name={name}
          color={agent?.color}
          size="md"
          state="running"
          animated
          className="ring-1 ring-border/60"
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            <span className="truncate font-medium text-xs leading-4">{name}</span>
            {startedAt !== undefined ? (
              <span className="shrink-0 text-[11px] text-muted-foreground/80 tabular-nums">
                {formatDuration(Math.max(0, now - startedAt))}
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground">
            {detail}
          </span>
        </span>
      </button>
      <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-muted-foreground" />
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        disabled={stopping}
        className="shrink-0 text-muted-foreground/70 hover:bg-destructive/10 hover:text-destructive"
        title="Stop subagent"
        aria-label={`Stop ${name}`}
        data-testid="background-agents-stop"
        onClick={() => onStop(spawn)}
      >
        <SquareIcon />
      </Button>
    </div>
  );
}

export function BackgroundAgentsStrip({
  threadId,
  projectId,
  parentAgentId,
}: {
  threadId: string | null;
  projectId: string;
  parentAgentId: string;
}) {
  const [stoppedAt, setStoppedAt] = useState<Record<string, number | null>>({});
  const [open, setOpen] = useState(false);
  const running = useFeedSpawns(threadId).filter((spawn) => {
    if (spawn.status !== 'running') {
      return false;
    }
    const marker = spawn.spawnedAt ?? null;
    return !(spawn.spawnId in stoppedAt) || stoppedAt[spawn.spawnId] !== marker;
  });
  const agents = useAgentStore((state) => state.items);
  const openSpawnTab = useOpenSpawnTab();
  const openThreadTab = useOpenThreadTab();
  const [now, setNow] = useState(() => Date.now());
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  useEffect(() => {
    if (running.length === 0) {
      setOpen(false);
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running.length]);
  if (!threadId || running.length === 0) {
    return null;
  }
  const activeThreadId = threadId;
  const nameOf = (spawn: SpawnInfo): string =>
    spawn.agentName ??
    agents.find((agent) => agent.id === spawn.agentId)?.name ??
    spawn.agentId.slice(0, 8);
  const names = running.map(nameOf);
  const stop = (spawn: SpawnInfo): void => {
    setStoppingId(spawn.spawnId);
    const marker = spawn.spawnedAt ?? null;
    const markStopped = () => setStoppedAt((current) => ({ ...current, [spawn.spawnId]: marker }));
    const request =
      spawn.delegated === true
        ? stopDelegateThread(activeThreadId, spawn.spawnId)
        : cancelRun(activeThreadId, spawn.spawnId);
    request
      .then(markStopped)
      .catch((error) => {
        if (error instanceof ApiError && error.message.includes('has no active run to stop')) {
          markStopped();
          return;
        }
        toast.add({
          title: 'Stop failed',
          description: error instanceof Error ? error.message : 'Could not stop the subagent',
          type: 'error',
        });
      })
      .finally(() => setStoppingId(null));
  };
  const openAgent = (spawn: SpawnInfo): void => {
    setOpen(false);
    if (spawn.delegated === true) {
      openThreadTab(projectId, spawn.agentId, spawn.spawnId);
      return;
    }
    openSpawnTab(projectId, parentAgentId, activeThreadId, spawn.spawnId, spawn.agentId);
  };
  return (
    <InputGroupAddon
      align="block-start"
      className="w-full border-border/50 border-b px-1.5 pt-1.5 pb-1 text-xs"
      data-testid="background-agents-strip"
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-0.5 text-left hover:bg-accent/60"
            />
          }
        >
          <StatusDot tone="live" className="size-1.5" />
          <span className="shrink-0 font-medium text-foreground">
            {running.length} active {running.length === 1 ? 'subagent' : 'subagents'}
          </span>
          <span className="min-w-0 truncate text-muted-foreground">{names.join(', ')}</span>
          <ChevronUpIcon className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          className="w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden p-0 shadow-lg"
        >
          <div className="sticky top-0 z-10 flex items-center justify-between border-border/50 border-b bg-popover px-3 py-2">
            <span className="flex items-center gap-1.5 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
              <StatusDot tone="live" className="size-1.5" />
              Active subagents
            </span>
            <span className="rounded-full bg-muted px-1.5 py-0.5 font-medium text-[10px] text-muted-foreground tabular-nums">
              {running.length}
            </span>
          </div>
          <div className="max-h-[min(24rem,var(--available-height))] space-y-0.5 overflow-y-auto p-1.5">
            {running.map((spawn) => (
              <BackgroundAgentRow
                key={spawn.spawnId}
                spawn={spawn}
                now={now}
                stopping={stoppingId === spawn.spawnId}
                onStop={stop}
                onOpen={openAgent}
              />
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </InputGroupAddon>
  );
}
