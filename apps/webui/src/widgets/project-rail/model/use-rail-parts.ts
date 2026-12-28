import { useShallow } from 'zustand/react/shallow';
import { useIssueStore } from '@/entities/issue';
import { useProjects } from '@/entities/project';
import {
  SIDEBAR_DESK_SLICES,
  useAgentsInProjects,
  useDeskReady,
  useErroredThreads,
  useWaitingThreads,
} from '@/features/desk';
import { useIdeTabs } from '@/features/ide';
import { useStudioLocation } from '@/shared/config/location';
import {
  type SectionParts,
  type SectionPartsContext,
  type SidebarSectionId,
  sectionParts,
} from '@/widgets/project-sidebar';

const noop = () => undefined;

export function useRailParts(
  onSelectDone: () => void = noop,
): (id: SidebarSectionId) => SectionParts {
  const { orgId, focus } = useStudioLocation();
  const projectQuery = useProjects();
  const projectIds = (projectQuery.data ?? []).map((project) => project.id);
  const agentScopeIds = orgId ? [...projectIds, orgId] : projectIds;
  const archivedIssueIds = new Set(
    useIssueStore(
      useShallow((state) =>
        state.items.filter((issue) => issue.archivedAt !== null).map((issue) => issue.id),
      ),
    ),
  );
  const inboxThreads = useWaitingThreads(agentScopeIds).filter(
    (thread) =>
      (thread.archivedAt ?? null) === null &&
      (!thread.issueId || !archivedIssueIds.has(thread.issueId)),
  );
  const errorThreads = useErroredThreads(agentScopeIds).filter(
    (thread) =>
      (thread.archivedAt ?? null) === null &&
      (!thread.issueId || !archivedIssueIds.has(thread.issueId)),
  );
  const agents = useAgentsInProjects(agentScopeIds);
  const deskPending = !useDeskReady(orgId, SIDEBAR_DESK_SLICES);
  const ideTabs = useIdeTabs();
  const activeThreadId = ideTabs.tabs.find((tab) => tab.id === ideTabs.activeId)?.threadId ?? null;
  const context: SectionPartsContext = {
    agents,
    inboxThreads,
    errorThreads,
    projectIds,
    activeThreadId,
    activeBoardId: focus.kind === 'board' ? focus.boardId : null,
    activeDashboardId: focus.kind === 'dashboard' ? focus.dashboardId : null,
    activeFeedId: focus.kind === 'feed' ? focus.feedId : null,
    activeTerminalSessionId: focus.kind === 'terminal' ? focus.sessionId : null,
    activeWorkflowId:
      focus.kind === 'workflow' || focus.kind === 'workflow-run' ? focus.workflowId : null,
    activeWorkflowRunId: focus.kind === 'workflow-run' ? focus.runId : null,
    deskPending,
    onSelectDone,
  };
  return (id) => sectionParts(id, context);
}
