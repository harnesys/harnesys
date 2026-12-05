import { useReactFlow } from '@xyflow/react';
import { useCallback } from 'react';
import type {
  AgentGraphFlowEdge,
  AgentGraphFlowNode,
  GraphRankdir,
} from '../model/agent-graph-document';
import { withEdgeLabel } from '../model/agent-graph-edge-labels';
import type { Point } from '../model/agent-graph-edge-path';
import type { GraphIssue } from '../model/agent-graph-issues';
import { withAutoLayout } from '../model/agent-graph-layout';
import { edgeSelectionAt } from '../model/agent-graph-selection';
import type { EdgeActions } from './agent-graph-edge-actions';
import type { AgentGraphSelection } from './agent-graph-inspector';

interface CanvasActionsInput {
  nodes: AgentGraphFlowNode[];
  edges: AgentGraphFlowEdge[];
  rankdir: GraphRankdir;
  applyFlow: (nodes: AgentGraphFlowNode[], edges: AgentGraphFlowEdge[]) => void;
  applyLayout: (nodes: AgentGraphFlowNode[], rankdir: GraphRankdir) => void;
  applySelectionMarks: (nodeId: string | undefined, edgeIndex: number | undefined) => void;
}
export function useGraphCanvasActions({
  nodes,
  edges,
  rankdir,
  applyFlow,
  applyLayout,
  applySelectionMarks,
}: CanvasActionsInput) {
  const { fitView, setCenter } = useReactFlow();
  const autoLayout = useCallback(() => {
    applyLayout(withAutoLayout(nodes, edges, rankdir), rankdir);
    requestAnimationFrame(() => {
      void fitView({ padding: 0.2, duration: 200 });
    });
  }, [applyLayout, edges, fitView, nodes, rankdir]);
  const changeRankdir = useCallback(
    (next: GraphRankdir) => {
      applyLayout(
        nodes.map((node) => ({ ...node, data: { ...node.data, rankdir: next } })),
        next,
      );
    },
    [applyLayout, nodes],
  );
  const focusIssue = useCallback(
    (issue: GraphIssue, select: (selection: AgentGraphSelection) => void) => {
      applySelectionMarks(issue.nodeId, issue.edgeIndex);
      if (issue.edgeIndex !== undefined) {
        const picked = edgeSelectionAt(edges, nodes, issue.edgeIndex);
        if (picked) {
          select({ kind: 'edge', ...picked });
        }
        return;
      }
      const node = nodes.find((item) => item.id === issue.nodeId);
      if (!node) {
        return;
      }
      select({ kind: 'node', id: node.id, node: node.data.spec });
      const { width = 160, height = 44 } = node.measured ?? {};
      void setCenter(node.position.x + width / 2, node.position.y + height / 2, {
        zoom: 1,
        duration: 300,
      });
    },
    [applySelectionMarks, edges, nodes, setCenter],
  );
  const selectEdge = useCallback(
    (id: string) =>
      applySelectionMarks(
        undefined,
        edges.findIndex((edge) => edge.id === id),
      ),
    [applySelectionMarks, edges],
  );
  const moveLabel = useCallback(
    (key: string, position: Point) => applyFlow(nodes, withEdgeLabel(edges, key, position)),
    [applyFlow, edges, nodes],
  );
  const edgeActions: EdgeActions = { select: selectEdge, moveLabel };
  return { autoLayout, changeRankdir, focusIssue, edgeActions };
}
