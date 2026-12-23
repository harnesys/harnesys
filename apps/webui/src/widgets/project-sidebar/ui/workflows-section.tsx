import type { WorkflowDefinition, WorkflowRun } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LibraryIcon, PlusIcon, UploadIcon, WorkflowIcon } from 'lucide-react';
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
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSwitchItem,
} from '@/shared/ui/dropdown-menu';
import { toast } from '@/shared/ui/toast';
import { useArchiveView } from '../model/archive-view.store';
import { useSectionSearchStore } from '../model/section-search.store';
import { useWorkflowsFilter } from '../model/workflows-filter.store';
import {
  isWorkflowDefinitionArchived,
  isWorkflowRunArchived,
} from '../model/workflows-section-view';
import { SectionMenu } from './section-menu';
import { SectionSearch, SectionSearchToggle } from './section-search';
import { SidebarGroupHeader } from './sidebar-group-header';
import { WorkflowThreadsSection } from './workflow-threads-section';
import { WorkflowsTreeList } from './workflows-tree-list';

export function WorkflowsSection({
  activeWorkflowId,
  activeThreadId,
  onSelectDone,
}: {
  activeWorkflowId: string | null;
  activeThreadId: string | null;
  onSelectDone: () => void;
}) {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const archiveView = useArchiveView((state) => state.view);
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
      limit: 100,
      ...(includeArchivedRuns ? { includeArchived: true } : {}),
    }),
    enabled: Boolean(orgId) && workflowsExpanded,
  });
  useWorkflowRunsWatch(workflowsExpanded ? orgId : '');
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
      if (archived) {
        await unarchiveWorkflow(orgId, definition.id);
      } else {
        await archiveWorkflow(orgId, definition.id);
      }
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
      if (archived) {
        await unarchiveWorkflowRun(orgId, run.id);
      } else {
        await archiveWorkflowRun(orgId, run.id);
      }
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
  return (
    <div className="flex flex-col gap-2 pb-1" data-testid="workflows-section">
      <SectionSearch
        section="workflows"
        value={query}
        onValueChange={(value) => setQuery('workflows', value)}
        label="Search workflows"
        testId="workflows-search"
      />
      {runsQuery.isError ? (
        <p className="px-2 py-1 text-[11px] text-destructive" data-testid="workflow-runs-error">
          Failed to load runs
        </p>
      ) : null}
      <div className="flex min-w-0 flex-col gap-0.5" data-testid="workflows-definitions-section">
        <SidebarGroupHeader
          expanded={workflowsExpanded}
          onToggle={toggleWorkflowsExpanded}
          icon={<WorkflowIcon />}
          label="Workflows"
          count={definitions.length > 0 ? definitions.length : undefined}
          toggleTestId="workflows-definitions-toggle"
        />
        {workflowsExpanded ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
              <WorkflowsTreeList
                loading={definitionsQuery.isPending}
                error={definitionsQuery.isError}
                total={definitions.length}
                definitions={definitions}
                runs={allRuns}
                query={query}
                activeWorkflowId={activeWorkflowId}
                archivedView={archivedView}
                includeArchived={includeArchivedWorkflows}
                onClear={() => setQuery('workflows', '')}
                onOpen={openDefinition}
                onOpenRun={openRun}
                onToggleArchiveDefinition={(definition) => void toggleDefinitionArchive(definition)}
                onToggleArchiveRun={(run) => void toggleRunArchive(run)}
              />
            </div>
          </div>
        ) : null}
      </div>
      <WorkflowThreadsSection activeThreadId={activeThreadId} onSelectDone={onSelectDone} />
    </div>
  );
}

export function WorkflowsSectionActions() {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const archivedView = useArchiveView((state) => state.view) === 'archived';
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
  return (
    <SectionMenu label="Workflows actions" contentClassName="w-56" testId="workflows-section-menu">
      <SectionSearchToggle section="workflows" />
      <DropdownMenuItem
        data-testid="workflows-create"
        onClick={() => {
          void openWorkflowCreateDialog(orgId).then(openCreated);
        }}
      >
        <PlusIcon className="size-3" />
        New workflow
      </DropdownMenuItem>
      <DropdownMenuItem
        data-testid="workflows-import"
        onClick={() => {
          void openWorkflowImportDialog(orgId).then(openCreated);
        }}
      >
        <UploadIcon className="size-3" />
        Import workflow
      </DropdownMenuItem>
      <DropdownMenuItem
        data-testid="workflows-open-library"
        onClick={() => {
          useIdeStore.getState().openWorkflows(orgId);
          void navigate(studioPath.workflows(orgId));
        }}
      >
        <LibraryIcon className="size-3" />
        Open library
      </DropdownMenuItem>
      {archivedView ? null : (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Show archived</DropdownMenuLabel>
            <DropdownMenuSwitchItem
              checked={showArchivedWorkflows}
              disabled={archivedView}
              onCheckedChange={() => toggleShowArchivedWorkflows()}
              data-testid="workflows-show-archived-workflows"
            >
              Workflows
            </DropdownMenuSwitchItem>
            <DropdownMenuSwitchItem
              checked={showArchivedRuns}
              disabled={archivedView}
              onCheckedChange={() => toggleShowArchivedRuns()}
              data-testid="workflows-show-archived-runs"
            >
              Runs
            </DropdownMenuSwitchItem>
            <DropdownMenuSwitchItem
              checked={showArchivedThreads}
              disabled={archivedView}
              onCheckedChange={() => toggleShowArchivedThreads()}
              data-testid="workflows-show-archived-threads"
            >
              Threads
            </DropdownMenuSwitchItem>
          </DropdownMenuGroup>
        </>
      )}
    </SectionMenu>
  );
}
