import {
  isTerminalWorkflowRunStatus,
  type WorkflowGraph,
  type WorkflowRun,
  type WorkflowSpec,
  type WorkflowStep,
} from '@harnesys/contracts';
import { useEffect, useState } from 'react';
import {
  drillBreadcrumbs,
  drillPathKey,
  findWorkflowNode,
  graphAtDrillPath,
  WorkflowBreadcrumbs,
  type WorkflowDrillStep,
  type WorkflowNodeOverlay,
  workflowNodeLabel,
} from '@/features/workflows/common';
import { cn } from '@/shared/lib/utils';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { pickRunActiveNode, type RunActiveNode } from '../model/run-active-node';
import { computeAmendmentLocks } from '../model/run-amendments';
import { enterDrillAtNode, pathAfterExitingDrill, selectItemIndex } from '../model/run-drill';
import { foreachItemsForPaths, type RunForeachItem } from '../model/run-items';
import {
  buildRunGraphOverlays,
  foreachProgressForPaths,
  type RunGraphOverlayResult,
  type RunNodeMatch,
} from '../model/run-overlays';
import { parseRunPathKey, type RunGraphScope, resolveRunGraphScope } from '../model/run-paths';
import { buildRunTimeline, resolveRunTimelineTarget } from '../model/run-timeline';
import { RunAmendmentDialog } from './run-amendment-dialog';
import { RunForeachItemsPanel } from './run-foreach-items';
import { RunGraphView } from './run-graph-view';
import { RunHumanTasks } from './run-human-tasks';
import { RunInspector } from './run-inspector';
import { RunPageHeader } from './run-page-header';
import { RunLoadingState } from './run-states';
import { RunTimelineView } from './run-timeline-view';
import { useRunActions } from './use-run-actions';
import type { UseRunLiveResult } from './use-run-live';
import { useRunNow } from './use-run-now';

export interface RunPageWorkspaceProps {
  orgId: string;
  workflowId?: string;
  className?: string;
  onNavigateBack?: () => void;
  live: UseRunLiveResult;
  run: WorkflowRun;
  spec: WorkflowSpec;
}

interface ContainerView {
  items: RunForeachItem[];
  selectedItem: RunForeachItem | null;
  progress: { done: number; total: number; failed: number; running: number } | null;
  title: string;
}

function resolveContainerView(
  spec: WorkflowSpec,
  scope: RunGraphScope,
  drillPath: readonly WorkflowDrillStep[],
  steps: readonly WorkflowStep[],
  now: number,
): ContainerView {
  const container = scope.container;
  if (container === null) {
    return { items: [], selectedItem: null, progress: null, title: 'Items' };
  }
  const paths = [container.path];
  const items = foreachItemsForPaths(paths, steps, now);
  const selectedIndex = container.selectedIndex;
  const selectedItem =
    selectedIndex === null ? null : (items.find((item) => item.index === selectedIndex) ?? null);
  const summary = foreachProgressForPaths(paths, steps);
  const progress =
    summary === null
      ? null
      : {
          done: summary.done,
          total: summary.total,
          failed: summary.counts.failed,
          running: summary.counts.running,
        };
  const parent = graphAtDrillPath(spec.graph, drillPath.slice(0, -1));
  const node = parent === null ? null : findWorkflowNode(parent, container.nodeId);
  return {
    items,
    selectedItem,
    progress,
    title: node === null ? container.nodeId : workflowNodeLabel(node),
  };
}

function selectedNodeOverlay(
  overlays: RunGraphOverlayResult,
  selectedNodeId: string | null,
): WorkflowNodeOverlay | undefined {
  return selectedNodeId === null ? undefined : overlays.overlays[selectedNodeId];
}

function activeNodeFromLiveSteps(
  graph: WorkflowGraph,
  steps: readonly WorkflowStep[],
): RunActiveNode | null {
  for (const status of ['running', 'waiting', 'waiting_capacity'] as const) {
    const matching = steps.filter((step) => step.status === status);
    if (matching.length === 0) {
      continue;
    }
    const ordered = [...matching].sort((left, right) =>
      (right.startedAt ?? '').localeCompare(left.startedAt ?? ''),
    );
    for (const step of ordered) {
      const segments = parseRunPathKey(step.pathKey);
      for (let index = segments.length - 1; index >= 0; index -= 1) {
        const nodeId = segments[index]?.nodeId;
        if (nodeId !== undefined && graph.nodes.some((node) => node.id === nodeId)) {
          return {
            nodeId,
            status: step.status,
            kind: status === 'running' ? 'running' : 'waiting',
          };
        }
      }
    }
  }
  return null;
}

function isDrillableSelected(graph: WorkflowGraph, selectedNodeId: string | null): boolean {
  const node = graph.nodes.find((entry) => entry.id === selectedNodeId);
  if (node === undefined) {
    return false;
  }
  return node.type === 'parallel' || node.type === 'foreach' || node.type === 'loop';
}

export function RunPageWorkspace({
  orgId,
  workflowId,
  className,
  onNavigateBack,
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
  const pickedActiveNode = pickRunActiveNode({
    graph: scope.graph,
    overlays: overlays.overlays,
    matches: overlays.matches,
  });
  const activeNode =
    pickedActiveNode !== null &&
    (pickedActiveNode.kind === 'running' || pickedActiveNode.kind === 'waiting')
      ? pickedActiveNode
      : (activeNodeFromLiveSteps(scope.graph, live.state.steps) ?? pickedActiveNode);
  const activeNodeSource =
    activeNode === null ? null : (findWorkflowNode(scope.graph, activeNode.nodeId) ?? null);
  const activeNodeLabel = activeNodeSource === null ? null : workflowNodeLabel(activeNodeSource);
  const selectedNode = scope.graph.nodes.find((node) => node.id === selectedNodeId) ?? null;
  const match: RunNodeMatch | undefined =
    selectedNodeId === null ? undefined : overlays.matches[selectedNodeId];
  const crumbs = drillBreadcrumbs(spec.graph, drillPath);
  const drillable = isDrillableSelected(scope.graph, selectedNodeId);
  const timelineEntries = buildRunTimeline(spec, live.state.steps, now);

  const openTimelineTarget = (pathKey: string): void => {
    const target = resolveRunTimelineTarget(spec.graph, pathKey);
    if (target === null) {
      return;
    }
    setDrillPath(target.drillPath);
    setItemIndexes(target.itemIndexes);
    setSelectedNodeId(target.nodeId);
  };
  const selectGraphNode = (nodeId: string | null): void => {
    setSelectedNodeId(nodeId);
    setSelectedTimelineStepId(null);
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
        onBack={onNavigateBack}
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
            title={`Run ${run.status}: ${run.error.code}`}
            message={run.error.message}
            testId="run-run-error"
          />
        </div>
      )}
      <RunHumanTasks tasks={live.state.humanTasks} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            className="flex shrink-0 flex-wrap items-center gap-2 border-border border-b px-3 py-1.5"
            data-testid="run-breadcrumb-bar"
          >
            {centerView === 'timeline' ? (
              <span className="text-xs font-medium" data-testid="run-timeline-title">
                Run timeline
              </span>
            ) : (
              <WorkflowBreadcrumbs
                crumbs={crumbs}
                onNavigate={navigateDrill}
                testId="run-breadcrumbs"
              />
            )}
            <div className="ml-auto flex items-center gap-2">
              <div className="inline-flex items-center gap-0.5 rounded-md border p-0.5">
                <button
                  type="button"
                  className={cn(
                    'rounded px-2 py-0.5 text-[11px] transition-colors',
                    centerView === 'graph'
                      ? 'bg-muted font-medium text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  aria-pressed={centerView === 'graph'}
                  data-testid="run-view-graph"
                  onClick={() => setCenterView('graph')}
                >
                  Graph
                </button>
                <button
                  type="button"
                  className={cn(
                    'rounded px-2 py-0.5 text-[11px] transition-colors',
                    centerView === 'timeline'
                      ? 'bg-muted font-medium text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  aria-pressed={centerView === 'timeline'}
                  data-testid="run-view-timeline"
                  onClick={() => setCenterView('timeline')}
                >
                  Timeline
                </button>
              </div>
              {centerView === 'graph' ? (
                <span className="font-mono text-[10px] text-muted-foreground">
                  Enter to open container · Esc to go up
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex min-h-0 min-w-0 flex-1">
            {centerView === 'timeline' ? (
              <RunTimelineView
                orgId={orgId}
                runId={run.id}
                entries={timelineEntries}
                selectedStepId={selectedTimelineStepId}
                selectedNodeId={selectedNodeId}
                onSelect={(entry) => {
                  setSelectedTimelineStepId(entry.stepId);
                  openTimelineTarget(entry.pathKey);
                }}
                onShowInGraph={(entry) => {
                  setSelectedTimelineStepId(entry.stepId);
                  openTimelineTarget(entry.pathKey);
                  setCenterView('graph');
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
                <RunGraphView
                  graph={scope.graph}
                  scopeKey={`${scope.pathPrefix}:${scope.container?.path ?? ''}`}
                  overlays={overlays.overlays}
                  edgeOverlays={overlays.edgeOverlays}
                  selectedNodeId={selectedNodeId}
                  activeNode={activeNode}
                  activeNodeLabel={activeNodeLabel}
                  onSelectNode={selectGraphNode}
                  onDrillNode={drillNode}
                  onExitDrill={exitOneLevel}
                  canExitDrill={drillPath.length > 0}
                />
              </>
            )}
          </div>
        </div>
        <div
          className="flex max-h-[45%] min-h-0 w-full shrink-0 flex-col overflow-hidden border-border border-t lg:h-full lg:max-h-none lg:w-[380px] lg:border-t-0"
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
            now={now}
          />
        </div>
      </div>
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
