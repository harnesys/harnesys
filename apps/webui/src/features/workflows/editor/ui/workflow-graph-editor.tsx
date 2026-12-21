import type { WorkflowSpec } from '@harnesys/contracts';
import { ReactFlowProvider } from '@xyflow/react';
import { ArrowLeftIcon } from 'lucide-react';
import {
  drillTargetsForNode,
  type WorkflowCanvasIssueInput,
  WorkflowFlowCanvas,
  type WorkflowSubflowCatalog,
} from '@/features/workflows/common';
import { Button } from '@/shared/ui/button';
import type { WorkflowAgentOption, WorkflowOption } from '../model/workflow-editor-types';
import { useWorkflowGraphEditor } from './use-workflow-graph-editor';
import { WORKFLOW_GRAPH_DND_TYPE, WorkflowGraphPalette } from './workflow-graph-palette';
import { WorkflowGraphSidePanel } from './workflow-graph-side-panel';
import { WorkflowGraphToolbar } from './workflow-graph-toolbar';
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
}: WorkflowGraphEditorProps) {
  const editor = useWorkflowGraphEditor({
    ...(workflowId === undefined ? {} : { workflowId }),
    spec,
    onChange,
    issues,
    agents,
    ...(subflowCatalog === undefined ? {} : { subflowCatalog }),
    ...(onOpenWorkflow === undefined ? {} : { onOpenWorkflow }),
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
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-graph-editor">
      <WorkflowGraphToolbar
        crumbs={editor.crumbs}
        onNavigate={(path) => {
          editor.setDrillPath([...path]);
          editor.clearSelection();
        }}
        mode={editor.mode}
        onModeChange={editor.setMode}
        rankdir={editor.rankdir}
        onRankdirChange={editor.setRankdir}
        onAutoLayout={editor.autoLayout}
        onFit={editor.fitCanvas}
        onExpandAll={subflowsAvailable ? editor.expandAllSubflows : undefined}
        onCollapseAll={subflowsAvailable ? editor.collapseAllSubflows : undefined}
        readOnly={readOnly}
      />
      {editor.mode === 'json' ? (
        <WorkflowJsonTab
          spec={spec}
          onChange={(next) => {
            onChange(next);
            editor.clearSelection();
          }}
        />
      ) : (
        <div className="flex min-h-0 flex-1">
          <div
            className="relative min-h-0 min-w-0 flex-1"
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes(WORKFLOW_GRAPH_DND_TYPE)) {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
              }
            }}
            onDrop={editor.handleDrop}
          >
            {readOnly ? null : <WorkflowGraphPalette onAdd={(type) => editor.addNode(type)} />}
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
              onNodeClick={(node) => editor.selectNode(node.id)}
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
              onEdgeClick={(edge) => editor.selectEdge(edge.id)}
              onPaneClick={editor.clearSelection}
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
            graphNodes={currentGraph.nodes}
            orgId={orgId}
            readOnly={readOnly}
            onDrill={editor.drillInto}
            onNodeChange={editor.onNodeChange}
            onNodeDelete={editor.onNodeDelete}
            onEdgeLabelChange={editor.onEdgeLabelChange}
            onEdgeDelete={editor.onEdgeDelete}
            onSelectNode={(nodeId) => editor.selectNode(nodeId)}
            onClearSelection={editor.clearSelection}
            inlineInspector={inlineInspector}
          />
        </div>
      )}
    </div>
  );
}
