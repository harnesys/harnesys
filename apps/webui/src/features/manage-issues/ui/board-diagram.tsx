import type { ActorPublic } from '@harnesys/contracts';
import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { useState } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { useIssueLabelStore, useIssueStore } from '@/entities/issue';
import { Sheet, SheetContent } from '@/shared/ui/sheet';
import type { BoardGraphEdge } from '../model/board-graph';
import { nodeStuckCounts } from '../model/issue-reasons';
import { useBoardGraph } from '../model/use-board-graph';
import { BoardDiagramCardList } from './board-diagram-card-list';
import { BoardDiagramFlow } from './board-diagram-flow';
import { BoardDiagramIssueDetail } from './board-diagram-issue-detail';
import { BoardDiagramEventPanel } from './board-diagram-panel';
import { BoardDiagramRuleDetail } from './board-diagram-rule-detail';
import type { RuleContext } from './board-diagram-rule-info';

type DiagramSelection =
  | { kind: 'node'; statusKey: string }
  | { kind: 'edge'; edge: BoardGraphEdge }
  | { kind: 'card'; issueId: string };

export function BoardDiagram({
  boardId,
  orgId,
  agents,
  actors,
  departments,
}: {
  boardId: string;
  orgId: string;
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
}) {
  const graph = useBoardGraph(boardId);
  const labels = useIssueLabelStore((state) => state.items);
  const issues = useIssueStore((state) => state.items);
  const [selection, setSelection] = useState<DiagramSelection | null>(null);
  if (!graph) {
    return <DiagramMessage text="Board data is not available yet." />;
  }
  if (graph.nodes.length === 0) {
    return (
      <DiagramMessage text="This board has no statuses yet. Add statuses in board settings to see the diagram." />
    );
  }
  const statuses = graph.nodes.map((node) => node.status);
  const context: RuleContext = { agents, actors, departments, statuses, labels };
  const stuckByStatus = new Map(
    graph.nodes.map((node) => [
      node.status.key,
      nodeStuckCounts(issues.filter((issue) => issue.statusKey === node.status.key)),
    ]),
  );
  const dispatchRuleCount = graph.nodes.reduce(
    (total, node) => total + node.dispatchRules.length,
    0,
  );
  const closeSheet = () => setSelection(null);
  return (
    <div className="flex min-h-0 flex-1" data-testid="board-diagram">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <BoardDiagramFlow
          graph={graph}
          context={context}
          stuckByStatus={stuckByStatus}
          onNodeOpen={(statusKey) => setSelection({ kind: 'node', statusKey })}
          onEdgeOpen={(edge) => setSelection({ kind: 'edge', edge })}
        />
        {graph.edges.length === 0 ? (
          <p className="border-t px-4 py-2 text-muted-foreground text-xs">
            {dispatchRuleCount > 0
              ? 'No automatic status transitions: these rules dispatch the agent for a status, and the executor moves the card when its run settles.'
              : 'No rules on this board yet — statuses are switched manually. Add rules in board settings to automate dispatch and transitions.'}
          </p>
        ) : null}
      </div>
      <BoardDiagramEventPanel
        orgId={orgId}
        boardId={boardId}
        eventRules={graph.eventRules}
        agents={agents}
        actors={actors}
        departments={departments}
        statuses={statuses}
        labels={labels}
      />
      <Sheet open={selection !== null} onOpenChange={(open) => (open ? null : closeSheet())}>
        <SheetContent className="gap-0 p-0" data-testid="board-diagram-drilldown">
          {selection?.kind === 'node' ? (
            <NodeSelection
              boardId={boardId}
              statusKey={selection.statusKey}
              statuses={statuses}
              issues={issues}
              onOpenCard={(issueId) => setSelection({ kind: 'card', issueId })}
            />
          ) : null}
          {selection?.kind === 'edge' ? (
            <BoardDiagramRuleDetail edge={selection.edge} context={context} />
          ) : null}
          {selection?.kind === 'card' ? (
            <BoardDiagramIssueDetail orgId={orgId} issueId={selection.issueId} />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function NodeSelection({
  boardId,
  statusKey,
  statuses,
  issues,
  onOpenCard,
}: {
  boardId: string;
  statusKey: string;
  statuses: BoardStatus[];
  issues: IssueRecord[];
  onOpenCard: (issueId: string) => void;
}) {
  const status = statuses.find((item) => item.key === statusKey);
  if (!status) {
    return (
      <div className="flex flex-1 items-center justify-center p-4 text-muted-foreground text-sm">
        This status no longer exists on the board.
      </div>
    );
  }
  return (
    <BoardDiagramCardList
      status={status}
      issues={issues.filter((issue) => issue.boardId === boardId && issue.statusKey === statusKey)}
      onOpenCard={onOpenCard}
    />
  );
}

function DiagramMessage({ text }: { text: string }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-center text-muted-foreground text-sm">
      {text}
    </div>
  );
}
