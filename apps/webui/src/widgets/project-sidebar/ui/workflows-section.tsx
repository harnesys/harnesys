import type { WorkflowDefinition } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { LibraryIcon, PlayIcon, PlusIcon, UploadIcon, WorkflowIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useIdeStore } from '@/features/ide';
import {
  filterWorkflowDefinitions,
  filterWorkflowRuns,
  openWorkflowCreateDialog,
  openWorkflowImportDialog,
  useWorkflowRunsWatch,
  WorkflowRunsCompactList,
  workflowDefinitionMeta,
} from '@/features/workflows/library';
import { listWorkflowRuns, workflowRunsQueryKey, workflowsQuery } from '@/shared/api/workflows';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { DropdownMenuItem } from '@/shared/ui/dropdown-menu';
import { Skeleton } from '@/shared/ui/skeleton';
import { useSectionSearchStore } from '../model/section-search.store';
import { SectionMenu } from './section-menu';
import { SectionSearch, SectionSearchEmpty, SectionSearchToggle } from './section-search';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarEmpty } from './sidebar-empty';

export function WorkflowsSection({
  activeWorkflowId,
  onSelectDone,
}: {
  activeWorkflowId: string | null;
  onSelectDone: () => void;
}) {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const [mode, setMode] = useState<'definitions' | 'runs'>('definitions');
  const query = useSectionSearchStore((state) => state.queries.workflows);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const definitionsQuery = useQuery(workflowsQuery(orgId));
  const runsQuery = useQuery({
    queryKey: [...workflowRunsQueryKey(orgId), 'sidebar'],
    queryFn: () => listWorkflowRuns(orgId, { limit: 100 }),
    enabled: Boolean(orgId) && mode === 'runs',
  });
  useWorkflowRunsWatch(orgId);
  const definitions = definitionsQuery.data ?? [];
  const runs = filterWorkflowRuns(runsQuery.data ?? [], { query });
  const visible = filterWorkflowDefinitions(definitions, query);
  const openDefinition = (definition: WorkflowDefinition) => {
    useIdeStore.getState().openWorkflow(orgId, definition.id);
    void navigate(studioPath.workflow(orgId, definition.id));
    onSelectDone();
  };
  const openRun = (runId: string, definitionId: string) => {
    useIdeStore.getState().openWorkflow(orgId, definitionId, { runId });
    void navigate(studioPath.workflowRun(orgId, definitionId, runId));
    onSelectDone();
  };
  return (
    <div className="flex flex-col gap-1 pb-1" data-testid="workflows-section">
      <div className="flex items-center gap-1 px-1">
        <ModeButton
          active={mode === 'definitions'}
          label={`Definitions · ${definitions.length}`}
          testId="workflows-sidebar-definitions"
          onClick={() => setMode('definitions')}
        />
        <ModeButton
          active={mode === 'runs'}
          label="Runs"
          testId="workflows-sidebar-runs"
          onClick={() => setMode('runs')}
        />
      </div>
      <SectionSearch
        section="workflows"
        value={query}
        onValueChange={(value) => setQuery('workflows', value)}
        label="Search workflows"
        testId="workflows-search"
      />
      {mode === 'definitions' ? (
        <DefinitionsList
          loading={definitionsQuery.isPending}
          error={definitionsQuery.isError}
          total={definitions.length}
          definitions={visible}
          activeWorkflowId={activeWorkflowId}
          onClear={() => setQuery('workflows', '')}
          onOpen={openDefinition}
        />
      ) : (
        <RunsContent
          loading={runsQuery.isPending}
          error={runsQuery.isError}
          total={runsQuery.data?.length ?? 0}
          runs={runs}
          onClear={() => setQuery('workflows', '')}
          onOpen={openRun}
        />
      )}
    </div>
  );
}

function ModeButton({
  active,
  label,
  testId,
  onClick,
}: {
  active: boolean;
  label: string;
  testId: string;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      size="xs"
      variant={active ? 'secondary' : 'ghost'}
      className={cn('h-6 px-1.5 text-[10px]', active && 'text-foreground')}
      aria-pressed={active}
      data-testid={testId}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}

function DefinitionsList({
  loading,
  error,
  total,
  definitions,
  activeWorkflowId,
  onClear,
  onOpen,
}: {
  loading: boolean;
  error: boolean;
  total: number;
  definitions: readonly WorkflowDefinition[];
  activeWorkflowId: string | null;
  onClear: () => void;
  onOpen: (definition: WorkflowDefinition) => void;
}) {
  if (loading) {
    return (
      <div className="flex flex-col gap-1 px-1">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }
  if (error) {
    return <SidebarEmpty title="Failed to load workflows" testId="workflows-error" />;
  }
  if (total === 0) {
    return (
      <SidebarEmpty
        title="No workflows yet"
        hint="Build a graph with agents, scripts and branching."
        icon={WorkflowIcon}
        testId="workflows-empty"
      />
    );
  }
  if (definitions.length === 0) {
    return <SectionSearchEmpty onClear={onClear} testId="workflows-search-empty" />;
  }
  return (
    <>
      {definitions.map((definition) => (
        <SidebarCardRow
          key={definition.id}
          testId={`workflow-row-${definition.id}`}
          selected={activeWorkflowId === definition.id}
          leading={
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_oklab,var(--sidebar-ring)_16%,transparent)] text-[color:var(--sidebar-ring)]">
              <WorkflowIcon className="size-3.5" aria-hidden="true" />
            </span>
          }
          title={definition.name}
          meta={workflowDefinitionMeta(definition)}
          onClick={() => onOpen(definition)}
        />
      ))}
    </>
  );
}

function RunsContent({
  loading,
  error,
  total,
  runs,
  onClear,
  onOpen,
}: {
  loading: boolean;
  error: boolean;
  total: number;
  runs: ReturnType<typeof filterWorkflowRuns>;
  onClear: () => void;
  onOpen: (runId: string, definitionId: string) => void;
}) {
  if (loading) {
    return (
      <div className="flex flex-col gap-1 px-1">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }
  if (error) {
    return <SidebarEmpty title="Failed to load runs" testId="workflow-runs-error" />;
  }
  if (total === 0) {
    return (
      <SidebarEmpty
        title="No workflow runs"
        hint="Run a workflow to see live and past runs here."
        icon={PlayIcon}
        testId="workflow-runs-empty"
      />
    );
  }
  if (runs.length === 0) {
    return <SectionSearchEmpty onClear={onClear} testId="workflow-runs-search-empty" />;
  }
  return (
    <WorkflowRunsCompactList
      runs={runs}
      height={240}
      showWorkflowName={false}
      testId="sidebar-workflow-runs"
      onOpen={(run) => onOpen(run.id, run.definitionId)}
    />
  );
}

export function WorkflowsSectionActions() {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const openCreated = (definition: WorkflowDefinition | null) => {
    if (!definition) {
      return;
    }
    useIdeStore.getState().openWorkflow(orgId, definition.id);
    void navigate(studioPath.workflow(orgId, definition.id));
  };
  return (
    <SectionMenu label="Workflows actions" contentClassName="w-52" testId="workflows-section-menu">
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
    </SectionMenu>
  );
}
