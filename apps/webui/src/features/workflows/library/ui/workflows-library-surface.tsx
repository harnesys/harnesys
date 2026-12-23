import type { WorkflowDefinition } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PlusIcon, SearchIcon, UploadIcon, WorkflowIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router';
import { useIdeStore } from '@/features/ide';
import { WorkflowRunsList } from '@/features/workflows/runs';
import { deleteWorkflow, workflowsQuery } from '@/shared/api/workflows';
import { studioPath } from '@/shared/config/routes';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Skeleton } from '@/shared/ui/skeleton';
import { Switch } from '@/shared/ui/switch';
import { toast } from '@/shared/ui/toast';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import { useWorkflowsWatch } from '../model/use-workflows-watch';
import { filterWorkflowDefinitions, workflowTags } from '../model/workflow-library';
import { buildWorkflowTree, filterWorkflowTree } from '../model/workflow-tree';
import { applyWorkflowDeletedMutation } from '../model/workflow-watch';
import { WorkflowDefinitionTree } from './workflow-definition-tree';
import { openWorkflowCreateDialog, openWorkflowImportDialog } from './workflow-dialogs';

export function WorkflowsLibrarySurface({ orgId }: { orgId: string }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'definitions' | 'runs'>('definitions');
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('__all__');
  const [showArchivedWorkflows, setShowArchivedWorkflows] = useState(false);
  const [showArchivedRuns, setShowArchivedRuns] = useState(false);
  useWorkflowsWatch(orgId);
  const queryClient = useQueryClient();
  const definitionsQuery = useQuery(
    workflowsQuery(orgId, { includeArchived: showArchivedWorkflows }),
  );
  const definitions = (definitionsQuery.data ?? []).filter(
    (definition) =>
      showArchivedWorkflows ||
      (definition.status !== 'archived' && (definition.archivedAt ?? null) === null),
  );
  const deleteMutation = useMutation({
    mutationFn: (definition: WorkflowDefinition) => deleteWorkflow(orgId, definition.id),
    onSuccess: (_result, definition) => {
      applyWorkflowDeletedMutation(queryClient, orgId, definition.id);
      toast.add({ title: `Deleted ${definition.name}`, type: 'success' });
    },
    onError: (error) => {
      toast.add({
        title: 'Could not delete workflow',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
  });
  const deleteDefinition = async (definition: WorkflowDefinition) => {
    const confirmed = await alert.confirm({
      title: `Delete ${definition.name}?`,
      description:
        'The workflow is removed from the list and cannot start new runs. Existing runs and version history are kept.',
      confirmText: 'Delete workflow',
      variant: 'destructive',
      testId: 'workflow-delete-dialog',
    });
    if (!confirmed) {
      return;
    }
    deleteMutation.mutate(definition);
  };
  const tags = workflowTags(definitions);
  const fullTree = buildWorkflowTree(definitions);
  const searchActive = isSearchableQuery(query);
  const activeTag = tag === '__all__' ? null : tag;
  const hasFilter = searchActive || activeTag !== null;
  const visibleTree = hasFilter
    ? filterWorkflowTree(fullTree, (node) => {
        if (node.definition === null) {
          const needle = query.trim().toLowerCase();
          return (
            activeTag === null &&
            (needle.length === 0 ||
              node.definitionId.toLowerCase().includes(needle) ||
              node.label.toLowerCase().includes(needle))
          );
        }
        return filterWorkflowDefinitions([node.definition], query, activeTag).length > 0;
      })
    : fullTree;
  const openWorkflow = (definition: WorkflowDefinition) => {
    useIdeStore.getState().openWorkflow(orgId, definition.id);
    void navigate(studioPath.workflow(orgId, definition.id));
  };
  const createWorkflow = () => {
    void openWorkflowCreateDialog(orgId).then((definition) => {
      if (definition) {
        openWorkflow(definition);
      }
    });
  };
  const importWorkflow = () => {
    void openWorkflowImportDialog(orgId).then((definition) => {
      if (definition) {
        openWorkflow(definition);
      }
    });
  };
  let definitionsContent: ReactNode;
  if (definitionsQuery.isPending) {
    definitionsContent = (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  } else if (definitionsQuery.isError) {
    definitionsContent = (
      <p className="text-destructive text-sm" data-testid="workflows-library-error">
        {definitionsQuery.error instanceof Error
          ? definitionsQuery.error.message
          : 'Could not load workflows'}
      </p>
    );
  } else if (visibleTree.length === 0) {
    definitionsContent = (
      <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground text-sm">
        {definitions.length === 0 ? 'No workflows yet.' : 'No workflows match the search.'}
      </p>
    );
  } else {
    definitionsContent = (
      <div className="flex flex-col gap-1.5" data-testid="workflows-definitions-list">
        <WorkflowDefinitionTree
          nodes={visibleTree}
          onOpen={openWorkflow}
          onDelete={(definition) => void deleteDefinition(definition)}
          deleting={deleteMutation.isPending}
        />
      </div>
    );
  }
  const runsContent = (
    <WorkflowRunsList
      orgId={orgId}
      height={440}
      testId="workflows-library-runs"
      includeArchived={showArchivedRuns}
      onToggleArchived={() => setShowArchivedRuns((current) => !current)}
      onOpen={(run) => {
        useIdeStore.getState().openWorkflow(orgId, run.definitionId, { runId: run.id });
        void navigate(studioPath.workflowRun(orgId, run.definitionId, run.id));
      }}
    />
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflows-library">
      <PageHeader
        icon={
          <PageHeaderIcon>
            <WorkflowIcon className="size-4" />
          </PageHeaderIcon>
        }
        title="Workflows"
        subtitle={`${definitions.length} definitions`}
        actions={
          <>
            <ToggleGroup
              size="sm"
              variant="segment"
              value={[tab]}
              onValueChange={(value) => {
                const next = value[0];
                if (next === 'definitions' || next === 'runs') {
                  setTab(next);
                }
              }}
              aria-label="Workflow view"
            >
              <ToggleGroupItem value="definitions" data-testid="workflows-tab-definitions">
                Definitions
              </ToggleGroupItem>
              <ToggleGroupItem value="runs" data-testid="workflows-tab-runs">
                Runs
              </ToggleGroupItem>
            </ToggleGroup>
            <Button
              variant="outline"
              size="sm"
              onClick={importWorkflow}
              data-testid="workflows-import"
            >
              <UploadIcon /> Import
            </Button>
            <Button size="sm" onClick={createWorkflow} data-testid="workflows-create">
              <PlusIcon /> New workflow
            </Button>
          </>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
        {tab === 'definitions' ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-52 flex-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                placeholder="Search workflows"
                className="h-8 pl-8"
                aria-label="Search workflows"
                onChange={(event) => setQuery(event.target.value)}
                data-testid="workflows-search"
              />
            </div>
            <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground text-xs">
              <Switch
                size="sm"
                aria-label="Show archived workflows"
                checked={showArchivedWorkflows}
                onCheckedChange={() => setShowArchivedWorkflows((current) => !current)}
                data-testid="workflows-library-show-archived"
              />
              Show archived
            </span>
            <Select
              items={[
                { value: '__all__', label: 'All tags' },
                ...tags.map((entry) => ({ value: entry, label: entry })),
              ]}
              value={tag}
              onValueChange={(next) => {
                if (typeof next === 'string') {
                  setTag(next);
                }
              }}
            >
              <SelectTrigger
                className="w-40"
                aria-label="Filter by tag"
                data-testid="workflows-tag-filter"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="__all__">All tags</SelectItem>
                  {tags.map((entry) => (
                    <SelectItem key={entry} value={entry}>
                      {entry}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {tab === 'definitions' ? definitionsContent : runsContent}
      </div>
    </div>
  );
}
