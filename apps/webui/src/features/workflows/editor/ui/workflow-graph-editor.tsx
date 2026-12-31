import type { WorkflowSpec } from '@harnesys/contracts';
import { type OnMoveStart, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { ArrowLeftIcon } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useDeskStore } from '@/features/desk/model/desk.store';
import {
  drillTargetsForNode,
  estimateWorkflowNodeSize,
  type WorkflowCanvasEdge,
  type WorkflowCanvasIssueInput,
  type WorkflowCanvasNode,
  WorkflowFlowCanvas,
  type WorkflowSubflowCatalog,
} from '@/features/workflows/common';
import {
  focusRunGraphViewportOnRect,
  RUN_GRAPH_MAX_ZOOM,
  RUN_GRAPH_MIN_ZOOM,
} from '@/features/workflows/runs/model/run-viewport';
import { Button } from '@/shared/ui/button';
import type { WorkflowGraphEditorLiveInput } from '../model/use-workflow-editor-live-view';
import type { WorkflowAgentOption, WorkflowOption } from '../model/workflow-editor-types';
import { useWorkflowGraphEditor } from './use-workflow-graph-editor';
import { WORKFLOW_GRAPH_DND_TYPE, WorkflowGraphNodeToolbar } from './workflow-graph-node-toolbar';
import { WorkflowGraphSidePanel } from './workflow-graph-side-panel';
import { WorkflowGraphStatusBar } from './workflow-graph-status-bar';
import { WorkflowGraphViewToolbar } from './workflow-graph-toolbar';
import { WorkflowInlineInspector } from './workflow-inline-inspector';
import { WorkflowJsonTab } from './workflow-json-tab';

export interface WorkflowGraphEditorProps {
  orgId: string;
  workflowId?: string;
  spec: WorkflowSpec;
  onChange: (spec: WorkflowSpec) => void;
  issues: readonly WorkflowCanvasIssueInput[];
  agents: readonly WorkflowAgentOption[];
  workflowOptions: readonly WorkflowOption[];
  subflowCatalog?: WorkflowSubflowCatalog;
  onOpenWorkflow?: (workflowId: string, versionId?: string) => void;
  readOnly?: boolean;
  live?: WorkflowGraphEditorLiveInput;
}

export function WorkflowGraphEditor(props: WorkflowGraphEditorProps) {
  return (
    <ReactFlowProvider>
      <WorkflowGraphEditorInner {...props} />
    </ReactFlowProvider>
  );
}

function WorkflowGraphEditorInner({
  orgId,
  workflowId,
  spec,
  onChange,
  issues,
  agents,
  workflowOptions,
  subflowCatalog,
  onOpenWorkflow,
  readOnly = false,
  live,
}: WorkflowGraphEditorProps) {
  const editor = useWorkflowGraphEditor({
    ...(workflowId === undefined ? {} : { workflowId }),
    spec,
    onChange,
    issues,
    agents,
    workflowOptions,
    ...(subflowCatalog === undefined ? {} : { subflowCatalog }),
    ...(onOpenWorkflow === undefined ? {} : { onOpenWorkflow }),
    ...(live === undefined ? {} : { live }),
  });
  const {
    canvas,
    nodes,
    edges,
    currentGraph,
    focusGroup,
    inlineNodeSelection,
    inlineEdgeSelection,
  } = editor;
  const flow = useReactFlow<WorkflowCanvasNode, WorkflowCanvasEdge>();
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [flowReady, setFlowReady] = useState(false);
  const [followActive, setFollowActive] = useState(true);
  const lastFocusedRef = useRef<string | null>(null);
  const liveActiveNodeId = editor.liveActiveNode?.nodeId ?? null;

  useLayoutEffect(() => {
    lastFocusedRef.current = null;
    if (editor.mode !== 'canvas') {
      return;
    }
    const element = canvasContainerRef.current;
    if (element === null) {
      return;
    }
    const measure = () => {
      const rect = element.getBoundingClientRect();
      const next = { width: Math.round(rect.width), height: Math.round(rect.height) };
      setCanvasSize((previous) =>
        previous.width === next.width && previous.height === next.height ? previous : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [editor.mode]);

  const focusActiveNode = useCallback(
    (nodeId: string, duration = 240): boolean => {
      if (canvasSize.width <= 0 || canvasSize.height <= 0) {
        return false;
      }
      const node = flow.getNode(nodeId);
      if (node === undefined) {
        return false;
      }
      const fallback = estimateWorkflowNodeSize(node.data.node);
      const width = node.measured?.width ?? node.width ?? fallback.width;
      const height = node.measured?.height ?? node.height ?? fallback.height;
      const viewport = focusRunGraphViewportOnRect(
        { x: node.position.x, y: node.position.y, width, height },
        canvasSize,
        flow.getViewport().zoom,
        { minZoom: RUN_GRAPH_MIN_ZOOM, maxZoom: RUN_GRAPH_MAX_ZOOM },
      );
      void flow.setViewport(viewport, duration > 0 ? { duration } : undefined);
      return true;
    },
    [canvasSize, flow],
  );

  const liveFocusKey =
    liveActiveNodeId === null ? null : `${editor.drillKey}:${editor.rankdir}:${liveActiveNodeId}`;
  useEffect(() => {
    if (liveActiveNodeId === null) {
      lastFocusedRef.current = null;
      return;
    }
    if (editor.mode !== 'canvas') {
      return;
    }
    if (
      !flowReady ||
      !followActive ||
      canvasSize.width <= 0 ||
      canvasSize.height <= 0 ||
      liveFocusKey === null ||
      lastFocusedRef.current === liveFocusKey
    ) {
      return;
    }
    let frame = 0;
    let attempts = 0;
    const attempt = () => {
      if (focusActiveNode(liveActiveNodeId)) {
        lastFocusedRef.current = liveFocusKey;
        return;
      }
      if (attempts < 4) {
        attempts += 1;
        frame = requestAnimationFrame(attempt);
      }
    };
    frame = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(frame);
  }, [
    editor.mode,
    liveActiveNodeId,
    liveFocusKey,
    flowReady,
    followActive,
    canvasSize.width,
    canvasSize.height,
    focusActiveNode,
  ]);
  const handleMoveStart = useCallback<OnMoveStart>((event) => {
    // Programmatic viewport updates emit a null source event.
    if (event !== null) {
      setFollowActive(false);
    }
  }, []);

  const focusLiveActiveNode = useCallback(() => {
    setFollowActive(true);
    if (liveActiveNodeId === null) {
      return;
    }
    lastFocusedRef.current = focusActiveNode(liveActiveNodeId) ? liveFocusKey : null;
  }, [focusActiveNode, liveActiveNodeId, liveFocusKey]);
  const canvasActions = {
    toggleInlineSubflow: editor.toggleInlineSubflow,
    ...(onOpenWorkflow === undefined ? {} : { openSubflow: onOpenWorkflow }),
  };
  const subflowsAvailable = currentGraph.nodes.some((node) => node.type === 'subflow');
  const inlineInspector =
    inlineNodeSelection === undefined && inlineEdgeSelection === undefined ? undefined : (
      <WorkflowInlineInspector
        {...(inlineNodeSelection === undefined ? {} : { selection: inlineNodeSelection })}
        {...(inlineEdgeSelection === undefined ? {} : { edgeSelection: inlineEdgeSelection })}
        {...(onOpenWorkflow === undefined ? {} : { onOpenSubflow: onOpenWorkflow })}
        onClose={editor.clearSelection}
      />
    );
  const errorCount = issues.filter((issue) => (issue.severity ?? 'error') === 'error').length;
  const warningCount = issues.length - errorCount;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-graph-editor">
      <div className="relative flex min-h-0 flex-1 flex-col">
        {editor.mode === 'json' ? (
          <WorkflowJsonTab
            spec={spec}
            readOnly={readOnly}
            onChange={(next) => {
              onChange(next);
              editor.clearSelection();
            }}
          />
        ) : (
          <div className="flex min-h-0 flex-1">
            <div
              ref={canvasContainerRef}
              className="relative min-h-0 min-w-0 flex-1"
              data-testid="workflow-graph-stage"
              data-follow-active={followActive ? 'true' : 'false'}
              data-active-node-id={liveActiveNodeId ?? ''}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes(WORKFLOW_GRAPH_DND_TYPE)) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'copy';
                }
              }}
              onDrop={editor.handleDrop}
            >
              {readOnly ? null : (
                <WorkflowGraphNodeToolbar onAdd={(type) => editor.addNode(type)} />
              )}
              {focusGroup === null ? null : (
                <div className="pointer-events-none absolute top-2 right-2 z-10 flex items-center gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    className="pointer-events-auto shadow-sm"
                    data-testid="workflow-exit-inline-focus"
                    onClick={editor.clearSelection}
                  >
                    <ArrowLeftIcon /> Back to overview
                  </Button>
                </div>
              )}
              <WorkflowFlowCanvas
                key={`${editor.drillKey}:${editor.rankdir}`}
                nodes={nodes}
                edges={edges}
                readOnly={readOnly}
                actions={canvasActions}
                onNodesChange={readOnly ? undefined : editor.handleNodesChange}
                onEdgesChange={readOnly ? undefined : editor.handleEdgesChange}
                onConnect={readOnly ? undefined : editor.handleConnect}
                onNodeClick={(node) => {
                  editor.selectNode(node.id);
                  useDeskStore.getState().setInspectorOpen(true);
                }}
                onNodeDoubleClick={(node) => {
                  const descriptor = canvas.model.nodes.find((entry) => entry.id === node.id);
                  if (descriptor === undefined) {
                    return;
                  }
                  if (descriptor.node.type === 'subflow') {
                    if (
                      onOpenWorkflow !== undefined &&
                      descriptor.subflow?.availability !== 'missing'
                    ) {
                      onOpenWorkflow(
                        descriptor.node.workflowId,
                        descriptor.subflow?.versionId ?? descriptor.node.versionId,
                      );
                    } else {
                      editor.selectNode(node.id);
                    }
                    return;
                  }
                  if (descriptor.depth > 0) {
                    editor.selectNode(node.id);
                    return;
                  }
                  const nodeSource = currentGraph.nodes.find((entry) => entry.id === node.id);
                  if (nodeSource === undefined) {
                    return;
                  }
                  const targets = drillTargetsForNode(nodeSource);
                  if (targets.length === 1 && targets[0] !== undefined) {
                    editor.drillInto(targets[0].step);
                  } else {
                    editor.selectNode(node.id);
                  }
                }}
                onEdgeClick={(edge) => {
                  editor.selectEdge(edge.id);
                  useDeskStore.getState().setInspectorOpen(true);
                }}
                onPaneClick={editor.clearSelection}
                onMoveStart={handleMoveStart}
                onInit={() => setFlowReady(true)}
                testId="workflow-graph-canvas"
              />
            </div>
            <WorkflowGraphSidePanel
              spec={spec}
              selectedNode={editor.selectedRootNode}
              selectedEdge={editor.selectedRootEdge}
              drillTargets={editor.drillTargets}
              variables={editor.variables}
              agents={agents}
              workflowOptions={workflowOptions}
              issues={issues}
              visibleIssues={editor.currentIssues}
              orgId={orgId}
              readOnly={readOnly}
              onDrill={editor.drillInto}
              onNodeChange={editor.onNodeChange}
              onNodeDelete={editor.onNodeDelete}
              onEdgeLabelChange={editor.onEdgeLabelChange}
              onEdgeDelete={editor.onEdgeDelete}
              onSelectIssue={editor.focusIssue}
              onClearSelection={editor.clearSelection}
              inlineInspector={inlineInspector}
            />
          </div>
        )}
        <WorkflowGraphViewToolbar
          mode={editor.mode}
          onModeChange={editor.setMode}
          rankdir={editor.rankdir}
          onRankdirChange={editor.setRankdir}
          onAutoLayout={editor.autoLayout}
          onFit={editor.fitCanvas}
          readOnly={readOnly}
        />
      </div>
      <WorkflowGraphStatusBar
        crumbs={editor.crumbs}
        onNavigate={(path) => {
          editor.setDrillPath([...path]);
          editor.clearSelection();
        }}
        mode={editor.mode}
        onExpandAll={subflowsAvailable ? editor.expandAllSubflows : undefined}
        onCollapseAll={subflowsAvailable ? editor.collapseAllSubflows : undefined}
        liveActiveNode={editor.mode === 'canvas' ? editor.liveActiveNode : null}
        liveActiveNodeLabel={editor.mode === 'canvas' ? editor.liveActiveNodeLabel : null}
        followingActive={followActive}
        onFocusActive={focusLiveActiveNode}
        nodeCount={currentGraph.nodes.length}
        edgeCount={currentGraph.edges.length}
        errorCount={errorCount}
        warningCount={warningCount}
      />
    </div>
  );
}
