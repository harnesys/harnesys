import type { ActorPublic, BoardFlow, BoardFlowWarning, BoardRule } from '@harnesys/contracts';
import type { BoardStatus, IssueLabelRecord } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import '@xyflow/react/dist/style.css';
import './board-issue-graph.css';
import {
  applyNodeChanges,
  Background,
  type NodeChange,
  type OnNodeDrag,
  ReactFlow,
  type ReactFlowInstance,
} from '@xyflow/react';
import { useEffect, useRef, useState } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { getBoardFlow } from '@/shared/api';
import {
  type BoardFlowSelection,
  edgeKey,
  GLOBAL_NODE_ID,
  warningRuleIds,
} from '../model/board-flow';
import { resolveRuleFocus, resolveWarningFocus } from '../model/board-flow-focus';
import { savedBoardFlowPositions, useBoardFlowLayoutStore } from '../model/board-flow-layout.store';
import { positionsOf, toCanvasEdges, toCanvasNodes } from './board-flow-canvas-layout';
import { type BoardFlowCanvasEdge, BoardFlowEdgeView } from './board-flow-edge';
import { type BoardFlowCanvasNode, BoardFlowNodeView } from './board-flow-node';
import { BoardFlowPanel } from './board-flow-panel';
import { BoardFlowToolbar } from './board-flow-toolbar';
import { openBoardSettingsDialog } from './board-settings-dialog';

const NODE_TYPES = { 'board-flow-node': BoardFlowNodeView };
const EDGE_TYPES = { 'board-flow-edge': BoardFlowEdgeView };

interface FlowCanvasProps {
  boardId: string;
  orgId: string;
  flow: BoardFlow;
  rules: BoardRule[];
  statuses: BoardStatus[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: Department[];
  labels: IssueLabelRecord[];
  issues: { statusKey: string }[];
  refreshing: boolean;
  onReload: () => void;
}

function BoardFlowCanvas(props: FlowCanvasProps) {
  const { boardId, orgId, flow, rules, statuses, issues, actors, departments } = props;
  const [selection, setSelection] = useState<BoardFlowSelection | null>(null);
  const [focusedRuleIds, setFocusedRuleIds] = useState<string[]>([]);
  const [focusedStatusKeys, setFocusedStatusKeys] = useState<string[]>([]);
  const [highlightedRuleIds, setHighlightedRuleIds] = useState<string[]>([]);
  const [highlightedStatusKeys, setHighlightedStatusKeys] = useState<string[]>([]);
  const [instance, setInstance] = useState<ReactFlowInstance<
    BoardFlowCanvasNode,
    BoardFlowCanvasEdge
  > | null>(null);
  const [nodes, setNodes] = useState<BoardFlowCanvasNode[]>(() =>
    toCanvasNodes({
      flow,
      statuses,
      issues,
      actors,
      departments,
      savedPositions: savedBoardFlowPositions(boardId) ?? {},
    }),
  );
  const loadedBoardId = useRef(boardId);
  useEffect(() => {
    const boardChanged = loadedBoardId.current !== boardId;
    loadedBoardId.current = boardId;
    setNodes((current) => {
      const saved = savedBoardFlowPositions(boardId) ?? {};
      const merged = toCanvasNodes({
        flow,
        statuses,
        issues,
        actors,
        departments,
        savedPositions: saved,
      });
      if (boardChanged) {
        return merged;
      }
      const currentById = new Map(current.map((node) => [node.id, node] as const));
      const unchanged =
        merged.length === current.length &&
        merged.every((node) => {
          const existing = currentById.get(node.id);
          if (existing === undefined || existing.position.x !== node.position.x) {
            return false;
          }
          return (
            existing.position.y === node.position.y &&
            JSON.stringify(existing.data) === JSON.stringify(node.data)
          );
        });
      if (unchanged) {
        return current;
      }
      return merged.map((node) => {
        const existing = currentById.get(node.id);
        if (existing === undefined) {
          return node;
        }
        return {
          ...existing,
          ...node,
          position: existing.position,
          ...(existing.measured !== undefined ? { measured: existing.measured } : {}),
        };
      });
    });
  }, [boardId, flow, statuses, issues, actors, departments]);
  useEffect(() => {
    setFocusedRuleIds((current) =>
      current.filter((id) => flow.edges.some((edge) => edge.ruleId === id)),
    );
    setFocusedStatusKeys((current) =>
      current.filter((key) => flow.nodes.some((node) => node.statusKey === key)),
    );
    setHighlightedRuleIds((current) =>
      current.filter((id) => flow.edges.some((edge) => edge.ruleId === id)),
    );
    setHighlightedStatusKeys((current) =>
      current.filter((key) => flow.nodes.some((node) => node.statusKey === key)),
    );
    setSelection((current) => {
      if (current === null) {
        return null;
      }
      if (current.kind === 'node') {
        return flow.nodes.some((node) => node.statusKey === current.id) ? current : null;
      }
      return flow.edges.some((edge) => edge.ruleId === current.id) ? current : null;
    });
  }, [flow]);
  const displayNodes = nodes.map((node) => ({
    ...node,
    selected: selection?.kind === 'node' && selection.id === node.id,
    data: {
      ...node.data,
      focused: focusedStatusKeys.includes(node.id),
      highlighted: highlightedStatusKeys.includes(node.id),
    },
  }));
  const warningRuleSet = new Set(flow.warnings.flatMap((warning) => warningRuleIds(warning)));
  const edges = toCanvasEdges({
    flow,
    nodes: displayNodes,
    selection,
    warningRuleIds: warningRuleSet,
    focusedRuleIds: new Set(focusedRuleIds),
    highlightedRuleIds: new Set(highlightedRuleIds),
  });
  const hasGlobalNode = flow.edges.some((edge) => edge.fromStatusKey === null);
  const fitNodes = (ids: string[]) => {
    const valid = [...new Set(ids)].filter((id) =>
      id === GLOBAL_NODE_ID ? hasGlobalNode : flow.nodes.some((node) => node.statusKey === id),
    );
    if (valid.length === 0) {
      return;
    }
    requestAnimationFrame(() => {
      void instance?.fitView({
        nodes: valid.map((id) => ({ id })),
        duration: 450,
        padding: 0.45,
        maxZoom: 1.15,
      });
    });
  };
  const clearHighlights = () => {
    setHighlightedRuleIds([]);
    setHighlightedStatusKeys([]);
  };
  const handleSelect = (next: BoardFlowSelection | null) => {
    setSelection(next);
    setFocusedRuleIds([]);
    setFocusedStatusKeys([]);
    clearHighlights();
  };
  const focusWarning = (warning: BoardFlowWarning) => {
    const focus = resolveWarningFocus(flow, rules, warning);
    setSelection(focus.selection);
    setFocusedRuleIds(focus.ruleIds);
    setFocusedStatusKeys(focus.statusKeys);
    clearHighlights();
    fitNodes(focus.fitIds);
  };
  const focusRule = (rule: BoardRule) => {
    const focus = resolveRuleFocus(flow, rule);
    setHighlightedRuleIds(focus.ruleIds);
    setHighlightedStatusKeys(focus.statusKeys);
    fitNodes(focus.fitIds);
  };
  const cardCounts: Record<string, number> = {};
  for (const issue of issues) {
    cardCounts[issue.statusKey] = (cardCounts[issue.statusKey] ?? 0) + 1;
  }
  const handleNodesChange = (changes: NodeChange<BoardFlowCanvasNode>[]) => {
    setNodes((current) => applyNodeChanges(changes, current));
  };
  const handleNodeDragStop: OnNodeDrag<BoardFlowCanvasNode> = (_event, _node, dragged) => {
    const positions = positionsOf(nodes);
    for (const item of dragged) {
      positions[item.id] = item.position;
    }
    useBoardFlowLayoutStore.getState().setPositions(boardId, positions);
  };
  const resetLayout = () => {
    useBoardFlowLayoutStore.getState().clear(boardId);
    setNodes(
      toCanvasNodes({
        flow,
        statuses,
        issues,
        actors,
        departments,
        savedPositions: {},
      }),
    );
    requestAnimationFrame(() => {
      void instance?.fitView({ padding: 0.2 });
    });
  };
  return (
    <div className="flex min-h-0 flex-1" data-testid="board-flow">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <BoardFlowToolbar
          flow={flow}
          refreshing={props.refreshing}
          onReload={props.onReload}
          onResetLayout={resetLayout}
          onFitView={() => void instance?.fitView({ padding: 0.2, duration: 350 })}
          onOpenSettings={() => openBoardSettingsDialog(orgId, boardId)}
        />
        <div className="relative min-h-0 flex-1">
          <ReactFlow
            className="board-issue-graph h-full w-full bg-background"
            nodes={displayNodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onInit={setInstance}
            onNodesChange={handleNodesChange}
            onNodeDragStop={handleNodeDragStop}
            onNodeClick={(_, node) => handleSelect({ kind: 'node', id: node.id })}
            onEdgeClick={(_, edge) => {
              const ruleId = flow.edges.find((entry) => edgeKey(entry) === edge.id)?.ruleId;
              if (ruleId !== undefined) {
                handleSelect({ kind: 'edge', id: ruleId });
              }
            }}
            onPaneClick={() => handleSelect(null)}
            nodesDraggable
            nodesConnectable={false}
            elementsSelectable
            deleteKeyCode={null}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.2}
            maxZoom={1.5}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={16} size={1} />
          </ReactFlow>
        </div>
        <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-4 py-2 text-muted-foreground text-xs">
          <span>
            Dashed: settle transition · solid: selected edge · short dash: retry in place · grey:
            disabled · label: outcomes · verdict branch · attempts bound · click an edge for the
            full rule
          </span>
          <span className="ml-auto font-mono text-[10px] text-muted-foreground/70">
            {flow.nodes.length} columns · {flow.edges.length} edges
          </span>
        </footer>
      </div>
      <BoardFlowPanel
        orgId={orgId}
        boardId={boardId}
        flow={flow}
        selection={selection}
        rules={props.rules}
        statuses={statuses}
        agents={props.agents}
        actors={actors}
        departments={departments}
        labels={props.labels}
        cardCounts={cardCounts}
        onSelect={handleSelect}
        onWarning={focusWarning}
        onRuleFocus={focusRule}
      />
    </div>
  );
}

export function BoardFlowDiagram({
  boardId,
  orgId,
  rules,
  statuses,
  agents,
  actors,
  departments,
  labels,
  issues,
}: {
  boardId: string;
  orgId: string;
  rules: BoardRule[];
  statuses: BoardStatus[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: Department[];
  labels: IssueLabelRecord[];
  issues: { statusKey: string }[];
}) {
  const flowQuery = useQuery({
    queryKey: ['orgs', orgId, 'boards', boardId, 'flow'],
    queryFn: () => getBoardFlow(orgId, boardId),
  });
  if (flowQuery.data === undefined) {
    if (flowQuery.isPending) {
      return <FlowMessage text="Reading the board flow…" />;
    }
    return (
      <FlowMessage
        text={`The board flow is unavailable: ${
          flowQuery.error instanceof Error ? flowQuery.error.message : 'request failed'
        }`}
      />
    );
  }
  return (
    <BoardFlowCanvas
      boardId={boardId}
      orgId={orgId}
      flow={flowQuery.data}
      rules={rules}
      statuses={statuses}
      agents={agents}
      actors={actors}
      departments={departments}
      labels={labels}
      issues={issues}
      refreshing={flowQuery.isFetching}
      onReload={() => void flowQuery.refetch()}
    />
  );
}

function FlowMessage({ text }: { text: string }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-center text-muted-foreground text-sm">
      {text}
    </div>
  );
}
