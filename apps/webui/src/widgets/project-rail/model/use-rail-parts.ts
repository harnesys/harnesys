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

export function useRailParts(): (id: SidebarSectionId) => SectionParts {
  const { orgId, focus } = useStudioLocation();
  const projectQuery = useProjects();
  const projectIds = (projectQuery.data ?? []).map((project) => project.id);
  const agentScopeIds = orgId ? [...projectIds, orgId] : projectIds;
  const inboxThreads = useWaitingThreads(agentScopeIds);
  const errorThreads = useErroredThreads(agentScopeIds);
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
    activeTerminalSessionId: focus.kind === 'terminal' ? focus.sessionId : null,
    activeWorkflowId:
      focus.kind === 'workflow' || focus.kind === 'workflow-run' ? focus.workflowId : null,
    deskPending,
    onSelectDone: noop,
  };
  return (id) => sectionParts(id, context);
}
