import type { WorkflowDefinition, WorkflowRun } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LibraryIcon, PlusIcon, RefreshCwIcon, UploadIcon, WorkflowIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { DESK_QUERY_KEY } from '@/features/desk';
import { useIdeStore } from '@/features/ide';
import {
  openWorkflowCreateDialog,
  openWorkflowImportDialog,
  useWorkflowRunsWatch,
} from '@/features/workflows/library';
import {
  archiveWorkflow,
  archiveWorkflowRun,
  unarchiveWorkflow,
  unarchiveWorkflowRun,
  workflowRunsQuery,
  workflowsQuery,
} from '@/shared/api/workflows';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';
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
import { SidebarMenu, type SidebarMenuSection } from './sidebar-menu';
import { SidebarSkeleton } from './sidebar-skeleton';
import { WorkflowThreadsSection } from './workflow-threads-section';
import { WorkflowsTreeList } from './workflows-tree-list';

const SIDEBAR_RUNS_LIMIT = 100;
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
  const workflowsExpanded = useWorkflowsFilter((state) => state.workflowsExpanded);
  const toggleWorkflowsExpanded = useWorkflowsFilter((state) => state.toggleWorkflowsExpanded);
  const showArchivedWorkflows = useWorkflowsFilter((state) => state.showArchivedWorkflows);
  const showArchivedRuns = useWorkflowsFilter((state) => state.showArchivedRuns);
  const includeArchivedWorkflows = archivedView || showArchivedWorkflows;
  const includeArchivedRuns = archivedView || showArchivedRuns;
  const definitionsQuery = useQuery({
    ...workflowsQuery(orgId, { includeArchived: includeArchivedWorkflows }),
    enabled: Boolean(orgId) && workflowsExpanded,
  });
  const runsQuery = useQuery({
    ...workflowRunsQuery(orgId, {
      limit: SIDEBAR_RUNS_LIMIT,
      ...(includeArchivedRuns ? { includeArchived: true } : {}),
    }),
    enabled: Boolean(orgId) && workflowsExpanded,
  });
  useWorkflowRunsWatch(workflowsExpanded ? orgId : '');
  const runsCapped = (runsQuery.data?.length ?? 0) >= SIDEBAR_RUNS_LIMIT;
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
  const openDefinition = (definition: WorkflowDefinition) => {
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
        activeRunId={activeWorkflowRunId}
        archivedView={archivedView}
        includeArchived={includeArchivedWorkflows}
        onClear={() => setQuery('workflows', '')}
        onOpen={openDefinition}
        onOpenRun={openRun}
        onToggleArchiveDefinition={(definition) => void toggleDefinitionArchive(definition)}
        onToggleArchiveRun={(run) => void toggleRunArchive(run)}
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
      {runsCapped ? (
        <p
          className="px-2 py-0.5 text-[10px] text-muted-foreground"
          data-testid="workflows-sidebar-runs-limit-notice"
        >
          Showing latest {SIDEBAR_RUNS_LIMIT} runs; search covers loaded runs.
        </p>
      ) : null}
      {runsQuery.isError ? (
        <div
          className="flex items-center justify-between gap-2 px-2 py-1"
          data-testid="workflow-runs-error"
        >
          <p className="text-[11px] text-destructive">Failed to load runs</p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-1.5 text-[11px]"
            disabled={runsQuery.isFetching}
            aria-busy={runsQuery.isFetching}
            data-testid="workflow-runs-retry"
            onClick={() => void runsQuery.refetch()}
          >
            <RefreshCwIcon className={runsQuery.isFetching ? 'animate-spin' : undefined} />
            {runsQuery.isFetching ? 'Retrying…' : 'Try again'}
          </Button>
        </div>
      ) : null}
      {definitions.length === 0 ? (
        definitionsContent
      ) : (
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
      )}
      <WorkflowThreadsSection activeThreadId={activeThreadId} onSelectDone={onSelectDone} />
    </SidebarCategory>
  );
}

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
      {
        kind: 'action',
        id: 'open-library',
        label: 'Open library',
        icon: LibraryIcon,
        testId: 'workflows-open-library',
        onClick: () => {
          useIdeStore.getState().openWorkflows(orgId);
          void navigate(studioPath.workflows(orgId));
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
