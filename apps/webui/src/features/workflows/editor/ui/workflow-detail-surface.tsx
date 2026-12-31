import type { WorkflowSpec } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PlayIcon, SaveIcon, SendIcon, Trash2Icon, WorkflowIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { topLevelAgents } from '@/entities/agent';
import { useIdeStore } from '@/features/ide';
import {
  applyWorkflowRunUpdate,
  openWorkflowTemplateDialog,
  useWorkflowRunsWatch,
  workflowVersionLabel,
} from '@/features/workflows/library';
import { orgScopedAgentsQuery } from '@/shared/api/agents';
import {
  exportWorkflow,
  getWorkflowVersion,
  listWorkflowVersions,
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
import { Tabs, TabsContent } from '@/shared/ui/tabs';
import { toast } from '@/shared/ui/toast';
import { useWorkflowLiveRun } from '../model/use-workflow-live-run';
import { useWorkflowSubflowCatalog } from '../model/use-workflow-subflow-catalog';
import { cloneWorkflowSpec, formatWorkflowSpecJson } from '../model/workflow-editor-model';
import { localWorkflowValidation, summarizeWorkflowValidation } from '../model/workflow-validation';
import {
  type DetailTab,
  detailTabOf,
  mergeVersionFallback,
  resolveInitialSpec,
  workflowSaveActionOf,
} from './workflow-detail-helpers';
import { type EditorSpecState, useWorkflowDetailMutations } from './workflow-detail-mutations';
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
  const liveRun = useWorkflowLiveRun({ orgId, workflowId, enabled: !runId });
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
  const [editorSpec, setEditorSpec] = useState<EditorSpecState | null>(null);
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
  const definitions = (definitionsQuery.data ?? []).filter((item) => item.status !== 'archived');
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
  const { saveMutation, publishMutation, deleteMutation } = useWorkflowDetailMutations({
    orgId,
    workflowId,
    definitionName: definition?.name,
    spec,
    draftContentHash: draftVersionQuery.data?.contentHash,
    setEditorSpec,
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
  const saveAction = workflowSaveActionOf(dirty, definition, draftVersionQuery.data);
  const savePending = saveMutation.isPending;
  const publishPending = publishMutation.isPending;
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
  const agents = topLevelAgents(
    (agentsQuery.data?.items ?? []).filter(
      (agent) => agent.orgId === orgId || agent.orgId === undefined,
    ),
  ).map((agent) => ({ id: agent.id, name: agent.name }));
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
        segments={[
          {
            id: 'workflow-detail-view',
            ariaLabel: 'Workflow view',
            value: tab,
            onChange: (value) => setTab(detailTabOf(value)),
            options: [
              { value: 'graph', label: 'Graph', testId: 'workflow-tab-graph' },
              { value: 'runs', label: 'Runs', testId: 'workflow-tab-runs' },
              { value: 'settings', label: 'Settings', testId: 'workflow-tab-settings' },
            ],
          },
        ]}
        actions={
          <>
            {saveAction === 'publish' ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                title={publishPending ? 'Publishing…' : 'Publish'}
                aria-label={publishPending ? 'Publishing…' : 'Publish'}
                data-testid="workflow-publish"
                className="text-muted-foreground"
                disabled={publishPending}
                onClick={publish}
              >
                <SendIcon />
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                title={savePending ? 'Saving…' : 'Save draft'}
                aria-label={savePending ? 'Saving…' : 'Save draft'}
                data-testid="workflow-save-draft"
                className="text-muted-foreground"
                disabled={saveAction === 'saved' || savePending}
                onClick={() => saveMutation.mutate()}
              >
                <SaveIcon />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title="Run"
              aria-label="Run"
              data-testid="workflow-run"
              className="text-muted-foreground"
              onClick={runWorkflow}
            >
              <PlayIcon />
            </Button>
          </>
        }
        menu={[
          {
            id: 'delete',
            label: 'Delete',
            icon: <Trash2Icon />,
            testId: 'workflow-delete',
            section: 'danger',
            variant: 'destructive',
            disabled: deleteMutation.isPending,
            onClick: () => void deleteCurrent(),
          },
        ]}
      />
      <Tabs
        value={tab}
        onValueChange={(next) => setTab(detailTabOf(next))}
        className="min-h-0 flex-1 gap-0"
      >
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
            live={liveRun}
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
