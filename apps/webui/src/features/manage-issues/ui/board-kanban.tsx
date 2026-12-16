import type { ActorPublic } from '@harnesys/contracts';
import type { BoardRuleRecord, BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { useState } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { useIsMobile } from '@/shared/lib/use-mobile';
import { Sheet, SheetContent } from '@/shared/ui/sheet';
import { MOBILE_DRAWER_WIDTH } from '@/shared/ui/sidebar-context';
import { sortedStatuses } from '../model/board-columns';
import type { EpicOption } from '../model/issue-hierarchy';
import {
  clampEpicRailWidth,
  EPIC_RAIL_DEFAULT_WIDTH,
  EPIC_RAIL_MAX_WIDTH,
  EPIC_RAIL_MIN_WIDTH,
  type EpicRailSettings,
} from '../model/issue-view.store';
import { BoardColumn } from './board-column';
import { EpicRail } from './epic-rail';
import { PanelResizer } from './roadmap/panel-resizer';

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
  epicRail,
  onEpicRailChange,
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
  epicRail: EpicRailSettings;
  onEpicRailChange: (patch: Partial<EpicRailSettings>) => void;
}) {
  const [draftRailWidth, setDraftRailWidth] = useState<number | null>(null);
  const isMobile = useIsMobile();
  const railWidth = clampEpicRailWidth(draftRailWidth ?? epicRail.width);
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
  const rail = (
    <EpicRail
      epics={epics}
      selectedId={selectedEpicId}
      onSelect={(id) => {
        onSelect(id);
        if (isMobile) {
          onEpicRailChange({ open: false });
        }
      }}
      onCreateChild={onCreateChild}
      archived={archived}
      width={isMobile ? undefined : railWidth}
      onCollapse={() => onEpicRailChange({ open: false })}
    />
  );
  if (isMobile) {
    return (
      <div className="flex min-h-0 flex-1">
        {columnList}
        <Sheet open={epicRail.open} onOpenChange={(open) => onEpicRailChange({ open })}>
          <SheetContent
            side="left"
            showCloseButton={false}
            className="gap-0 p-0"
            style={{ width: MOBILE_DRAWER_WIDTH, maxWidth: '85vw' }}
          >
            {epicRail.open ? rail : null}
          </SheetContent>
        </Sheet>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1">
      {epicRail.open ? (
        <>
          {rail}
          <PanelResizer
            width={railWidth}
            min={EPIC_RAIL_MIN_WIDTH}
            max={EPIC_RAIL_MAX_WIDTH}
            defaultValue={EPIC_RAIL_DEFAULT_WIDTH}
            onChange={setDraftRailWidth}
            onCommit={(width) => {
              setDraftRailWidth(null);
              onEpicRailChange({ width });
            }}
            label="Resize epics"
            testId="epic-rail-resizer"
          />
        </>
      ) : null}
      {columnList}
    </div>
  );
}
