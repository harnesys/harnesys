import type { OnMoveStart } from '@xyflow/react';
import { ArrowLeftIcon } from 'lucide-react';
import type { RefObject } from 'react';
import { drillTargetsForNode, WorkflowFlowCanvas } from '@/features/workflows/common';
import { Button } from '@/shared/ui/button';
import type { useWorkflowGraphEditor } from './use-workflow-graph-editor';
import { WORKFLOW_GRAPH_DND_TYPE, WorkflowGraphNodeToolbar } from './workflow-graph-node-toolbar';

type WorkflowGraphEditorController = ReturnType<typeof useWorkflowGraphEditor>;

export interface WorkflowGraphEditorStageProps {
  editor: WorkflowGraphEditorController;
  canvasContainerRef: RefObject<HTMLDivElement | null>;
  readOnly: boolean;
  followActive: boolean;
  liveActiveNodeId: string | null;
  onOpenWorkflow?: (workflowId: string, versionId?: string) => void;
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
  const { canvas, nodes, edges, focusGroup, currentGraph } = editor;
  const canvasActions = {
    toggleInlineSubflow: editor.toggleInlineSubflow,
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
          openNodeInspector(node.id);
        }}
        onNodeDoubleClick={(node) => {
          const descriptor = canvas.model.nodes.find((entry) => entry.id === node.id);
          if (descriptor === undefined) {
            return;
          }
          if (descriptor.node.type === 'subflow') {
            if (onOpenWorkflow !== undefined && descriptor.subflow?.availability !== 'missing') {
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
