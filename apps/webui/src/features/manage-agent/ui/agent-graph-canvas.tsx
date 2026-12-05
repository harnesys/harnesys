import './agent-graph-flow.css';
import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  type Connection,
  type EdgeChange,
  type NodeChange,
  ReactFlow,
  useReactFlow,
} from '@xyflow/react';
import { useCallback } from 'react';
import type { AgentGraphFlowEdge, AgentGraphFlowNode } from '../model/agent-graph-document';
import { ROUTE_DEFAULT_HANDLE } from '../model/agent-graph-document';
import { AgentGraphEdge } from './agent-graph-edge';
import { AgentGraphNode } from './agent-graph-node';
import { AGENT_GRAPH_DND_TYPE } from './agent-graph-palette';

const NODE_TYPES = { 'agent-graph-node': AgentGraphNode };
const EDGE_TYPES = { default: AgentGraphEdge };
export interface AgentGraphCanvasProps {
  nodes: AgentGraphFlowNode[];
  edges: AgentGraphFlowEdge[];
  onNodesChange: (nodes: AgentGraphFlowNode[]) => void;
  onEdgesChange: (edges: AgentGraphFlowEdge[]) => void;
  onDropType: (
    type: string,
    position: {
      x: number;
      y: number;
    },
  ) => void;
  onSelectionChange: (selection: { nodeIds: string[]; edgeIds: string[] }) => void;
}
export function AgentGraphCanvas({
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  onDropType,
  onSelectionChange,
}: AgentGraphCanvasProps) {
  const { screenToFlowPosition } = useReactFlow();
  const handleNodesChange = useCallback(
    (changes: NodeChange<AgentGraphFlowNode>[]) => {
      onNodesChange(applyNodeChanges(changes, nodes));
    },
    [nodes, onNodesChange],
  );
  const handleEdgesChange = useCallback(
    (changes: EdgeChange<AgentGraphFlowEdge>[]) => {
      onEdgesChange(applyEdgeChanges(changes, edges));
    },
    [edges, onEdgesChange],
  );
  const isValidConnection = useCallback(
    (connection: Connection | AgentGraphFlowEdge) => {
      const source = nodes.find((node) => node.id === connection.source);
      const target = nodes.find((node) => node.id === connection.target);
      if (!source || !target) {
        return false;
      }
      if (source.data.spec.type === 'core:end') {
        return false;
      }
      if (target.data.spec.type === 'core:start') {
        return false;
      }
      return true;
    },
    [nodes],
  );
  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) {
        return;
      }
      if (!isValidConnection(connection)) {
        return;
      }
      const id = `e-${Date.now()}-${connection.source}-${connection.target}`;
      const source = nodes.find((node) => node.id === connection.source);
      let when: string | undefined;
      if (
        source?.data.spec.type === 'control:route' &&
        typeof connection.sourceHandle === 'string' &&
        connection.sourceHandle.startsWith('route:')
      ) {
        when =
          connection.sourceHandle === ROUTE_DEFAULT_HANDLE
            ? undefined
            : `$output.route = "${connection.sourceHandle.slice('route:'.length)}"`;
      }
      onEdgesChange([
        ...edges,
        {
          id,
          source: connection.source,
          target: connection.target,
          ...(connection.sourceHandle ? { sourceHandle: connection.sourceHandle } : {}),
          ...(connection.targetHandle ? { targetHandle: connection.targetHandle } : {}),
          data: when !== undefined ? { when } : {},
        },
      ]);
    },
    [edges, isValidConnection, nodes, onEdgesChange],
  );
  return (
    <div className="agent-graph-flow absolute inset-0 min-h-0 min-w-0">
      <ReactFlow
        className="h-full w-full bg-background"
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        onConnect={onConnect}
        isValidConnection={isValidConnection}
        deleteKeyCode={['Backspace', 'Delete']}
        fitView
        proOptions={{ hideAttribution: true }}
        onSelectionChange={({ nodes: selectedNodes, edges: selectedEdges }) => {
          onSelectionChange({
            nodeIds: selectedNodes.map((node) => node.id),
            edgeIds: selectedEdges.map((edge) => edge.id),
          });
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={(event) => {
          event.preventDefault();
          const type = event.dataTransfer.getData(AGENT_GRAPH_DND_TYPE);
          if (!type) {
            return;
          }
          const position = screenToFlowPosition({
            x: event.clientX,
            y: event.clientY,
          });
          onDropType(type, position);
        }}
      >
        <Background gap={16} size={1} />
      </ReactFlow>
    </div>
  );
}
