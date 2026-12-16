import type { ActorPublic } from '@harnesys/contracts';
import type { IssueRecord } from '@harnesys/studio-shared';
import { SlidersHorizontalIcon } from 'lucide-react';
import { useState } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { useIssueBoardStore, useIssueLabelStore } from '@/entities/issue';
import { useIsMobile } from '@/shared/lib/use-mobile';
import { Button } from '@/shared/ui/button';
import { Sheet, SheetContent } from '@/shared/ui/sheet';
import { sortedStatuses } from '../model/board-columns';
import { buildBoardEventRules } from '../model/board-event-rules';
import { buildIssueGraph } from '../model/issue-graph';
import { BoardDiagramIssueDetail } from './board-diagram-issue-detail';
import { BoardDiagramEventPanel } from './board-diagram-panel';
import { BoardIssueGraph } from './board-issue-graph';

export function BoardDiagram({
  boardId,
  orgId,
  agents,
  actors,
  departments,
  issues,
}: {
  boardId: string;
  orgId: string;
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  issues: IssueRecord[];
}) {
  const board = useIssueBoardStore((state) => state.boardById(boardId));
  const labels = useIssueLabelStore((state) => state.items);
  const isMobile = useIsMobile();
  const [openIssueId, setOpenIssueId] = useState<string | null>(null);
  const [eventsOpen, setEventsOpen] = useState(false);
  if (!board) {
    return <DiagramMessage text="Board data is not available yet." />;
  }
  const statuses = sortedStatuses(board.statuses);
  const graph = buildIssueGraph({ boardId, statuses, issues });
  const eventPanel = (
    <BoardDiagramEventPanel
      orgId={orgId}
      boardId={boardId}
      eventRules={buildBoardEventRules(board.rules)}
      agents={agents}
      actors={actors}
      departments={departments}
      statuses={statuses}
      labels={labels}
      onClose={isMobile ? () => setEventsOpen(false) : undefined}
    />
  );
  return (
    <div className="relative flex min-h-0 flex-1" data-testid="board-diagram">
      <BoardIssueGraph graph={graph} statuses={statuses} onCardOpen={setOpenIssueId} />
      {isMobile ? (
        <>
          <Button
            variant="outline"
            size="sm"
            className="absolute top-3 right-3 z-10 gap-1.5"
            title="Event rules"
            data-testid="board-diagram-event-panel-open"
            onClick={() => setEventsOpen(true)}
          >
            <SlidersHorizontalIcon className="size-3.5" />
            Event rules
          </Button>
          <Sheet open={eventsOpen} onOpenChange={setEventsOpen}>
            <SheetContent
              side="right"
              showCloseButton={false}
              className="gap-0 p-0"
              style={{ width: '100vw', maxWidth: '100vw' }}
            >
              {eventsOpen ? eventPanel : null}
            </SheetContent>
          </Sheet>
        </>
      ) : (
        eventPanel
      )}
      <Sheet
        open={openIssueId !== null}
        onOpenChange={(open) => (open ? null : setOpenIssueId(null))}
      >
        <SheetContent className="gap-0 p-0" data-testid="board-diagram-drilldown">
          {openIssueId === null ? null : (
            <BoardDiagramIssueDetail
              orgId={orgId}
              issueId={openIssueId}
              agents={agents}
              actors={actors}
              departments={departments}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function DiagramMessage({ text }: { text: string }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-center text-muted-foreground text-sm">
      {text}
    </div>
  );
}
