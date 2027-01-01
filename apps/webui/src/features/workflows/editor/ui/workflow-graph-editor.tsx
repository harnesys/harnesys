// biome-ignore-all lint/style/noExcessiveLinesPerFile: editor wiring keeps live viewport, inline inspector and toolbar together
import type { WorkflowDefinition, WorkflowSpec } from '@harnesys/contracts';
import { type OnMoveStart, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useDeskStore } from '@/features/desk/model/desk.store';
import type { WorkflowDrillStep } from '@/features/workflows/common';
import {
  estimateWorkflowNodeSize,
  isWorkflowBodyContainer,
  type WorkflowCanvasEdge,
  type WorkflowCanvasIssueInput,
  type WorkflowCanvasNode,
  type WorkflowSubflowCatalog,
} from '@/features/workflows/common';
import type { WorkflowAncestor } from '@/features/workflows/library';
import {
  focusRunGraphViewportOnRect,
  RUN_GRAPH_MAX_ZOOM,
  RUN_GRAPH_MIN_ZOOM,
} from '@/features/workflows/runs/model/run-viewport';
import type { WorkflowGraphEditorLiveInput } from '../model/use-workflow-editor-live-view';
import { availableWorkflowVariables } from '../model/workflow-editor-model';
import type { WorkflowAgentOption, WorkflowOption } from '../model/workflow-editor-types';
import { resolveWorkflowInlineSpec } from '../model/workflow-inline-spec';
import { useWorkflowGraphEditor } from './use-workflow-graph-editor';
import type { DetailTab } from './workflow-detail-helpers';
import { WorkflowGraphEditorStage } from './workflow-graph-editor-stage';
import { WorkflowGraphSidePanel } from './workflow-graph-side-panel';
import { WorkflowGraphStatusBar } from './workflow-graph-status-bar';
import { WorkflowGraphViewToolbar } from './workflow-graph-toolbar';
import { WorkflowInlineInspector } from './workflow-inline-inspector';
import { WorkflowJsonTab } from './workflow-json-tab';

export interface WorkflowGraphEditorProps {
  orgId: string;
  workflowId?: string;
  definition: WorkflowDefinition;
  spec: WorkflowSpec;
  onChange: (spec: WorkflowSpec) => void;
  issues: readonly WorkflowCanvasIssueInput[];
  agents: readonly WorkflowAgentOption[];
  workflowOptions: readonly WorkflowOption[];
  subflowCatalog?: WorkflowSubflowCatalog;
  onOpenWorkflow?: (
    workflowId: string,
    versionId?: string,
    drillPath?: readonly WorkflowDrillStep[],
  ) => void;
  readOnly?: boolean;
  live?: WorkflowGraphEditorLiveInput;
  active?: boolean;
  inspectorActive?: boolean;
  workflowAncestors?: readonly WorkflowAncestor[];
  focusRequest?: WorkflowCanvasIssueInput | null;
  onFocusRequestHandled?: () => void;
  overviewRequest?: number;
  onOverviewRequestHandled?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  viewTab: DetailTab;
  onViewTabChange: (tab: DetailTab) => void;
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
  definition,
  spec,
  onChange,
  issues,
  agents,
  workflowOptions,
  subflowCatalog,
  onOpenWorkflow,
  readOnly = false,
  live,
  active = true,
  inspectorActive = true,
  workflowAncestors,
  focusRequest,
  onFocusRequestHandled,
  overviewRequest,
  onOverviewRequestHandled,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  viewTab,
  onViewTabChange,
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
  const { currentGraph, inlineNodeSelection, inlineEdgeSelection } = editor;
  const flow = useReactFlow<WorkflowCanvasNode, WorkflowCanvasEdge>();
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [flowReady, setFlowReady] = useState(false);
  const [followActive, setFollowActive] = useState(true);
  const lastFocusedRef = useRef<string | null>(null);
  const liveActiveNodeId = editor.liveActiveNode?.nodeId ?? null;

  useLayoutEffect(() => {
    lastFocusedRef.current = null;
    if (!active || editor.mode !== 'canvas') {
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
  }, [editor.mode, active]);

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
  const focusIssueRef = useRef(editor.focusIssue);
  const clearSelectionRef = useRef(editor.clearSelection);
  const handleFocusRequestRef = useRef(onFocusRequestHandled);
  const handleOverviewRequestRef = useRef(onOverviewRequestHandled);
  focusIssueRef.current = editor.focusIssue;
  clearSelectionRef.current = editor.clearSelection;
  handleFocusRequestRef.current = onFocusRequestHandled;
  handleOverviewRequestRef.current = onOverviewRequestHandled;
  useEffect(() => {
    if (focusRequest === null || focusRequest === undefined) {
      return;
    }
    focusIssueRef.current(focusRequest);
    useDeskStore.getState().setInspectorOpen(true);
    handleFocusRequestRef.current?.();
  }, [focusRequest]);
  useEffect(() => {
    if (overviewRequest === undefined || overviewRequest <= 0) {
      return;
    }
    clearSelectionRef.current();
    useDeskStore.getState().setInspectorOpen(true);
    handleOverviewRequestRef.current?.();
  }, [overviewRequest]);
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
  const inlineGroupsAvailable = currentGraph.nodes.some(
    (node) => node.type === 'subflow' || isWorkflowBodyContainer(node),
  );
  const inlineNodeSpec =
    inlineNodeSelection === undefined
      ? null
      : resolveWorkflowInlineSpec({
          spec,
          graph: currentGraph,
          ...(subflowCatalog === undefined ? {} : { catalog: subflowCatalog }),
          path: inlineNodeSelection.node.path,
        });
  const inlineVariables =
    inlineNodeSpec === null ? [] : availableWorkflowVariables(inlineNodeSpec, []);
  const inlineInspector =
    inlineNodeSelection === undefined && inlineEdgeSelection === undefined ? undefined : (
      <WorkflowInlineInspector
        {...(inlineNodeSelection === undefined ? {} : { selection: inlineNodeSelection })}
        {...(inlineEdgeSelection === undefined ? {} : { edgeSelection: inlineEdgeSelection })}
        {...(inlineNodeSpec === null ? {} : { nodeSpec: inlineNodeSpec })}
        variables={inlineVariables}
        agents={agents}
        workflowOptions={workflowOptions}
        orgId={orgId}
        {...(onOpenWorkflow === undefined ? {} : { onOpenSubflow: onOpenWorkflow })}
        onClose={editor.clearSelection}
      />
    );
  const errorCount = issues.filter((issue) => (issue.severity ?? 'error') === 'error').length;
  const warningCount = issues.length - errorCount;
  const showOverview = () => {
    editor.clearSelection();
    useDeskStore.getState().setInspectorOpen(true);
  };
  const openNodeInspector = (nodeId: string) => {
    editor.selectNode(nodeId);
    useDeskStore.getState().setInspectorOpen(true);
  };
  const openEdgeInspector = (edgeId: string) => {
    editor.selectEdge(edgeId);
    useDeskStore.getState().setInspectorOpen(true);
  };
  if (!active) {
    return null;
  }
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
            <WorkflowGraphEditorStage
              editor={editor}
              canvasContainerRef={canvasContainerRef}
              readOnly={readOnly}
              followActive={followActive}
              liveActiveNodeId={liveActiveNodeId}
              {...(onOpenWorkflow === undefined ? {} : { onOpenWorkflow })}
              onMoveStart={handleMoveStart}
              onInit={() => setFlowReady(true)}
              openNodeInspector={openNodeInspector}
              openEdgeInspector={openEdgeInspector}
            />
          </div>
        )}
        <WorkflowGraphSidePanel
          definition={definition}
          spec={spec}
          selectedNode={editor.mode === 'canvas' ? editor.selectedRootNode : null}
          selectedEdge={editor.mode === 'canvas' ? editor.selectedRootEdge : null}
          variables={editor.variables}
          agents={agents}
          workflowOptions={workflowOptions}
          issues={issues}
          visibleIssues={editor.currentIssues}
          orgId={orgId}
          readOnly={readOnly}
          active={inspectorActive}
          onNodeChange={editor.onNodeChange}
          onNodeDelete={editor.onNodeDelete}
          onEdgeLabelChange={editor.onEdgeLabelChange}
          onEdgeDelete={editor.onEdgeDelete}
          onSelectIssue={editor.focusIssue}
          onClearSelection={editor.clearSelection}
          inlineInspector={editor.mode === 'canvas' ? inlineInspector : undefined}
        />
        <WorkflowGraphViewToolbar
          mode={editor.mode}
          onModeChange={editor.setMode}
          rankdir={editor.rankdir}
          onRankdirChange={editor.setRankdir}
          onAutoLayout={editor.autoLayout}
          onFit={editor.fitCanvas}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={onUndo}
          onRedo={onRedo}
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
        onExpandAll={inlineGroupsAvailable ? editor.expandAllInline : undefined}
        onCollapseAll={inlineGroupsAvailable ? editor.collapseAllInline : undefined}
        liveActiveNode={editor.mode === 'canvas' ? editor.liveActiveNode : null}
        liveActiveNodeLabel={editor.mode === 'canvas' ? editor.liveActiveNodeLabel : null}
        followingActive={followActive}
        onFocusActive={focusLiveActiveNode}
        nodeCount={currentGraph.nodes.length}
        edgeCount={currentGraph.edges.length}
        errorCount={errorCount}
        warningCount={warningCount}
        onShowOverview={showOverview}
        {...(workflowAncestors === undefined ? {} : { workflowAncestors })}
        {...(onOpenWorkflow === undefined ? {} : { onOpenWorkflow })}
        tab={viewTab}
        onTabChange={onViewTabChange}
      />
    </div>
  );
}
