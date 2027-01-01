import type { OnMoveStart } from '@xyflow/react';
import type { RefObject } from 'react';
import {
  resolveWorkflowNodeNavigation,
  type WorkflowDrillStep,
  WorkflowFlowCanvas,
} from '@/features/workflows/common';
import type { useWorkflowGraphEditor } from './use-workflow-graph-editor';
import { WORKFLOW_GRAPH_DND_TYPE, WorkflowGraphNodeToolbar } from './workflow-graph-node-toolbar';

type WorkflowGraphEditorController = ReturnType<typeof useWorkflowGraphEditor>;

export interface WorkflowGraphEditorStageProps {
  editor: WorkflowGraphEditorController;
  canvasContainerRef: RefObject<HTMLDivElement | null>;
  readOnly: boolean;
  followActive: boolean;
  liveActiveNodeId: string | null;
  onOpenWorkflow?: (
    workflowId: string,
    versionId?: string,
    drillPath?: readonly WorkflowDrillStep[],
  ) => void;
  onMoveStart: OnMoveStart;
  onInit: () => void;
  openNodeInspector: (nodeId: string) => void;
  openEdgeInspector: (edgeId: string) => void;
}

export function WorkflowGraphEditorStage({
  editor,
  canvasContainerRef,
  readOnly,
  followActive,
  liveActiveNodeId,
  onOpenWorkflow,
  onMoveStart,
  onInit,
  openNodeInspector,
  openEdgeInspector,
}: WorkflowGraphEditorStageProps) {
  const { canvas, nodes, edges, currentGraph } = editor;
  const canvasActions = {
    toggleInlinePath: editor.toggleInlinePath,
    ...(onOpenWorkflow === undefined ? {} : { openSubflow: onOpenWorkflow }),
  };
  return (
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
      {readOnly ? null : <WorkflowGraphNodeToolbar onAdd={(type) => editor.addNode(type)} />}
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
          openNodeInspector(node.id);
        }}
        onNodeDoubleClick={(node) => {
          const descriptor = canvas.model.nodes.find((entry) => entry.id === node.id);
          if (descriptor === undefined) {
            return;
          }
          if (editor.workflowId === undefined) {
            editor.selectNode(node.id);
            return;
          }
          const navigation = resolveWorkflowNodeNavigation({
            graph: currentGraph,
            workflowId: editor.workflowId,
            baseDrillPath: editor.drillPath,
            ...(editor.subflowCatalog === undefined ? {} : { catalog: editor.subflowCatalog }),
            nodeId: descriptor.node.id,
            inlinePath: descriptor.path,
          });
          if (navigation?.kind === 'subflow') {
            if (onOpenWorkflow !== undefined && descriptor.subflow?.availability !== 'missing') {
              onOpenWorkflow(navigation.workflowId, navigation.versionId, []);
            } else {
              editor.selectNode(node.id);
            }
            return;
          }
          if (navigation?.kind === 'container') {
            if (navigation.workflowId === editor.workflowId) {
              editor.drillTo(navigation.drillPath);
            } else if (onOpenWorkflow !== undefined) {
              onOpenWorkflow(navigation.workflowId, undefined, navigation.drillPath);
            } else {
              editor.selectNode(node.id);
            }
            return;
          }
          editor.selectNode(node.id);
        }}
        onEdgeClick={(edge) => {
          openEdgeInspector(edge.id);
        }}
        onPaneClick={editor.clearSelection}
        onMoveStart={onMoveStart}
        onInit={onInit}
        testId="workflow-graph-canvas"
      />
    </div>
  );
}
