import type { WorkflowDefinition, WorkflowRun } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { LibraryIcon, PlayIcon, PlusIcon, UploadIcon, WorkflowIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useIdeStore } from '@/features/ide';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { workflowRunStatusVisual } from '@/features/workflows/common';
import {
  filterWorkflowRuns,
  openWorkflowCreateDialog,
  openWorkflowImportDialog,
  useWorkflowRunsWatch,
  workflowRunLabel,
  workflowRunOriginLabel,
} from '@/features/workflows/library';
import { formatRunDurationBetween } from '@/features/workflows/runs/model/run-format';
import { workflowRunsQuery, workflowsQuery } from '@/shared/api/workflows';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { formatDayTime } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { DropdownMenuItem } from '@/shared/ui/dropdown-menu';
import { Skeleton } from '@/shared/ui/skeleton';
import { StatusDot } from '@/shared/ui/status-dot';
import { useSectionSearchStore } from '../model/section-search.store';
import { SectionMenu } from './section-menu';
import { SectionSearch, SectionSearchEmpty, SectionSearchToggle } from './section-search';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarEmpty } from './sidebar-empty';
import { WorkflowsDefinitionsList } from './workflows-definitions-list';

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
  const runsQuery = useQuery(workflowRunsQuery(orgId, { limit: 100, rootOnly: 'true' }));
  useWorkflowRunsWatch(orgId);
  const definitions = (definitionsQuery.data ?? []).filter(
    (definition) => definition.status !== 'archived',
  );
  const allRuns = runsQuery.data ?? [];
  const runs = filterWorkflowRuns(allRuns, { query });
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
          label={runsQuery.data === undefined ? 'Runs' : `Runs · ${allRuns.length}`}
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
        <WorkflowsDefinitionsList
          loading={definitionsQuery.isPending}
          error={definitionsQuery.isError}
          total={definitions.length}
          definitions={definitions}
          runs={allRuns}
          query={query}
          activeWorkflowId={activeWorkflowId}
          onClear={() => setQuery('workflows', '')}
          onOpen={openDefinition}
        />
      ) : (
        <RunsContent
          loading={runsQuery.isPending}
          error={runsQuery.isError}
          total={allRuns.length}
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
    <div className="flex flex-col gap-0.5" data-testid="sidebar-workflow-runs">
      {runs.map((run) => (
        <SidebarRunRow
          key={run.id}
          run={run}
          onOpen={() => onOpen(run.id, run.definitionId)}
        />
      ))}
    </div>
  );
}

function SidebarRunRow({ run, onOpen }: { run: WorkflowRun; onOpen: () => void }) {
  const timeZone = useOrgTimeZone();
  const visual = workflowRunStatusVisual(run.status);
  const duration = formatRunDurationBetween(run.startedAt, run.settledAt, Date.now());
  const version = run.versionNumber === undefined ? null : `v${run.versionNumber}`;
  return (
    <SidebarCardRow
      testId={`workflow-run-row-${run.id}`}
      dataAttributes={{ 'data-run-status': run.status }}
      tooltip={`${workflowRunLabel(run)} · ${workflowRunOriginLabel(run.origin)} · ${run.id}`}
      leading={
        <span className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_oklab,var(--sidebar-ring)_16%,transparent)] text-[color:var(--sidebar-ring)]">
          <WorkflowIcon className="size-3.5" aria-hidden="true" />
          <span className="absolute -top-0.5 -right-0.5 flex">
            <StatusDot
              tone={visual.tone}
              label={visual.label}
              className="size-2 ring-2 ring-sidebar"
            />
          </span>
        </span>
      }
      title={workflowRunLabel(run)}
      tags={
        <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground">
          <StatusDot tone={visual.tone} label={visual.label} />
          {visual.label}
        </span>
      }
      meta={formatDayTime(run.createdAt, timeZone)}
      metaRight={
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
          {version === null ? duration : `${version} · ${duration}`}
        </span>
      }
      onClick={onOpen}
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
