import type { WorkflowDefinition, WorkflowRun, WorkflowVersion } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { SearchIcon, WorkflowIcon } from 'lucide-react';
import { useState } from 'react';
import { openWorkflowRunDialog } from '@/features/workflows/editor/ui/workflow-run-dialog';
import { listWorkflowVersions, workflowsQuery } from '@/shared/api/workflows';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Input } from '@/shared/ui/input';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { filterWorkflowDefinitions } from '../model/workflow-library';

interface PickerData {
  orgId: string;
}

function WorkflowPickerDialog({
  data,
  onResolve,
}: DialogComponentProps<WorkflowDefinition | null, PickerData>) {
  const orgId = data?.orgId ?? '';
  const [query, setQuery] = useState('');
  const workflowsResult = useQuery({ ...workflowsQuery(orgId), enabled: Boolean(orgId) });
  const items = filterWorkflowDefinitions(workflowsResult.data ?? [], query);
  return (
    <div className="flex max-h-[60vh] min-h-0 flex-col gap-2" data-testid="workflow-picker">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          placeholder="Search workflows"
          className="h-8 pl-8"
          autoFocus
          onChange={(event) => setQuery(event.target.value)}
          data-testid="workflow-picker-search"
        />
      </div>
      <PickerBody
        loading={workflowsResult.isPending}
        error={workflowsResult.error}
        items={items}
        hasQuery={query.trim().length > 0}
        onPick={(definition) => onResolve?.(definition)}
      />
    </div>
  );
}

function PickerBody({
  loading,
  error,
  items,
  hasQuery,
  onPick,
}: {
  loading: boolean;
  error: Error | null;
  items: readonly WorkflowDefinition[];
  hasQuery: boolean;
  onPick: (definition: WorkflowDefinition) => void;
}) {
  if (loading) {
    return (
      <div className="flex items-center justify-center py-6">
        <Spinner className="size-4 text-muted-foreground" />
      </div>
    );
  }
  if (error !== null) {
    return <p className="text-destructive text-xs">{error.message}</p>;
  }
  if (items.length === 0) {
    return (
      <p className="py-6 text-center text-muted-foreground text-xs">
        {hasQuery ? 'No workflows match the search.' : 'No workflows yet.'}
      </p>
    );
  }
  return (
    <div className="flex min-h-0 flex-col gap-1 overflow-y-auto">
      {items.map((definition) => (
        <button
          key={definition.id}
          type="button"
          className="flex items-center gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors hover:bg-accent"
          data-testid={`workflow-picker-item-${definition.id}`}
          onClick={() => onPick(definition)}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_oklab,var(--sidebar-ring)_16%,transparent)] text-[color:var(--sidebar-ring)]">
            <WorkflowIcon className="size-3.5" aria-hidden="true" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium text-sm">{definition.name}</span>
            <span className="truncate text-[11px] text-muted-foreground">
              {definition.description || definition.slug}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

export async function openWorkflowFromChat(orgId: string): Promise<WorkflowRun | null> {
  const definition = await dialog.open(WorkflowPickerDialog, {
    title: 'Run a workflow',
    description: 'Pick a workflow, fill its arguments and start a run.',
    className: 'sm:max-w-lg',
    testId: 'workflow-picker-dialog',
    data: { orgId },
  });
  if (!definition) {
    return null;
  }
  let versions: WorkflowVersion[];
  try {
    versions = await listWorkflowVersions(orgId, definition.id);
  } catch (error) {
    toast.add({
      title: 'Could not load workflow versions',
      description: error instanceof Error ? error.message : 'try again',
      type: 'error',
    });
    return null;
  }
  return openWorkflowRunDialog({ orgId, definition, versions });
}
