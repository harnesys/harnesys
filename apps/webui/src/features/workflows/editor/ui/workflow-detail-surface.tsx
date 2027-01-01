// biome-ignore-all lint/style/noExcessiveLinesPerFile: detail surface keeps editor state, history and tabs together
import type { WorkflowSpec } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { topLevelAgents } from '@/entities/agent';
import { useIdeStore } from '@/features/ide';
import type { WorkflowDrillStep } from '@/features/workflows/common';
import {
  isWorkflowArchived,
  useWorkflowDrillStore,
  useWorkflowRunsWatch,
  workflowAncestorChain,
} from '@/features/workflows/library';
import { orgScopedAgentsQuery } from '@/shared/api/agents';
import {
  getWorkflowVersion,
  listWorkflowVersions,
  validateWorkflow,
  workflowQuery,
  workflowsQuery,
  workflowVersionsQueryKey,
} from '@/shared/api/workflows';
import { studioPath } from '@/shared/config/routes';
import { useDebouncedValue } from '@/shared/lib/use-debounced-value';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { Tabs, TabsContent } from '@/shared/ui/tabs';
import { useWorkflowLiveRun } from '../model/use-workflow-live-run';
import { useWorkflowSubflowCatalog } from '../model/use-workflow-subflow-catalog';
import { cloneWorkflowSpec, formatWorkflowSpecJson } from '../model/workflow-editor-model';
import { localWorkflowValidation, summarizeWorkflowValidation } from '../model/workflow-validation';
import { useWorkflowDetailNavigation } from './use-workflow-detail-navigation';
import { WorkflowContextSidePanel } from './workflow-context-side-panel';
import { createWorkflowDetailActions } from './workflow-detail-actions';
import { WorkflowDetailHeader } from './workflow-detail-header';
import { detailTabOf, resolveInitialSpec, workflowSaveActionOf } from './workflow-detail-helpers';
import { type EditorSpecState, useWorkflowDetailMutations } from './workflow-detail-mutations';
import { WorkflowGraphEditor } from './workflow-graph-editor';
import { WorkflowRunHost } from './workflow-run-host';
import { WorkflowRunsTab } from './workflow-runs-tab';
import { WorkflowSettingsTab } from './workflow-settings-tab';
import { WorkflowViewStatusBar } from './workflow-view-status-bar';

export function WorkflowDetailSurface({
  orgId,
  workflowId,
  runId,
  active = true,
  inspectorActive = true,
}: {
  orgId: string;
  workflowId: string;
  runId?: string;
  active?: boolean;
  inspectorActive?: boolean;
}) {
  useWorkflowRunsWatch(orgId, workflowId);
  const liveRun = useWorkflowLiveRun({ orgId, workflowId, enabled: !runId });
  const navigate = useNavigate();
  const navigation = useWorkflowDetailNavigation(orgId, workflowId);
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
  const [history, setHistory] = useState<{ past: WorkflowSpec[]; future: WorkflowSpec[] }>({
    past: [],
    future: [],
  });
  const undoRef = useRef<() => void>(() => {});
  const redoRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (initialSpec === null) {
      return;
    }
    if (editorSpec === null || (!editorSpec.dirty && editorSpec.key !== specKey)) {
      setEditorSpec({ spec: cloneWorkflowSpec(initialSpec), key: specKey, dirty: false });
    }
  }, [editorSpec, initialSpec, specKey]);
  useEffect(() => {
    void specKey;
    setHistory({ past: [], future: [] });
  }, [specKey]);
  const spec = editorSpec?.spec ?? initialSpec;
  const archived = definition !== undefined && isWorkflowArchived(definition);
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
  const { saveMutation, publishMutation, archiveMutation, restoreMutation } =
    useWorkflowDetailMutations({
      orgId,
      workflowId,
      definitionName: definition?.name,
      spec,
      draftContentHash: draftVersionQuery.data?.contentHash,
      setEditorSpec,
    });
  const {
    tab,
    changeTab,
    focusRequest,
    setFocusRequest,
    overviewRequest,
    setOverviewRequest,
    openIssueInGraph,
    openValidationOverview,
  } = navigation;
  useEffect(() => {
    if (!active || archived || tab !== 'graph') {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) {
        return;
      }
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable ||
          target.closest('.monaco-editor') !== null
        ) {
          return;
        }
      }
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        undoRef.current();
        return;
      }
      if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        redoRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, archived, tab]);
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
        <Button variant="outline" size="sm" onClick={() => void navigate(studioPath.desk(orgId))}>
          Back to desk
        </Button>
      </div>
    );
  }
  if (runId) {
    return (
      <WorkflowRunHost
        orgId={orgId}
        workflowId={workflowId}
        runId={runId}
        active={active}
        inspectorActive={inspectorActive}
      />
    );
  }
  if (spec === null || summary === null) {
    return null;
  }
  const saveAction = workflowSaveActionOf(dirty, definition, draftVersionQuery.data);
  const isDirtySpec = (next: WorkflowSpec): boolean =>
    initialSpec === null || formatWorkflowSpecJson(next) !== formatWorkflowSpecJson(initialSpec);
  const updateSpec = (next: WorkflowSpec) => {
    if (archived || next === spec) {
      return;
    }
    setHistory((current) => ({
      past: [...current.past.slice(-(100 - 1)), spec],
      future: [],
    }));
    setEditorSpec({ spec: next, key: specKey, dirty: isDirtySpec(next) });
  };
  const undo = () => {
    if (archived || history.past.length === 0) {
      return;
    }
    const previous = history.past[history.past.length - 1];
    if (previous === undefined) {
      return;
    }
    setHistory({
      past: history.past.slice(0, -1),
      future: [spec, ...history.future].slice(0, 100),
    });
    setEditorSpec({ spec: previous, key: specKey, dirty: isDirtySpec(previous) });
  };
  const redo = () => {
    if (archived || history.future.length === 0) {
      return;
    }
    const next = history.future[0];
    if (next === undefined) {
      return;
    }
    setHistory({
      past: [...history.past.slice(-(100 - 1)), spec],
      future: history.future.slice(1),
    });
    setEditorSpec({ spec: next, key: specKey, dirty: isDirtySpec(next) });
  };
  undoRef.current = undo;
  redoRef.current = redo;
  const { runWorkflow, publish, exportCurrent, saveTemplate, archiveCurrent } =
    createWorkflowDetailActions({
      orgId,
      workflowId,
      definition,
      spec,
      versions,
      dirty,
      archived,
      hasUnpublishedDraft: saveAction === 'publish',
      errorCount: summary.errors,
      queryClient,
      navigate: (to, options) => void navigate(to, options),
      onPublish: (changeNote) => publishMutation.mutate(changeNote),
      onArchive: () => archiveMutation.mutate(),
    });
  const savePending = saveMutation.isPending;
  const publishPending = publishMutation.isPending;
  const agents = topLevelAgents(
    (agentsQuery.data?.items ?? []).filter(
      (agent) => agent.orgId === orgId || agent.orgId === undefined,
    ),
  ).map((agent) => ({ id: agent.id, name: agent.name }));
  const workflowOptions = definitions
    .filter((item) => item.id !== workflowId)
    .map((item) => ({ id: item.id, name: item.name }));
  const openReferencedWorkflow = (
    targetWorkflowId: string,
    _versionId?: string,
    drillPath?: readonly WorkflowDrillStep[],
  ) => {
    if (workflowId !== undefined && targetWorkflowId === workflowId) {
      useWorkflowDrillStore.getState().setDrillPath(targetWorkflowId, drillPath ?? []);
      return;
    }
    if (drillPath !== undefined && drillPath.length > 0) {
      useWorkflowDrillStore.getState().setDrillPath(targetWorkflowId, drillPath);
    } else {
      useWorkflowDrillStore.getState().reset(targetWorkflowId);
    }
    useIdeStore.getState().openWorkflow(orgId, targetWorkflowId);
    void navigate(studioPath.workflow(orgId, targetWorkflowId));
  };
  const workflowAncestors = workflowAncestorChain(workflowId, definitionsQuery.data ?? []);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-detail-surface">
      <WorkflowDetailHeader
        definition={definition}
        archived={archived}
        dirty={dirty}
        errorCount={summary.errors}
        warningCount={summary.warnings}
        saveAction={saveAction}
        savePending={savePending}
        publishPending={publishPending}
        archivePending={archiveMutation.isPending}
        restorePending={restoreMutation.isPending}
        settingsActive={tab === 'settings'}
        onOpenValidation={openValidationOverview}
        onPublish={publish}
        onSave={() => saveMutation.mutate()}
        onRun={runWorkflow}
        onOpenSettings={() => changeTab('settings')}
        onArchive={() => void archiveCurrent()}
        onRestore={() => restoreMutation.mutate()}
      />
      <Tabs
        value={tab}
        onValueChange={(next) => changeTab(detailTabOf(next))}
        className="min-h-0 flex-1 gap-0"
      >
        <TabsContent value="graph" className="flex min-h-0 flex-1 flex-col">
          {tab === 'graph' ? (
            <WorkflowGraphEditor
              orgId={orgId}
              workflowId={workflowId}
              definition={definition}
              spec={spec}
              readOnly={archived}
              onChange={updateSpec}
              issues={summary.canvasIssues}
              agents={agents}
              workflowOptions={workflowOptions}
              subflowCatalog={subflowCatalog}
              onOpenWorkflow={openReferencedWorkflow}
              live={liveRun}
              active={active}
              inspectorActive={inspectorActive}
              workflowAncestors={workflowAncestors}
              focusRequest={focusRequest}
              onFocusRequestHandled={() => setFocusRequest(null)}
              overviewRequest={overviewRequest}
              onOverviewRequestHandled={() => setOverviewRequest(0)}
              canUndo={history.past.length > 0}
              canRedo={history.future.length > 0}
              onUndo={undo}
              onRedo={redo}
              viewTab={tab}
              onViewTabChange={changeTab}
            />
          ) : null}
        </TabsContent>
        <TabsContent value="runs" className="flex min-h-0 flex-1 flex-col">
          {tab === 'runs' ? <WorkflowRunsTab orgId={orgId} workflowId={workflowId} /> : null}
        </TabsContent>
        <TabsContent value="settings" className="flex min-h-0 flex-1 flex-col">
          {tab === 'settings' ? (
            <WorkflowSettingsTab
              definition={definition}
              spec={spec}
              versions={versions}
              archived={archived}
              saveAction={saveAction}
              publishPending={publishPending}
              onChange={updateSpec}
              onPublish={publish}
              onExport={exportCurrent}
              onSaveTemplate={saveTemplate}
            />
          ) : null}
        </TabsContent>
      </Tabs>
      {tab !== 'graph' ? (
        <>
          <WorkflowViewStatusBar
            definition={definition}
            spec={spec}
            workflowAncestors={workflowAncestors}
            onOpenWorkflow={openReferencedWorkflow}
            tab={tab}
            onTabChange={changeTab}
          />
          <WorkflowContextSidePanel
            definition={definition}
            spec={spec}
            issues={summary.canvasIssues}
            active={inspectorActive}
            onSelectIssue={openIssueInGraph}
            onOpenGraph={() => changeTab('graph')}
          />
        </>
      ) : null}
    </div>
  );
}
