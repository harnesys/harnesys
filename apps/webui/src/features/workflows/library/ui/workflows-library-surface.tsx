import type { WorkflowDefinition } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PlusIcon, SearchIcon, Trash2Icon, UploadIcon, WorkflowIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router';
import { useIdeStore } from '@/features/ide';
import { WorkflowRunsList } from '@/features/workflows/runs';
import {
  deleteWorkflow,
  workflowQueryKey,
  workflowsQuery,
  workflowsQueryKey,
} from '@/shared/api/workflows';
import { studioPath } from '@/shared/config/routes';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { toast } from '@/shared/ui/toast';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Skeleton } from '@/shared/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import {
  filterWorkflowDefinitions,
  workflowDefinitionMeta,
  workflowTags,
} from '../model/workflow-library';
import { openWorkflowCreateDialog, openWorkflowImportDialog } from './workflow-dialogs';

export function WorkflowsLibrarySurface({ orgId }: { orgId: string }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'definitions' | 'runs'>('definitions');
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('__all__');
  const queryClient = useQueryClient();
  const definitionsQuery = useQuery(workflowsQuery(orgId));
  const definitions = (definitionsQuery.data ?? []).filter(
    (definition) => definition.status !== 'archived',
  );
  const deleteMutation = useMutation({
    mutationFn: (definition: WorkflowDefinition) => deleteWorkflow(orgId, definition.id),
    onSuccess: (_result, definition) => {
      queryClient.setQueryData<WorkflowDefinition[]>(workflowsQueryKey(orgId), (items) =>
        items?.filter((item) => item.id !== definition.id),
      );
      queryClient.removeQueries({ queryKey: workflowQueryKey(orgId, definition.id) });
      void queryClient.invalidateQueries({ queryKey: workflowsQueryKey(orgId) });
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
  const visibleDefinitions = filterWorkflowDefinitions(
    definitions,
    query,
    tag === '__all__' ? null : tag,
  );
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
  } else if (visibleDefinitions.length === 0) {
    definitionsContent = (
      <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground text-sm">
        {definitions.length === 0 ? 'No workflows yet.' : 'No workflows match the search.'}
      </p>
    );
  } else {
    definitionsContent = (
      <div className="flex flex-col gap-1.5" data-testid="workflows-definitions-list">
        {visibleDefinitions.map((definition) => (
          <DefinitionRow
            key={definition.id}
            definition={definition}
            deleting={deleteMutation.isPending}
            onOpen={() => openWorkflow(definition)}
            onDelete={() => void deleteDefinition(definition)}
          />
        ))}
      </div>
    );
  }
  const runsContent = (
    <WorkflowRunsList
      orgId={orgId}
      height={440}
      testId="workflows-library-runs"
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
        <Tabs
          value={tab}
          onValueChange={(next) => setTab(next === 'runs' ? 'runs' : 'definitions')}
        >
          <TabsList variant="line">
            <TabsTrigger value="definitions" data-testid="workflows-tab-definitions">
              Definitions
            </TabsTrigger>
            <TabsTrigger value="runs" data-testid="workflows-tab-runs">
              Runs
            </TabsTrigger>
          </TabsList>
          <TabsContent value="definitions" className="mt-2">
            {definitionsContent}
          </TabsContent>
          <TabsContent value="runs" className="mt-2">
            {runsContent}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

function DefinitionRow({
  definition,
  deleting,
  onOpen,
  onDelete,
}: {
  definition: WorkflowDefinition;
  deleting: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg border bg-card pr-1.5 transition-colors hover:bg-muted/40">
      <button
        type="button"
        onClick={onOpen}
        data-testid={`workflow-definition-row-${definition.id}`}
        className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_oklab,var(--sidebar-ring)_16%,transparent)] text-[color:var(--sidebar-ring)]">
          <WorkflowIcon className="size-4" aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium text-sm">{definition.name}</span>
            <span className="font-mono text-[10px] text-muted-foreground">{definition.slug}</span>
          </span>
          <span className="truncate text-muted-foreground text-xs">
            {definition.description || workflowDefinitionMeta(definition)}
          </span>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {definition.activeVersionId ? (
            <span className="rounded bg-status-ok/15 px-1.5 py-0.5 text-[10px] text-status-ok">
              active
            </span>
          ) : (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
              draft
            </span>
          )}
          <span className="font-mono text-[10px] text-muted-foreground">
            {relativeTimeText(definition.updatedAt)}
          </span>
        </div>
      </button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={deleting}
        aria-label={`Delete ${definition.name}`}
        data-testid={`workflow-delete-${definition.id}`}
        className="text-muted-foreground hover:text-destructive"
        onClick={onDelete}
      >
        <Trash2Icon className="size-3.5" />
      </Button>
    </div>
  );
}
