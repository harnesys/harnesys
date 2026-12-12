import type { ActorPublic } from '@harnesys/contracts';
import type { BoardRuleRecord, BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { sortedStatuses } from '../model/board-columns';
import type { EpicOption } from '../model/issue-hierarchy';
import { BoardColumn } from './board-column';
import { EpicRail } from './epic-rail';

export function BoardKanban({
  boardId,
  issues,
  statuses,
  rules,
  agents,
  actors,
  departments,
  orgId,
  hiddenStatuses,
  epics,
  selectedEpicId,
  onSelect,
  onCreateChild,
  archived,
  scopedParentId,
}: {
  boardId: string;
  issues: IssueRecord[];
  statuses: BoardStatus[];
  rules: BoardRuleRecord[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  orgId: string;
  hiddenStatuses: string[];
  epics: EpicOption[];
  selectedEpicId: string | null;
  onSelect: (id: string | null) => void;
  onCreateChild: (epic: EpicOption) => void;
  archived: boolean;
  scopedParentId: string | null;
}) {
  const columns = sortedStatuses(statuses).filter((status) => !hiddenStatuses.includes(status.key));
  const columnList = (
    <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto p-3">
      {columns.map((status) => (
        <BoardColumn
          key={status.key}
          boardId={boardId}
          status={status}
          issues={issues.filter((issue) => issue.statusKey === status.key)}
          rules={rules}
          statuses={statuses}
          agents={agents}
          actors={actors}
          departments={departments}
          orgId={orgId}
          archived={archived}
          scopedParentId={scopedParentId}
        />
      ))}
    </div>
  );
  if (epics.length === 0) {
    return columnList;
  }
  return (
    <div className="flex min-h-0 flex-1">
      <EpicRail
        epics={epics}
        selectedId={selectedEpicId}
        onSelect={onSelect}
        onCreateChild={onCreateChild}
        archived={archived}
      />
      {columnList}
    </div>
  );
}
