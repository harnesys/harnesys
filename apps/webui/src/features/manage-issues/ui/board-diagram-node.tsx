import type { ActorPublic } from '@harnesys/contracts';
import { GaugeIcon, TriangleAlertIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { cn } from '@/shared/lib/utils';
import type { BoardGraphNode } from '../model/board-graph';
import type { NodeStuckCounts } from '../model/issue-reasons';
import { RuleAssignList } from './board-rule-assign-list';

function nodeModeLabel(executable: boolean, dispatches: boolean): string {
  if (!executable) {
    return 'Manual';
  }
  return dispatches ? 'Runs an agent' : 'Started, no dispatch rule';
}

export function BoardDiagramNode({
  node,
  agents,
  actors,
  departments,
  badges,
  onOpen,
}: {
  node: BoardGraphNode;
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  badges?: ReactNode;
  onOpen?: () => void;
}) {
  const executable = node.kind === 'executable';
  const dispatches = node.dispatchRules.length > 0;
  const mode = nodeModeLabel(executable, dispatches);
  return (
    <button
      type="button"
      aria-label={`${node.status.label}, ${node.issueCount} issues, ${mode.toLowerCase()}. Show cards.`}
      className={cn(
        'flex w-44 shrink-0 cursor-pointer flex-col gap-1.5 rounded-xl border bg-sidebar/25 px-3 py-2.5 text-left hover:ring-1 hover:ring-foreground/20',
        executable ? 'border-primary/30 bg-primary/5' : '',
      )}
      data-testid={`board-diagram-node-${node.status.key}`}
      onClick={onOpen}
    >
      <div className="flex min-w-0 items-center gap-2 font-medium text-foreground text-xs uppercase tracking-wider">
        <span
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: node.status.color ?? '#94a3b8' }}
        />
        <span className="min-w-0 truncate">{node.status.label}</span>
        <span className="ml-auto shrink-0 rounded bg-muted px-1.5 py-0 font-mono text-[10px] text-muted-foreground">
          {node.issueCount}
        </span>
      </div>
      <div className="flex items-center gap-1 text-[10px] text-muted-foreground/70">
        {dispatches ? (
          <>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-primary/60" />
            {mode}
          </>
        ) : (
          <>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-muted-foreground/40" />
            {mode}
          </>
        )}
      </div>
      {dispatches ? (
        <RuleAssignList
          rules={node.dispatchRules}
          agents={agents}
          actors={actors}
          departments={departments}
          limit={3}
        />
      ) : null}
      {badges}
    </button>
  );
}

export function NodeStuckBadges({ counts }: { counts: NodeStuckCounts }) {
  if (counts.stuck === 0 && counts.capReached === 0) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {counts.stuck > 0 ? (
        <span
          className="flex items-center gap-1 rounded bg-status-warn/10 px-1.5 py-0 text-[10px] text-status-warn"
          title={`${counts.stuck} stuck card${counts.stuck === 1 ? '' : 's'} in this status`}
          data-testid="board-diagram-node-stuck"
        >
          <TriangleAlertIcon aria-hidden="true" className="size-3 shrink-0" />
          {counts.stuck} stuck
        </span>
      ) : null}
      {counts.capReached > 0 ? (
        <span
          className="flex items-center gap-1 rounded bg-destructive/10 px-1.5 py-0 text-[10px] text-destructive"
          title={`${counts.capReached} card${counts.capReached === 1 ? '' : 's'} at the run cap`}
          data-testid="board-diagram-node-cap"
        >
          <GaugeIcon aria-hidden="true" className="size-3 shrink-0" />
          {counts.capReached} cap
        </span>
      ) : null}
    </div>
  );
}
