import type { WorkflowDefinition } from '@harnesys/contracts';
import { PlusIcon, UploadIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useIdeStore } from '@/features/ide';
import { openWorkflowCreateDialog, openWorkflowImportDialog } from '@/features/workflows/library';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { useArchiveView } from '../model/archive-view.store';
import { useWorkflowsFilter } from '../model/workflows-filter.store';
import { SidebarMenu, type SidebarMenuSection } from './sidebar-menu';

export function WorkflowsSectionActions() {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const archivedView = useArchiveView('workflows') === 'archived';
  const showArchivedWorkflows = useWorkflowsFilter((state) => state.showArchivedWorkflows);
  const showArchivedRuns = useWorkflowsFilter((state) => state.showArchivedRuns);
  const showArchivedThreads = useWorkflowsFilter((state) => state.showArchivedThreads);
  const toggleShowArchivedWorkflows = useWorkflowsFilter(
    (state) => state.toggleShowArchivedWorkflows,
  );
  const toggleShowArchivedRuns = useWorkflowsFilter((state) => state.toggleShowArchivedRuns);
  const toggleShowArchivedThreads = useWorkflowsFilter((state) => state.toggleShowArchivedThreads);
  const openCreated = (definition: WorkflowDefinition | null) => {
    if (!definition) {
      return;
    }
    useIdeStore.getState().openWorkflow(orgId, definition.id);
    void navigate(studioPath.workflow(orgId, definition.id));
  };
  const sections: SidebarMenuSection[] = [];
  if (!archivedView) {
    sections.push({
      id: 'archived',
      label: 'Show archived',
      items: [
        {
          kind: 'switch',
          id: 'workflows',
          label: 'Workflows',
          testId: 'workflows-show-archived-workflows',
          checked: showArchivedWorkflows,
          onCheckedChange: () => toggleShowArchivedWorkflows(),
        },
        {
          kind: 'switch',
          id: 'runs',
          label: 'Runs',
          testId: 'workflows-show-archived-runs',
          checked: showArchivedRuns,
          onCheckedChange: () => toggleShowArchivedRuns(),
        },
        {
          kind: 'switch',
          id: 'threads',
          label: 'Threads',
          testId: 'workflows-show-archived-threads',
          checked: showArchivedThreads,
          onCheckedChange: () => toggleShowArchivedThreads(),
        },
      ],
    });
  }
  sections.push({
    id: 'actions',
    label: 'Actions',
    items: [
      {
        kind: 'action',
        id: 'new-workflow',
        label: 'New workflow',
        icon: PlusIcon,
        testId: 'workflows-create',
        onClick: () => {
          void openWorkflowCreateDialog(orgId).then(openCreated);
        },
      },
      {
        kind: 'action',
        id: 'import-workflow',
        label: 'Import workflow',
        icon: UploadIcon,
        testId: 'workflows-import',
        onClick: () => {
          void openWorkflowImportDialog(orgId).then(openCreated);
        },
      },
    ],
  });
  return (
    <SidebarMenu
      config={{
        trigger: { label: 'Workflows actions', testId: 'workflows-section-menu' },
        search: 'workflows',
        createAction: {
          label: 'New workflow',
          testId: 'workflows-header-create',
          onClick: () => {
            void openWorkflowCreateDialog(orgId).then(openCreated);
          },
        },
        sections,
      }}
    />
  );
}
