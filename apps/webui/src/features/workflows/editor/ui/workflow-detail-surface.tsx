import type { WorkflowSpec } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PlayIcon, SaveIcon, SendIcon, Trash2Icon, WorkflowIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useIdeStore } from '@/features/ide';
import {
  applyWorkflowDefinitionMutation,
  applyWorkflowDeletedMutation,
  applyWorkflowRunUpdate,
  openWorkflowTemplateDialog,
  useWorkflowRunsWatch,
  workflowVersionLabel,
} from '@/features/workflows/library';
import { orgScopedAgentsQuery } from '@/shared/api/agents';
import {
  deleteWorkflow,
  exportWorkflow,
  getWorkflowVersion,
  listWorkflowVersions,
  publishWorkflow,
  updateWorkflow,
  validateWorkflow,
  workflowQuery,
  workflowsQuery,
  workflowVersionsQueryKey,
} from '@/shared/api/workflows';
import { studioPath } from '@/shared/config/routes';
import { downloadJson } from '@/shared/lib/download-json';
import { useDebouncedValue } from '@/shared/lib/use-debounced-value';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { Spinner } from '@/shared/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { toast } from '@/shared/ui/toast';
import { useWorkflowSubflowCatalog } from '../model/use-workflow-subflow-catalog';
import { cloneWorkflowSpec, formatWorkflowSpecJson } from '../model/workflow-editor-model';
import { localWorkflowValidation, summarizeWorkflowValidation } from '../model/workflow-validation';
import {
  type DetailTab,
  definitionSpecKey,
  detailTabOf,
  mergeVersionFallback,
  resolveInitialSpec,
} from './workflow-detail-helpers';
import { WorkflowGraphEditor } from './workflow-graph-editor';
import { openWorkflowPublishDialog, type WorkflowPublishData } from './workflow-publish-dialog';
import { openWorkflowRunDialog } from './workflow-run-dialog';
import { WorkflowRunHost } from './workflow-run-host';
import { WorkflowRunsTab } from './workflow-runs-tab';
import { WorkflowSettingsTab } from './workflow-settings-tab';

export function WorkflowDetailSurface({
  orgId,
  workflowId,
  runId,
}: {
  orgId: string;
  workflowId: string;
  runId?: string;
}) {
  useWorkflowRunsWatch(orgId, workflowId);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const definitionQuery = useQuery({
    ...workflowQuery(orgId, workflowId),
    enabled: Boolean(orgId && workflowId),
  });
  const versionsQuery = useQuery({
    queryKey: workflowVersionsQueryKey(orgId, workflowId),
    queryFn: () => listWorkflowVersions(orgId, workflowId),
    enabled: Boolean(orgId && workflowId),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const definitionsQuery = useQuery(workflowsQuery(orgId));
  const agentsQuery = useQuery({ ...orgScopedAgentsQuery(orgId), enabled: Boolean(orgId) });
  const definition = definitionQuery.data;
  const versions = versionsQuery.data ?? [];
  const draftVersionId = definition?.draftVersionId ?? null;
  const needsDraftVersion = Boolean(
    definition && draftVersionId && !definition.draft && !definition.activeVersion,
  );
  const draftVersionQuery = useQuery({
    queryKey: [...workflowVersionsQueryKey(orgId, workflowId), 'draft', draftVersionId],
    queryFn: () => getWorkflowVersion(orgId, workflowId, draftVersionId ?? ''),
    enabled: needsDraftVersion,
  });
  const initialSpec = resolveInitialSpec(definition, draftVersionQuery.data, workflowId);
  const specKey =
    definition === undefined
      ? ''
      : `${definition.id}:${definition.draft?.contentHash ?? draftVersionQuery.data?.contentHash ?? definition.activeVersion?.contentHash ?? definition.updatedAt}`;
  const [editorSpec, setEditorSpec] = useState<{
    spec: WorkflowSpec;
    key: string;
    dirty: boolean;
  } | null>(null);
  useEffect(() => {
    if (initialSpec === null) {
      return;
    }
    if (editorSpec === null || (!editorSpec.dirty && editorSpec.key !== specKey)) {
      setEditorSpec({ spec: cloneWorkflowSpec(initialSpec), key: specKey, dirty: false });
    }
  }, [editorSpec, initialSpec, specKey]);
  const spec = editorSpec?.spec ?? initialSpec;
  const dirty = editorSpec?.dirty ?? false;
  const definitions = (definitionsQuery.data ?? []).filter(
    (item) => item.status !== 'archived',
  );
  const subflowCatalog = useWorkflowSubflowCatalog(orgId, spec, definitions);
  const debouncedSpec = useDebouncedValue(spec, 650);
  const validationQuery = useQuery({
    queryKey: ['workflow-validate', orgId, workflowId, JSON.stringify(debouncedSpec)],
    queryFn: () => validateWorkflow(orgId, { spec: debouncedSpec }),
    enabled: Boolean(debouncedSpec && !runId),
    retry: false,
  });
  const activeIssues =
    validationQuery.data?.issues ?? (spec === null ? [] : localWorkflowValidation(spec));
  const summary = spec === null ? null : summarizeWorkflowValidation(spec, activeIssues);
  const saveMutation = useMutation({
    mutationFn: () => {
      if (spec === null) {
        throw new Error('Workflow spec is not loaded');
      }
      return updateWorkflow(orgId, workflowId, { spec });
    },
    onSuccess: (next) => {
      applyWorkflowDefinitionMutation(queryClient, orgId, next, { action: 'updated' });
      setEditorSpec((current) =>
        current === null
          ? current
          : {
              spec: current.spec,
              key: definitionSpecKey(next, draftVersionQuery.data?.contentHash),
              dirty: false,
            },
      );
      toast.add({ title: 'Draft saved', type: 'success' });
    },
    onError: (error) => {
      toast.add({
        title: 'Could not save draft',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
  });
  const publishMutation = useMutation({
    mutationFn: (changeNote?: string) => {
      if (spec === null) {
        throw new Error('Workflow spec is not loaded');
      }
      return publishWorkflow(orgId, workflowId, {
        spec,
        ...(changeNote && changeNote.length > 0 ? { changeNote } : {}),
      });
    },
    onSuccess: (response) => {
      applyWorkflowDefinitionMutation(queryClient, orgId, response.definition, {
        action: 'published',
        version: response.version,
      });
      setEditorSpec((current) =>
        current === null
          ? current
          : {
              spec: current.spec,
              key: definitionSpecKey(response.definition, draftVersionQuery.data?.contentHash),
              dirty: false,
            },
      );
      toast.add({
        title: `Published v${response.version.versionNumber}`,
        type: 'success',
      });
    },
    onError: (error) => {
      toast.add({
        title: 'Could not publish workflow',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
  });
  const deleteMutation = useMutation({
    mutationFn: () => deleteWorkflow(orgId, workflowId),
    onSuccess: () => {
      useIdeStore.getState().closeByEntity(orgId, 'workflow', workflowId);
      applyWorkflowDeletedMutation(queryClient, orgId, workflowId);
      toast.add({ title: `Deleted ${definition?.name ?? 'workflow'}`, type: 'success' });
      void navigate(studioPath.workflows(orgId));
    },
    onError: (error) => {
      toast.add({
        title: 'Could not delete workflow',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
  });
  const [tab, setTab] = useState<DetailTab>('graph');
  const publishedVersions = versions.filter((version) => version.status === 'published');
  if (definitionQuery.isPending || (needsDraftVersion && draftVersionQuery.isPending)) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  }
  if (definitionQuery.isError || definition === undefined) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6">
        <p className="text-destructive text-sm">
          {definitionQuery.error instanceof Error
            ? definitionQuery.error.message
            : 'Workflow not found'}
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void navigate(studioPath.workflows(orgId))}
        >
          Back to workflows
        </Button>
      </div>
    );
  }
  if (runId) {
    return <WorkflowRunHost orgId={orgId} workflowId={workflowId} runId={runId} />;
  }
  if (spec === null || summary === null) {
    return null;
  }
  const updateSpec = (next: WorkflowSpec) => {
    setEditorSpec({ spec: next, key: specKey, dirty: true });
  };
  const runWorkflow = () => {
    const inputSchema =
      definition.draft?.inputSchema ?? definition.activeVersion?.inputSchema ?? spec.inputs;
    void openWorkflowRunDialog({
      orgId,
      definition,
      inputSchema,
      versions: versions.length > 0 ? versions : mergeVersionFallback(definition),
    }).then((run) => {
      if (!run) {
        return;
      }
      applyWorkflowRunUpdate(queryClient, orgId, run);
      useIdeStore.getState().openWorkflow(orgId, workflowId, { runId: run.id });
      void navigate(studioPath.workflowRun(orgId, workflowId, run.id));
    });
  };
  const publish = () => {
    if (summary.errors > 0) {
      toast.add({
        title: 'Fix validation errors before publishing',
        description: `${summary.errors} error${summary.errors === 1 ? '' : 's'} in the current graph.`,
        type: 'error',
      });
      return;
    }
    const publishData: WorkflowPublishData = { definition, versions };
    void openWorkflowPublishDialog(publishData).then((changeNote) => {
      if (changeNote === null) {
        return;
      }
      publishMutation.mutate(changeNote);
    });
  };
  const exportCurrent = () => {
    if (dirty) {
      toast.add({
        title: 'Save the draft before exporting',
        description: 'Exports use the saved workflow versions.',
        type: 'warning',
      });
      return;
    }
    void exportWorkflow(orgId, workflowId)
      .then((document) => {
        downloadJson(`${definition.slug}.workflow.json`, document);
        toast.add({ title: 'Workflow exported', type: 'success' });
      })
      .catch((error: unknown) => {
        toast.add({
          title: 'Export failed',
          description: error instanceof Error ? error.message : 'try again',
          type: 'error',
        });
      });
  };
  const saveTemplate = () => {
    void openWorkflowTemplateDialog(orgId, spec, definition.name).then((template) => {
      if (template) {
        toast.add({ title: `Template "${template.name}" saved`, type: 'success' });
      }
    });
  };
  const deleteCurrent = async () => {
    const confirmed = await alert.confirm({
      title: `Delete ${definition.name}?`,
      description:
        'The workflow is removed from the list and cannot start new runs. Existing runs and version history are kept.',
      confirmText: 'Delete workflow',
      variant: 'destructive',
      testId: 'workflow-delete-dialog',
    });
    if (confirmed) {
      deleteMutation.mutate();
    }
  };
  const agents = (agentsQuery.data?.items ?? [])
    .filter((agent) => agent.orgId === orgId || agent.orgId === undefined)
    .map((agent) => ({ id: agent.id, name: agent.name }));
  const workflowOptions = definitions
    .filter((item) => item.id !== workflowId)
    .map((item) => ({ id: item.id, name: item.name }));
  const openReferencedWorkflow = (targetWorkflowId: string) => {
    useIdeStore.getState().openWorkflow(orgId, targetWorkflowId);
    void navigate(studioPath.workflow(orgId, targetWorkflowId));
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-detail-surface">
      <PageHeader
        icon={
          <PageHeaderIcon>
            <WorkflowIcon className="size-4" />
          </PageHeaderIcon>
        }
        title={definition.name}
        subtitle={`${definition.slug} · ${workflowVersionLabel(definition)} · ${summary.errors} error${summary.errors === 1 ? '' : 's'}`}
        badge={
          dirty ? (
            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-600 dark:text-amber-400">
              unsaved
            </span>
          ) : undefined
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={!dirty || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              data-testid="workflow-save-draft"
            >
              <SaveIcon /> {saveMutation.isPending ? 'Saving…' : 'Save draft'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={publishMutation.isPending}
              onClick={publish}
              data-testid="workflow-publish"
            >
              <SendIcon /> Publish
            </Button>
            <Button size="sm" onClick={runWorkflow} data-testid="workflow-run">
              <PlayIcon /> Run
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleteMutation.isPending}
              onClick={() => void deleteCurrent()}
              data-testid="workflow-delete"
            >
              <Trash2Icon /> Delete
            </Button>
          </>
        }
      />
      <Tabs
        value={tab}
        onValueChange={(next) => setTab(detailTabOf(next))}
        className="min-h-0 flex-1 gap-0"
      >
        <TabsList variant="line" className="mx-3 mb-1 w-fit shrink-0">
          <TabsTrigger value="graph" data-testid="workflow-tab-graph">
            Graph
          </TabsTrigger>
          <TabsTrigger value="runs" data-testid="workflow-tab-runs">
            Runs
          </TabsTrigger>
          <TabsTrigger value="settings" data-testid="workflow-tab-settings">
            Settings
          </TabsTrigger>
        </TabsList>
        <TabsContent value="graph" className="flex min-h-0 flex-1 flex-col">
          <WorkflowGraphEditor
            orgId={orgId}
            workflowId={workflowId}
            spec={spec}
            onChange={updateSpec}
            issues={summary.canvasIssues}
            agents={agents}
            workflowOptions={workflowOptions}
            subflowCatalog={subflowCatalog}
            onOpenWorkflow={openReferencedWorkflow}
          />
        </TabsContent>
        <TabsContent value="runs" className="flex min-h-0 flex-1 flex-col">
          <WorkflowRunsTab orgId={orgId} workflowId={workflowId} />
        </TabsContent>
        <TabsContent value="settings" className="flex min-h-0 flex-1 flex-col">
          <WorkflowSettingsTab
            definition={definition}
            spec={spec}
            versions={versions}
            onChange={updateSpec}
            onPublish={publish}
            onExport={exportCurrent}
            onSaveTemplate={saveTemplate}
          />
        </TabsContent>
      </Tabs>
      <span className="sr-only" data-workflow-spec-hash={formatWorkflowSpecJson(spec).length}>
        {publishedVersions.length}
      </span>
    </div>
  );
}
