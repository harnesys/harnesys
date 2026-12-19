import type { ActorPublic, BoardFlow, BoardFlowWarning, BoardRule } from '@harnesys/contracts';
import type { BoardStatus, IssueLabelRecord } from '@harnesys/studio-shared';
import '@xyflow/react/dist/style.css';
import './board-issue-graph.css';
import {
  applyNodeChanges,
  Background,
  type NodeChange,
  type OnNodeDrag,
  Panel,
  ReactFlow,
  type ReactFlowInstance,
} from '@xyflow/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { useIsMobile } from '@/shared/lib/use-mobile';
import { Sheet, SheetContent } from '@/shared/ui/sheet';
import {
  type BoardFlowIssue,
  type BoardFlowSelection,
  edgeKey,
  GLOBAL_NODE_ID,
  warningRuleIds,
} from '../model/board-flow';
import {
  resolveRuleFocus,
  resolveRuleHighlight,
  resolveWarningFocus,
} from '../model/board-flow-focus';
import { savedBoardFlowPositions, useBoardFlowLayoutStore } from '../model/board-flow-layout.store';
import { useBoardFlowColumnCreate } from '../model/use-board-flow-column-create';
import { BoardFlowAddColumn } from './board-flow-add-column';
import { positionsOf, toCanvasEdges, toCanvasNodes } from './board-flow-canvas-layout';
import { type BoardFlowCanvasEdge, BoardFlowEdgeView } from './board-flow-edge';
import { type BoardFlowCanvasNode, BoardFlowNodeView } from './board-flow-node';
import { BoardFlowPanel } from './board-flow-panel';
import { BoardFlowToolbar } from './board-flow-toolbar';

const NODE_TYPES = { 'board-flow-node': BoardFlowNodeView };
const EDGE_TYPES = { 'board-flow-edge': BoardFlowEdgeView };

export interface FlowCanvasProps {
  boardId: string;
  orgId: string;
  flow: BoardFlow;
  rules: BoardRule[];
  statuses: BoardStatus[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: Department[];
  labels: IssueLabelRecord[];
  issues: BoardFlowIssue[];
  refreshing: boolean;
  onReload: () => void;
}

export function BoardFlowCanvas(props: FlowCanvasProps) {
  const { boardId, orgId, flow, rules, statuses, issues, actors, departments } = props;
  const isMobile = useIsMobile();
  const [panelOpen, setPanelOpen] = useState(false);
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
    if (next !== null && isMobile) {
      setPanelOpen(true);
    }
    setFocusedRuleIds([]);
    setFocusedStatusKeys([]);
    clearHighlights();
  };
  const focusWarning = (warning: BoardFlowWarning) => {
    const focus = resolveWarningFocus(flow, rules, warning);
    setSelection(focus.selection);
    if (isMobile) {
      setPanelOpen(true);
    }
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
  const highlightRules = (ruleIds: string[]) => {
    const focus = resolveRuleHighlight(flow, rules, ruleIds);
    setHighlightedRuleIds(focus.ruleIds);
    setHighlightedStatusKeys(focus.statusKeys);
    fitNodes(focus.fitIds);
  };
  const cardCounts: Record<string, number> = {};
  for (const issue of issues) {
    cardCounts[issue.statusKey] = (cardCounts[issue.statusKey] ?? 0) + 1;
  }
  const focusColumn = useCallback(
    (key: string) => {
      requestAnimationFrame(() => {
        void instance?.fitView({
          nodes: [{ id: key }],
          duration: 450,
          padding: 0.8,
          maxZoom: 1.15,
        });
      });
    },
    [instance],
  );
  const { createColumn } = useBoardFlowColumnCreate({
    orgId,
    boardId,
    statuses,
    nodes: nodes.map((node) => ({ id: node.id, position: node.position })),
    selection,
    onSelect: handleSelect,
    onCreatedNode: focusColumn,
  });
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
  const panelProps = {
    orgId,
    boardId,
    flow,
    selection,
    rules: props.rules,
    issues,
    statuses,
    agents: props.agents,
    actors,
    departments,
    labels: props.labels,
    cardCounts,
    onSelect: handleSelect,
    onWarning: focusWarning,
    onRuleFocus: focusRule,
    onPreviewRules: highlightRules,
  };
  return (
    <div className="flex min-h-0 flex-1" data-testid="board-flow">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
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
            <Panel position="top-left">
              <BoardFlowAddColumn onCreate={(draft) => createColumn(draft)} />
            </Panel>
            <Panel position="top-right">
              <BoardFlowToolbar
                refreshing={props.refreshing}
                onReload={props.onReload}
                onResetLayout={resetLayout}
                onFitView={() => void instance?.fitView({ padding: 0.2, duration: 350 })}
                onTogglePanel={isMobile ? () => setPanelOpen(true) : undefined}
              />
            </Panel>
          </ReactFlow>
        </div>
      </div>
      {isMobile ? (
        <Sheet open={panelOpen} onOpenChange={setPanelOpen}>
          <SheetContent
            side="right"
            showCloseButton={false}
            className="gap-0 p-0"
            style={{ width: '100vw', maxWidth: '100vw' }}
          >
            <BoardFlowPanel {...panelProps} embedded onClose={() => setPanelOpen(false)} />
          </SheetContent>
        </Sheet>
      ) : (
        <BoardFlowPanel {...panelProps} />
      )}
    </div>
  );
}
