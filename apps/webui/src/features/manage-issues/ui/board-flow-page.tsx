import type { ActorPublic, BoardRule } from '@harnesys/contracts';
import type { BoardStatus, IssueLabelRecord } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { getBoardFlow } from '@/shared/api';
import type { BoardFlowIssue } from '../model/board-flow';
import { BoardFlowCanvas } from './board-flow-diagram';

export function BoardFlowDiagram({
  boardId,
  orgId,
  rules,
  statuses,
  agents,
  actors,
  departments,
  labels,
  issues,
}: {
  boardId: string;
  orgId: string;
  rules: BoardRule[];
  statuses: BoardStatus[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: Department[];
  labels: IssueLabelRecord[];
  issues: BoardFlowIssue[];
}) {
  const flowQuery = useQuery({
    queryKey: ['orgs', orgId, 'boards', boardId, 'flow'],
    queryFn: () => getBoardFlow(orgId, boardId),
  });
  if (flowQuery.data === undefined) {
    if (flowQuery.isPending) {
      return <FlowMessage text="Reading the board flow…" />;
    }
    return (
      <FlowMessage
        text={`The board flow is unavailable: ${
          flowQuery.error instanceof Error ? flowQuery.error.message : 'request failed'
        }`}
      />
    );
  }
  return (
    <BoardFlowCanvas
      boardId={boardId}
      orgId={orgId}
      flow={flowQuery.data}
      rules={rules}
      statuses={statuses}
      agents={agents}
      actors={actors}
      departments={departments}
      labels={labels}
      issues={issues}
      refreshing={flowQuery.isFetching}
      onReload={() => void flowQuery.refetch()}
    />
  );
}

function FlowMessage({ text }: { text: string }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-center text-muted-foreground text-sm">
      {text}
    </div>
  );
}
