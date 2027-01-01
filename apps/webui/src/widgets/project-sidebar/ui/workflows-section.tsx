import type { WorkflowDefinition, WorkflowRun } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCwIcon, WorkflowIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { DESK_QUERY_KEY } from '@/features/desk';
import { useIdeStore } from '@/features/ide';
import type { WorkflowDrillStep } from '@/features/workflows/common';
import {
  EMPTY_WORKFLOW_DRILL_PATH,
  openWorkflowCreateDialog,
  useWorkflowDrillStore,
  useWorkflowRunsWatch,
} from '@/features/workflows/library';
import {
  archiveWorkflow,
  archiveWorkflowRun,
  permanentlyDeleteWorkflow,
  permanentlyDeleteWorkflowRun,
  unarchiveWorkflow,
  unarchiveWorkflowRun,
  workflowRunsQuery,
  workflowsQuery,
} from '@/shared/api/workflows';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { toast } from '@/shared/ui/toast';
import { useArchiveView } from '../model/archive-view.store';
import { useSectionSearchStore } from '../model/section-search.store';
import { useWorkflowsFilter } from '../model/workflows-filter.store';
import {
  isWorkflowDefinitionArchived,
  isWorkflowRunArchived,
} from '../model/workflows-section-view';
import { SectionSearch } from './section-search';
import { SidebarCategory } from './sidebar-category';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroup } from './sidebar-group';
import { SidebarSkeleton } from './sidebar-skeleton';
import {
  WorkflowDeleteConfirmDialog,
  type WorkflowDeleteConfirmState,
} from './workflow-delete-confirm-dialog';
import { SIDEBAR_RUNS_LIMIT, WorkflowRunsSection } from './workflow-runs-section';
import { WorkflowThreadsSection } from './workflow-threads-section';
import { WorkflowsTreeList } from './workflows-tree-list';

export function WorkflowsSection({
  activeWorkflowId,
  activeWorkflowRunId,
  activeThreadId,
  onSelectDone,
}: {
  activeWorkflowId: string | null;
  activeWorkflowRunId: string | null;
  activeThreadId: string | null;
  onSelectDone: () => void;
}) {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const archiveView = useArchiveView('workflows');
  const archivedView = archiveView === 'archived';
  const query = useSectionSearchStore((state) => state.queries.workflows);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const [deleteTarget, setDeleteTarget] = useState<WorkflowDeleteConfirmState | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const workflowsExpanded = useWorkflowsFilter((state) => state.workflowsExpanded);
  const toggleWorkflowsExpanded = useWorkflowsFilter((state) => state.toggleWorkflowsExpanded);
  const activeDrillPath = useWorkflowDrillStore((state) =>
    activeWorkflowId === null
      ? EMPTY_WORKFLOW_DRILL_PATH
      : (state.byWorkflow[activeWorkflowId] ?? EMPTY_WORKFLOW_DRILL_PATH),
  );
  const showArchivedWorkflows = useWorkflowsFilter((state) => state.showArchivedWorkflows);
  const showArchivedRuns = useWorkflowsFilter((state) => state.showArchivedRuns);
  const includeArchivedWorkflows = archivedView || showArchivedWorkflows;
  const includeArchivedRuns = archivedView || showArchivedRuns;
  const definitionsQuery = useQuery({
    ...workflowsQuery(orgId, { includeArchived: includeArchivedWorkflows }),
    enabled: Boolean(orgId),
  });
  const runsQuery = useQuery({
    ...workflowRunsQuery(orgId, {
      limit: SIDEBAR_RUNS_LIMIT,
      ...(includeArchivedRuns ? { includeArchived: true } : {}),
    }),
    enabled: Boolean(orgId),
  });
  useWorkflowRunsWatch(orgId);
  const allRuns = (runsQuery.data ?? []).filter((run) => {
    const archived = isWorkflowRunArchived(run);
    if (archivedView) {
      return archived;
    }
    return showArchivedRuns || !archived;
  });
  const archivedRunDefinitionIds = new Set(
    allRuns.filter((run) => isWorkflowRunArchived(run)).map((run) => run.definitionId),
  );
  const definitions = (definitionsQuery.data ?? []).filter((definition) => {
    const archived = isWorkflowDefinitionArchived(definition);
    if (archivedView) {
      return archived || archivedRunDefinitionIds.has(definition.id);
    }
    return showArchivedWorkflows || !archived;
  });
  const invalidateWorkflowCaches = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['workflows', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['workflow-runs', orgId] }),
      queryClient.invalidateQueries({ queryKey: [DESK_QUERY_KEY, 'threads'] }),
    ]);
  };
  const toggleDefinitionArchive = async (definition: WorkflowDefinition): Promise<void> => {
    const archived = isWorkflowDefinitionArchived(definition);
    try {
      await (archived
        ? unarchiveWorkflow(orgId, definition.id)
        : archiveWorkflow(orgId, definition.id));
      await invalidateWorkflowCaches();
    } catch (error) {
      toast.add({
        title: archived ? 'Could not restore workflow' : 'Could not archive workflow',
        description: error instanceof Error ? error.message : 'Request failed',
        type: 'error',
      });
    }
  };
  const toggleRunArchive = async (run: WorkflowRun): Promise<void> => {
    const archived = isWorkflowRunArchived(run);
    try {
      await (archived ? unarchiveWorkflowRun(orgId, run.id) : archiveWorkflowRun(orgId, run.id));
      await invalidateWorkflowCaches();
    } catch (error) {
      toast.add({
        title: archived ? 'Could not restore workflow run' : 'Could not archive workflow run',
        description: error instanceof Error ? error.message : 'Request failed',
        type: 'error',
      });
    }
  };
  const confirmPermanentDelete = async (): Promise<void> => {
    if (deleteTarget === null) {
      return;
    }
    setDeletePending(true);
    try {
      if (deleteTarget.kind === 'workflow') {
        await permanentlyDeleteWorkflow(orgId, deleteTarget.id);
        useIdeStore.getState().closeByEntity(orgId, 'workflow', deleteTarget.id);
      } else {
        await permanentlyDeleteWorkflowRun(orgId, deleteTarget.id);
      }
      setDeleteTarget(null);
      await invalidateWorkflowCaches();
    } catch (error) {
      toast.add({
        title: 'Could not delete permanently',
        description: error instanceof Error ? error.message : 'Request failed',
        type: 'error',
      });
    } finally {
      setDeletePending(false);
    }
  };
  const openDefinition = (definition: WorkflowDefinition) => {
    useWorkflowDrillStore.getState().reset(definition.id);
    useIdeStore.getState().openWorkflow(orgId, definition.id);
    void navigate(studioPath.workflow(orgId, definition.id));
    onSelectDone();
  };
  const openDrillPath = (definition: WorkflowDefinition, path: readonly WorkflowDrillStep[]) => {
    useWorkflowDrillStore.getState().setDrillPath(definition.id, path);
    useIdeStore.getState().openWorkflow(orgId, definition.id);
    void navigate(studioPath.workflow(orgId, definition.id));
    onSelectDone();
  };
  const openRun = (run: WorkflowRun) => {
    useIdeStore.getState().openWorkflow(orgId, run.definitionId, { runId: run.id });
    void navigate(studioPath.workflowRun(orgId, run.definitionId, run.id));
    onSelectDone();
  };
  const startCreation = () => {
    void openWorkflowCreateDialog(orgId).then((definition) => {
      if (!definition) {
        return;
      }
      useIdeStore.getState().openWorkflow(orgId, definition.id);
      void navigate(studioPath.workflow(orgId, definition.id));
    });
  };
  let definitionsContent: ReactNode;
  if (definitionsQuery.isPending) {
    definitionsContent = <SidebarSkeleton rows={2} />;
  } else if (definitionsQuery.isError) {
    definitionsContent = (
      <SidebarEmpty
        icon={WorkflowIcon}
        title="Failed to load workflows"
        actionLabel={definitionsQuery.isFetching ? 'Retrying…' : 'Try again'}
        actionIcon={RefreshCwIcon}
        actionIconClassName={definitionsQuery.isFetching ? 'animate-spin' : undefined}
        disabled={definitionsQuery.isFetching}
        aria-busy={definitionsQuery.isFetching}
        onAction={() => void definitionsQuery.refetch()}
        testId="workflows-error"
      />
    );
  } else if (definitions.length === 0) {
    definitionsContent = archivedView ? (
      <SidebarEmpty
        title="No archived workflows"
        hint="Archived workflows are kept here."
        icon={WorkflowIcon}
        testId="workflows-archived-empty"
      />
    ) : (
      <SidebarEmpty
        title="No workflows yet"
        hint="Build a graph with agents, scripts and branching."
        icon={WorkflowIcon}
        actionLabel="New workflow"
        onAction={startCreation}
        testId="workflows-empty"
      />
    );
  } else {
    definitionsContent = (
      <WorkflowsTreeList
        definitions={definitions}
        runs={allRuns}
        query={query}
        activeWorkflowId={activeWorkflowId}
        activeDrillPath={activeDrillPath}
        activeRunId={activeWorkflowRunId}
        archivedView={archivedView}
        includeArchived={includeArchivedWorkflows}
        onClear={() => setQuery('workflows', '')}
        onOpen={openDefinition}
        onOpenDrillPath={openDrillPath}
        onToggleArchiveDefinition={(definition) => void toggleDefinitionArchive(definition)}
        onDeleteDefinition={(definition) =>
          setDeleteTarget({ kind: 'workflow', id: definition.id, name: definition.name })
        }
      />
    );
  }
  return (
    <SidebarCategory testId="workflows-section">
      <SectionSearch
        section="workflows"
        value={query}
        onValueChange={(value) => setQuery('workflows', value)}
        label="Search workflows"
        testId="workflows-search"
      />
      <SidebarGroup
        testId="workflows-definitions-section"
        expanded={workflowsExpanded}
        onToggle={toggleWorkflowsExpanded}
        icon={<WorkflowIcon />}
        label="Workflows"
        count={definitions.length}
        toggleTestId="workflows-definitions-toggle"
      >
        {definitionsContent}
      </SidebarGroup>
      <WorkflowRunsSection
        runsQuery={runsQuery}
        allRuns={allRuns}
        query={query}
        activeRunId={activeWorkflowRunId}
        archivedView={archivedView}
        onClearSearch={() => setQuery('workflows', '')}
        onOpenRun={openRun}
        onToggleArchiveRun={(run) => void toggleRunArchive(run)}
        onDeleteRun={(run) =>
          setDeleteTarget({
            kind: 'run',
            id: run.id,
            name: run.definitionName?.trim() || `run ${run.id.slice(0, 8)}`,
          })
        }
      />
      <WorkflowThreadsSection activeThreadId={activeThreadId} onSelectDone={onSelectDone} />
      <WorkflowDeleteConfirmDialog
        target={deleteTarget}
        pending={deletePending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmPermanentDelete()}
      />
    </SidebarCategory>
  );
}
