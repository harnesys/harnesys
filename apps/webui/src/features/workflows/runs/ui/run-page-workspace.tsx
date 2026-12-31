import {
  isTerminalWorkflowRunStatus,
  type WorkflowRun,
  type WorkflowSpec,
} from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useDeskStore } from '@/features/desk/model/desk.store';
import {
  drillBreadcrumbs,
  drillPathKey,
  findWorkflowNode,
  isWorkflowBodyContainer,
  type WorkflowDrillStep,
  WorkflowInspectorPortal,
  workflowNodeLabel,
  workflowRunStatusVisual,
} from '@/features/workflows/common';
import { workflowAncestorChain } from '@/features/workflows/library';
import { workflowsQuery } from '@/shared/api/workflows';
import { cn } from '@/shared/lib/utils';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { toast } from '@/shared/ui/toast';
import { resolveRunActiveNode } from '../model/run-active-node';
import { computeAmendmentLocks } from '../model/run-amendments';
import { enterDrillAtNode, pathAfterExitingDrill, selectItemIndex } from '../model/run-drill';
import { buildRunGraphOverlays, type RunNodeMatch } from '../model/run-overlays';
import { resolveRunGraphScope } from '../model/run-paths';
import {
  buildRunTimeline,
  type RunTimelineEntry,
  resolveRunTimelineTarget,
} from '../model/run-timeline';
import { RunAmendmentDialog } from './run-amendment-dialog';
import { RunForeachItemsPanel } from './run-foreach-items';
import { RunGraphView } from './run-graph-view';
import { RunHumanTasks } from './run-human-tasks';
import { RunInspector } from './run-inspector';
import { RunPageHeader } from './run-page-header';
import {
  isDrillableSelected,
  resolveContainerView,
  selectedNodeOverlay,
} from './run-page-workspace-helpers';
import { RunLoadingState } from './run-states';
import { RunStatusBar } from './run-status-bar';
import { RunTimelineView } from './run-timeline-view';
import { useRunActions } from './use-run-actions';
import type { UseRunLiveResult } from './use-run-live';
import { useRunNow } from './use-run-now';

export interface RunPageWorkspaceProps {
  orgId: string;
  workflowId?: string;
  className?: string;
  active?: boolean;
  inspectorActive?: boolean;
  onOpenWorkflow?: (workflowId?: string) => void;
  onOpenRun?: (workflowId: string, runId: string) => void;
  live: UseRunLiveResult;
  run: WorkflowRun;
  spec: WorkflowSpec;
}

export function RunPageWorkspace({
  orgId,
  workflowId,
  className,
  active: tabActive = true,
  inspectorActive = true,
  onOpenWorkflow,
  onOpenRun,
  live,
  run,
  spec,
}: RunPageWorkspaceProps) {
  const actions = useRunActions({
    orgId,
    runId: run.id,
    workflowId: run.definitionId ?? workflowId ?? '',
  });
  const active = !isTerminalWorkflowRunStatus(run.status);
  const now = useRunNow(active);
  const definitionsQuery = useQuery({
    ...workflowsQuery(orgId, { includeArchived: true }),
    enabled: Boolean(orgId),
  });
  const workflowAncestors = workflowAncestorChain(run.definitionId, definitionsQuery.data ?? []);
  const [drillPath, setDrillPath] = useState<WorkflowDrillStep[]>([]);
  const [itemIndexes, setItemIndexes] = useState<Record<string, number>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedTimelineStepId, setSelectedTimelineStepId] = useState<string | null>(null);
  const [centerView, setCenterView] = useState<'graph' | 'timeline'>('graph');
  const [amendOpen, setAmendOpen] = useState(false);

  useEffect(() => {
    if (orgId.length < 0 || run.id.length < 0) {
      return;
    }
    setDrillPath([]);
    setItemIndexes({});
    setSelectedNodeId(null);
    setSelectedTimelineStepId(null);
    setCenterView('graph');
    setAmendOpen(false);
  }, [orgId, run.id]);

  const scope = resolveRunGraphScope(spec.graph, drillPath, itemIndexes);
  useEffect(() => {
    if (scope === null) {
      setDrillPath([]);
      setItemIndexes({});
      setSelectedNodeId(null);
    }
  }, [scope]);

  if (scope === null) {
    return <RunLoadingState label="Resolving drill path…" />;
  }
  const locks = computeAmendmentLocks(spec, live.state.steps);
  const overlays = buildRunGraphOverlays({
    graph: scope.graph,
    scope,
    steps: live.state.steps,
    now,
    lockedNodeIds: locks.lockedNodeIds,
    lockedEdgeIds: locks.lockedEdgeIds,
  });
  const containerView = resolveContainerView(spec, scope, drillPath, live.state.steps, now);
  const activeNode = resolveRunActiveNode({
    graph: scope.graph,
    overlays: overlays.overlays,
    matches: overlays.matches,
    steps: live.state.steps,
  });
  const activeNodeSource =
    activeNode === null ? null : (findWorkflowNode(scope.graph, activeNode.nodeId) ?? null);
  const activeNodeLabel = activeNodeSource === null ? null : workflowNodeLabel(activeNodeSource);
  const selectedNode = scope.graph.nodes.find((node) => node.id === selectedNodeId) ?? null;
  const match: RunNodeMatch | undefined =
    selectedNodeId === null ? undefined : overlays.matches[selectedNodeId];
  const crumbs = drillBreadcrumbs(
    spec.graph,
    drillPath,
    spec.meta.name || run.definitionName || 'Workflow',
  );
  const drillable = isDrillableSelected(scope.graph, selectedNodeId);
  const timelineEntries = buildRunTimeline(spec, live.state.steps, now);

  const revealTimelineEntry = (entry: RunTimelineEntry): boolean => {
    setSelectedTimelineStepId(entry.stepId);
    const target = resolveRunTimelineTarget(spec.graph, entry.pathKey);
    if (target === null) {
      toast.add({
        type: 'warning',
        title: 'Step not on graph',
        description: `${entry.label} could not be located in the workflow graph.`,
      });
      return false;
    }
    setDrillPath(target.drillPath);
    setItemIndexes(target.itemIndexes);
    setSelectedNodeId(target.nodeId);
    useDeskStore.getState().setInspectorOpen(true);
    return true;
  };
  const selectGraphNode = (nodeId: string | null): void => {
    setSelectedNodeId(nodeId);
    setSelectedTimelineStepId(null);
    if (nodeId !== null) {
      useDeskStore.getState().setInspectorOpen(true);
    }
  };

  const drillNode = (nodeId: string): void => {
    const next = enterDrillAtNode(spec.graph, drillPath, nodeId);
    if (next === null) {
      return;
    }
    setDrillPath(next.path);
    setSelectedNodeId(null);
    setSelectedTimelineStepId(null);
  };
  const openNode = (nodeId: string): void => {
    const current = scope.graph.nodes.find((entry) => entry.id === nodeId);
    if (current === undefined) {
      return;
    }
    if (current.type === 'subflow') {
      const matched = overlays.matches[nodeId]?.steps ?? [];
      const childRunId = [...matched]
        .reverse()
        .flatMap((step) => [...(step.attempts ?? [])].reverse())
        .find(
          (attempt) =>
            typeof attempt.childWorkflowRunId === 'string' && attempt.childWorkflowRunId.length > 0,
        )?.childWorkflowRunId;
      if (childRunId !== undefined && childRunId !== null && onOpenRun !== undefined) {
        onOpenRun(current.workflowId, childRunId);
        return;
      }
      if (onOpenWorkflow !== undefined) {
        onOpenWorkflow(current.workflowId);
        return;
      }
    } else if (isWorkflowBodyContainer(current)) {
      drillNode(nodeId);
      return;
    }
    selectGraphNode(nodeId);
  };
  const exitOneLevel = (): void => {
    const next = pathAfterExitingDrill(drillPath);
    setDrillPath(next.path);
    setSelectedNodeId(next.focusedNodeId);
    setSelectedTimelineStepId(null);
  };
  const navigateDrill = (path: readonly WorkflowDrillStep[]): void => {
    setDrillPath([...path]);
    setSelectedNodeId(null);
    setSelectedTimelineStepId(null);
  };
  const selectItem = (index: number | null): void => {
    setItemIndexes((current) => selectItemIndex(current, drillPathKey(drillPath), index));
    setSelectedNodeId(null);
    setSelectedTimelineStepId(null);
  };

  return (
    <div
      className={cn('flex h-full min-h-0 min-w-0 flex-col bg-background', className)}
      data-testid="workflow-run-page"
      data-run-id={run.id}
      data-run-status={run.status}
      data-workflow-id={run.definitionId}
    >
      <RunPageHeader
        run={run}
        connection={live.connection}
        actions={actions}
        onAmend={() => setAmendOpen(true)}
        {...(onOpenWorkflow === undefined ? {} : { onOpenWorkflow })}
      />
      {live.streamError !== null && live.connection !== 'open' ? (
        <div className="shrink-0 px-3 py-2" data-testid="run-stream-error">
          <ErrorNotice
            title="Live updates interrupted"
            message={live.streamError}
            actions={
              <button
                type="button"
                className="rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent"
                onClick={() => void live.refetch()}
              >
                Reload
              </button>
            }
          />
        </div>
      ) : null}
      {run.error === null || run.error === undefined ? null : (
        <div className="shrink-0 px-3 py-2" data-testid="run-error-banner">
          <ErrorNotice
            title={`Run ${workflowRunStatusVisual(run.status).label}: ${run.error.code}`}
            message={run.error.message}
            testId="run-run-error"
          />
        </div>
      )}
      <RunHumanTasks tasks={live.state.humanTasks} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 min-w-0 flex-1">
          {centerView === 'timeline' ? (
            <RunTimelineView
              orgId={orgId}
              runId={run.id}
              entries={timelineEntries}
              selectedStepId={selectedTimelineStepId}
              selectedNodeId={selectedNodeId}
              onSelect={(entry) => {
                revealTimelineEntry(entry);
              }}
              onShowInGraph={(entry) => {
                if (revealTimelineEntry(entry)) {
                  setCenterView('graph');
                }
              }}
            />
          ) : (
            <>
              {scope.container === null ? null : (
                <RunForeachItemsPanel
                  title={containerView.title}
                  items={containerView.items}
                  selectedIndex={scope.container.selectedIndex}
                  progress={containerView.progress}
                  onSelect={selectItem}
                />
              )}
              {tabActive ? (
                <RunGraphView
                  graph={scope.graph}
                  scopeKey={`${scope.pathPrefix}:${scope.container?.path ?? ''}`}
                  overlays={overlays.overlays}
                  edgeOverlays={overlays.edgeOverlays}
                  selectedNodeId={selectedNodeId}
                  activeNode={activeNode}
                  activeNodeLabel={activeNodeLabel}
                  onSelectNode={selectGraphNode}
                  onOpenNode={openNode}
                  onDrillNode={drillNode}
                  onExitDrill={exitOneLevel}
                  canExitDrill={drillPath.length > 0}
                />
              ) : (
                <div className="flex min-h-0 min-w-0 flex-1" />
              )}
            </>
          )}
        </div>
      </div>
      <RunStatusBar
        crumbs={crumbs}
        onNavigate={navigateDrill}
        centerView={centerView}
        onCenterViewChange={setCenterView}
        workflowAncestors={workflowAncestors}
        {...(onOpenWorkflow === undefined ? {} : { onOpenWorkflow })}
      />
      <WorkflowInspectorPortal active={inspectorActive}>
        <div
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
          data-testid="run-inspector-panel"
        >
          <RunInspector
            orgId={orgId}
            run={run}
            node={selectedNode}
            overlay={selectedNodeOverlay(overlays, selectedNodeId)}
            match={match}
            steps={live.state.steps}
            selectedItem={containerView.selectedItem}
            artifacts={live.state.artifacts}
            humanTasks={live.state.humanTasks}
            events={live.state.events}
            actions={actions}
            onDrill={drillable ? (nodeId) => drillNode(nodeId) : null}
            onSelectNode={selectGraphNode}
            onClose={() => {
              selectItem(null);
              selectGraphNode(null);
            }}
            onClearItem={() => selectItem(null)}
            now={now}
          />
        </div>
      </WorkflowInspectorPortal>
      {amendOpen ? (
        <RunAmendmentDialog
          open={amendOpen}
          onOpenChange={setAmendOpen}
          orgId={orgId}
          run={run}
          baseSpec={spec}
          steps={live.state.steps}
          amendments={live.state.amendments}
          actions={actions}
        />
      ) : null}
    </div>
  );
}
