import type { WorkflowDefinition } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PlusIcon, SearchIcon, UploadIcon, WorkflowIcon } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useMatch, useNavigate, useSearchParams } from 'react-router';
import { useIdeStore } from '@/features/ide';
import { WorkflowRunsList } from '@/features/workflows/runs';
import { archiveWorkflow, unarchiveWorkflow, workflowsQuery } from '@/shared/api/workflows';
import { studioPath } from '@/shared/config/routes';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { alert } from '@/shared/services/overlay';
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
import { useWorkflowsWatch } from '../model/use-workflows-watch';
import { filterWorkflowDefinitions, workflowTags } from '../model/workflow-library';
import { buildWorkflowTree, filterWorkflowTree } from '../model/workflow-tree';
import { applyWorkflowDefinitionMutation } from '../model/workflow-watch';
import { WorkflowDefinitionTree } from './workflow-definition-tree';
import { openWorkflowCreateDialog, openWorkflowImportDialog } from './workflow-dialogs';

export function WorkflowsLibrarySurface({ orgId }: { orgId: string }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const match = useMatch('/o/:orgId/workflows');
  const onLibraryRoute = match !== null && match.params.orgId === orgId;
  const [tab, setTabState] = useState<'definitions' | 'runs'>(() =>
    searchParams.get('tab') === 'runs' ? 'runs' : 'definitions',
  );
  useEffect(() => {
    if (!onLibraryRoute) {
      return;
    }
    const param = searchParams.get('tab');
    if (param === 'runs' || param === 'definitions') {
      setTabState(param);
    }
  }, [onLibraryRoute, searchParams]);
  const setTab = (next: 'definitions' | 'runs') => {
    setTabState(next);
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        if (next === 'runs') {
          params.set('tab', 'runs');
        } else {
          params.delete('tab');
        }
        return params;
      },
      { replace: true },
    );
  };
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
  const archiveMutation = useMutation({
    mutationFn: async (input: { definition: WorkflowDefinition; archived: boolean }) => {
      const response = input.archived
        ? await archiveWorkflow(orgId, input.definition.id)
        : await unarchiveWorkflow(orgId, input.definition.id);
      return { definition: response.definition, archived: input.archived };
    },
    onSuccess: ({ definition, archived }) => {
      applyWorkflowDefinitionMutation(queryClient, orgId, definition, {
        action: archived ? 'archived' : 'restored',
      });
      toast.add({
        title: `${archived ? 'Archived' : 'Restored'} ${definition.name}`,
        type: 'success',
      });
    },
    onError: (error, input) => {
      toast.add({
        title: input.archived ? 'Could not archive workflow' : 'Could not restore workflow',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
  });
  const archiveDefinition = async (definition: WorkflowDefinition) => {
    const confirmed = await alert.confirm({
      title: `Archive ${definition.name}?`,
      description:
        'The workflow is archived and cannot start new runs. Existing runs and version history are kept. Restore it later with Show archived.',
      confirmText: 'Archive workflow',
      variant: 'destructive',
      testId: 'workflow-delete-dialog',
    });
    if (!confirmed) {
      return;
    }
    archiveMutation.mutate({ definition, archived: true });
  };
  const restoreDefinition = (definition: WorkflowDefinition) => {
    archiveMutation.mutate({ definition, archived: false });
  };
  const tags = workflowTags(definitions);
  const fullTree = buildWorkflowTree(definitions);
  const searchActive = isSearchableQuery(query);
  const activeTag = tag === '__all__' ? null : tag;
  const hasFilter = searchActive || activeTag !== null;
  const matchingDefinitionCount = filterWorkflowDefinitions(definitions, query, activeTag, {
    includeArchived: showArchivedWorkflows,
  }).length;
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
        return (
          filterWorkflowDefinitions([node.definition], query, activeTag, {
            includeArchived: showArchivedWorkflows,
          }).length > 0
        );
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
          onArchive={(definition) => void archiveDefinition(definition)}
          onRestore={restoreDefinition}
          busy={archiveMutation.isPending}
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
        void navigate(studioPath.workflowRun(orgId, run.definitionId, run.id), {
          state: { from: 'library-runs' },
        });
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
        subtitle={
          tab === 'definitions'
            ? `${matchingDefinitionCount} ${matchingDefinitionCount === 1 ? 'definition' : 'definitions'}`
            : undefined
        }
        segments={[
          {
            id: 'workflow-view',
            ariaLabel: 'Workflow view',
            value: tab,
            onChange: (value) => {
              if (value === 'definitions' || value === 'runs') {
                setTab(value);
              }
            },
            options: [
              { value: 'definitions', label: 'Definitions', testId: 'workflows-tab-definitions' },
              { value: 'runs', label: 'Runs', testId: 'workflows-tab-runs' },
            ],
          },
        ]}
        menu={[
          {
            id: 'import',
            label: 'Import',
            icon: <UploadIcon />,
            testId: 'workflows-import',
            section: 'primary',
            toolbar: 'button',
            variant: 'outline',
            onClick: importWorkflow,
          },
          {
            id: 'create',
            label: 'New workflow',
            icon: <PlusIcon />,
            testId: 'workflows-create',
            section: 'primary',
            toolbar: 'button',
            variant: 'default',
            onClick: createWorkflow,
          },
        ]}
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
