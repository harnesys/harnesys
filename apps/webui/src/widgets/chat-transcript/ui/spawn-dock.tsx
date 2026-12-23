import type { ThreadActiveRun } from '@harnesys/studio-shared';
import { LockIcon } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Agent, CompactionMarks } from '@/entities/agent';
import { formatDuration, formatTokenCount, type SpawnInfo } from '@/entities/session';
import type { Thread } from '@/entities/thread';
import { cn } from '@/shared/lib/utils';
import { InputGroup, InputGroupAddon } from '@/shared/ui/input-group';
import { Markdown } from '@/shared/ui/markdown';
import { RunAttributionBadge } from '@/shared/ui/run-attribution-badge';
import { type ComposerUsage, ContextRing, ThreadBindingBar } from '@/widgets/chat-composer';
import { useNow } from '../model/use-now';

function SpawnDockTask({ task }: { task: string }) {
  const [expanded, setExpanded] = useState(false);
  const [hiddenLines, setHiddenLines] = useState(0);
  const taskRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = taskRef.current;
    if (!element) {
      return;
    }
    const measure = () => {
      if (expanded) {
        return;
      }
      const overflow = element.scrollHeight - element.clientHeight;
      if (overflow <= 1) {
        setHiddenLines(0);
        return;
      }
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || 20;
      setHiddenLines(Math.max(1, Math.ceil(overflow / lineHeight)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded]);
  const expandable = hiddenLines > 0 || expanded;
  return (
    <div className="border-border/60 border-b px-3.5 py-2" data-testid="spawn-dock-task">
      <div className="text-[11px] text-muted-foreground uppercase tracking-wide">Task</div>
      <div
        ref={taskRef}
        className={cn(
          expanded
            ? 'max-h-[70vh] overflow-y-auto overscroll-contain pr-1'
            : 'max-h-[60px] overflow-hidden',
        )}
        data-testid="spawn-dock-task-text"
      >
        <Markdown text={task} className="px-0 text-[12px] leading-5" />
      </div>
      {expandable ? (
        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          className="mt-1 cursor-pointer text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          data-testid="spawn-dock-task-toggle"
        >
          {expanded
            ? 'Show less'
            : `Show full task (+${hiddenLines} ${hiddenLines === 1 ? 'line' : 'lines'})`}
        </button>
      ) : null}
    </div>
  );
}

export interface SpawnDockProps {
  spawn: SpawnInfo;
  task?: string;
  orgId: string | null;
  parentThread: Thread | null;
  parentAgent: Agent | null;
  activeRun: ThreadActiveRun | null;
  usage: ComposerUsage;
  compaction: CompactionMarks | null;
  contextWindow: number;
  actions?: ReactNode;
}

export function SpawnDock({
  spawn,
  task,
  orgId,
  parentThread,
  parentAgent,
  activeRun,
  usage,
  compaction,
  contextWindow,
  actions,
}: SpawnDockProps) {
  const running = spawn.status === 'running';
  const now = useNow(running ? 1000 : 0);
  const steps =
    spawn.quotaSteps === undefined ? `${spawn.steps}` : `${spawn.steps}/${spawn.quotaSteps}`;
  const tokens =
    spawn.quotaTokens === undefined
      ? formatTokenCount(spawn.tokens)
      : `${formatTokenCount(spawn.tokens)}/${formatTokenCount(spawn.quotaTokens)}`;
  const startedAt = spawn.spawnedAt;
  const endedAt = running ? now : (spawn.lastSeenAt ?? spawn.spawnedAt);
  const duration =
    startedAt === undefined || endedAt === undefined
      ? undefined
      : formatDuration(Math.max(0, endedAt - startedAt));
  return (
    <footer
      className="relative z-10 mx-auto w-full max-w-3xl shrink-0 px-4 pb-3"
      data-testid="spawn-dock"
    >
      <div className="relative">
        <InputGroup className="h-auto overflow-hidden rounded-2xl shadow-black/10 shadow-sm dark:shadow-black/50">
          {task ? <SpawnDockTask key={task} task={task} /> : null}
          <InputGroupAddon align="block-end" className="justify-between gap-2 px-2 pb-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 px-1 font-mono text-[11px] text-muted-foreground">
              <LockIcon className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">Subagent thread · read-only</span>
            </div>
            <div
              className="ml-auto flex shrink-0 items-center gap-0.5"
              data-testid="spawn-dock-info"
            >
              <ContextRing
                last={usage.last}
                run={usage.run}
                thread={usage.thread}
                subagents={usage.subagents}
                stats={usage.stats}
                compaction={compaction}
                window={contextWindow}
              />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 font-mono text-[11px] text-muted-foreground">
                <span className="tabular-nums">{steps} steps</span>
                <span className="tabular-nums">{tokens} tok</span>
                {duration === undefined ? null : <span className="tabular-nums">{duration}</span>}
              </div>
              {actions ? (
                <div className="ml-0.5 flex shrink-0 items-center gap-0.5">{actions}</div>
              ) : null}
            </div>
          </InputGroupAddon>
        </InputGroup>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5 px-1 pt-1.5 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="flex min-w-0 items-center gap-2 text-muted-foreground text-xs"
          data-testid="spawn-dock-binding"
        >
          <ThreadBindingBar
            orgId={orgId}
            thread={parentThread}
            agent={parentAgent}
            disabled
            workspaceOverride={spawn.workspace}
            lockText="Subagent thread is read-only"
          />
        </div>
        {running ? (
          <div className="flex shrink-0 items-center gap-2 px-1">
            <RunAttributionBadge run={activeRun} />
          </div>
        ) : null}
      </div>
    </footer>
  );
}
