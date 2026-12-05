import '@xyflow/react/dist/style.css';
import { useQuery } from '@tanstack/react-query';
import { ReactFlowProvider, useReactFlow } from '@xyflow/react';
import type { Edge, Node } from 'harnesys';
import { useCallback, useEffect, useRef, useState } from 'react';
import { providersQuery } from '@/shared/api';
import { orgSettingsQuery } from '@/shared/api/org-skills';
import { nextNodeId, specByType } from '../model/agent-graph-catalog';
import {
  type AgentGraphFlowEdge,
  type AgentGraphFlowNode,
  defaultReactGraph,
  ensurePositions,
  fromFlow,
  type GraphRankdir,
  primaryAfterNodes,
  type StudioGraphDocument,
  toFlow,
  withDefaultEdges,
  withDefaultModel,
  withFlowEdge,
} from '../model/agent-graph-document';
import { withEdgeLabels, withoutEdgeLabels } from '../model/agent-graph-edge-labels';
import { suggestionsForField } from '../model/agent-graph-help';
import { graphIssues, sortIssues } from '../model/agent-graph-issues';
import { routeEdges, withAutoLayout } from '../model/agent-graph-layout';
import { refOfModelId } from '../model/agent-graph-model-ref';
import {
  edgeSelectionAt,
  issueSeverityByNode,
  suggestionContextFor,
  withoutIssueMarks,
} from '../model/agent-graph-selection';
import type { AgentToolsDraft } from '../model/agent-tools-payload';
import { AgentGraphCanvas } from './agent-graph-canvas';
import { EdgeActionsContext } from './agent-graph-edge-actions';
import type { AgentGraphSelection } from './agent-graph-inspector';
import { AgentGraphPalette } from './agent-graph-palette';
import { AgentGraphSidePanel } from './agent-graph-side-panel';
import { AgentGraphToolbar } from './agent-graph-toolbar';
import { GraphAgentToolsContext, useGraphAgentTools } from './use-graph-agent-tools';
import { useGraphCanvasActions } from './use-graph-canvas-actions';
export interface AgentGraphPaneProps {
  value?: StudioGraphDocument | null;
  onChange?: (doc: StudioGraphDocument) => void;
  agentName?: string;
  orgId: string;
  agentId: string | null;
  agentTools: AgentToolsDraft;
}
export function AgentGraphPane(props: AgentGraphPaneProps) {
  const agentTools = useGraphAgentTools(props.orgId, props.agentId, props.agentTools);
  return (
    <ReactFlowProvider>
      <GraphAgentToolsContext value={agentTools}>
        <AgentGraphPaneInner {...props} />
      </GraphAgentToolsContext>
    </ReactFlowProvider>
  );
}
function AgentGraphPaneInner({ value, onChange, agentName, orgId }: AgentGraphPaneProps) {
  const providers = useQuery(providersQuery(orgId)).data ?? [];
  const settings = useQuery(orgSettingsQuery(orgId)).data;
  const defaultModelRef = refOfModelId(settings?.defaultModelId ?? '', providers);
  const [initialDoc] = useState(() => ensurePositions(value ?? defaultReactGraph()));
  const [nodes, setNodes] = useState<AgentGraphFlowNode[]>(() => toFlow(initialDoc).nodes);
  const [edges, setEdges] = useState<AgentGraphFlowEdge[]>(() => toFlow(initialDoc).edges);
  const [rankdir, setRankdir] = useState<GraphRankdir>(initialDoc.layout?.rankdir ?? 'TB');
  const [primaryId, setPrimaryId] = useState<string | undefined>(initialDoc.primary);
  const [toolPolicy, setToolPolicy] = useState<'explicit' | undefined>(initialDoc.toolPolicy);
  const [selection, setSelection] = useState<AgentGraphSelection>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const { fitView } = useReactFlow();
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) {
      return;
    }
    seeded.current = true;
    const doc = ensurePositions(value ?? defaultReactGraph());
    onChange?.(doc);
  }, [onChange, value]);
  const issues = sortIssues(graphIssues(fromFlow(nodes, edges, rankdir)));
  const issueByNode = issueSeverityByNode(issues);
  const drawnEdges = withEdgeLabels(routeEdges(edges, nodes, rankdir), nodes, rankdir);
  const decoratedNodes = nodes.map((node) => {
    const issue = issueByNode.get(node.id);
    return issue === undefined ? node : { ...node, data: { ...node.data, issue } };
  });
  const emit = useCallback(
    (
      nextNodes: AgentGraphFlowNode[],
      nextEdges: AgentGraphFlowEdge[],
      nextRankdir: GraphRankdir,
      nextPrimary: string | undefined = primaryId,
      nextToolPolicy: 'explicit' | undefined = toolPolicy,
    ) => {
      const doc = fromFlow(nextNodes, nextEdges, nextRankdir);
      onChange?.({
        ...doc,
        ...(nextPrimary !== undefined ? { primary: nextPrimary } : {}),
        ...(nextToolPolicy !== undefined ? { toolPolicy: nextToolPolicy } : {}),
      });
    },
    [onChange, primaryId, toolPolicy],
  );
  const replaceNodes = useCallback(
    (next: AgentGraphFlowNode[]) => {
      const kept = withoutIssueMarks(next);
      const nextPrimary = primaryAfterNodes(kept, primaryId);
      if (nextPrimary !== primaryId) {
        setPrimaryId(nextPrimary);
      }
      setNodes(kept);
      emit(kept, edges, rankdir, nextPrimary);
    },
    [edges, emit, primaryId, rankdir],
  );
  const applyFlow = useCallback(
    (nextNodes: AgentGraphFlowNode[], nextEdges: AgentGraphFlowEdge[]) => {
      const kept = withoutIssueMarks(nextNodes);
      const nextPrimary = primaryAfterNodes(kept, primaryId);
      setNodes(kept);
      setEdges(nextEdges);
      if (nextPrimary !== primaryId) {
        setPrimaryId(nextPrimary);
      }
      emit(kept, nextEdges, rankdir, nextPrimary);
    },
    [emit, primaryId, rankdir],
  );
  const applyLayout = useCallback(
    (nextNodes: AgentGraphFlowNode[], nextRankdir: GraphRankdir) => {
      const nextEdges = withoutEdgeLabels(edges);
      setNodes(withoutIssueMarks(nextNodes));
      setEdges(nextEdges);
      setRankdir(nextRankdir);
      emit(nextNodes, nextEdges, nextRankdir);
    },
    [edges, emit],
  );
  const applySelectionMarks = useCallback(
    (nodeId: string | undefined, edgeIndex: number | undefined) => {
      setNodes((prev) => prev.map((node) => ({ ...node, selected: node.id === nodeId })));
      setEdges((prev) => prev.map((edge, i) => ({ ...edge, selected: i === edgeIndex })));
    },
    [],
  );
  const { autoLayout, changeRankdir, focusIssue, edgeActions } = useGraphCanvasActions({
    nodes,
    edges,
    rankdir,
    applyFlow,
    applyLayout,
    applySelectionMarks,
  });
  const addNode = useCallback(
    (type: string, position?: { x: number; y: number }) => {
      const catalog = specByType(type);
      if (!catalog) {
        return;
      }
      const id = nextNodeId(
        type,
        nodes.map((node) => node.id),
      );
      const spec = withDefaultModel(catalog.defaults(), defaultModelRef);
      const nextPrimary = primaryId ?? (spec.type === 'llm:generate' ? id : undefined);
      const nextNode: AgentGraphFlowNode = {
        id,
        type: 'agent-graph-node',
        position: position ?? { x: 80 + nodes.length * 24, y: 80 + nodes.length * 16 },
        data: {
          spec,
          rankdir,
          ...(nextPrimary === undefined ? {} : { primary: nextPrimary }),
        },
      };
      const nextEdges = withDefaultEdges(nodes, edges, nextNode);
      const nextNodes = position
        ? [...nodes, nextNode]
        : withAutoLayout([...nodes, nextNode], nextEdges, rankdir);
      setNodes(nextNodes);
      setEdges(nextEdges);
      if (nextPrimary !== primaryId) {
        setPrimaryId(nextPrimary);
      }
      emit(nextNodes, nextEdges, rankdir, nextPrimary);
      setSelection({ kind: 'node', id, node: spec });
      setGuideOpen(false);
    },
    [defaultModelRef, edges, emit, nodes, primaryId, rankdir],
  );
  const onChangeNode = useCallback(
    (id: string, node: Node) => {
      const nextNodes = nodes.map((item) =>
        item.id === id ? { ...item, data: { ...item.data, spec: node } } : item,
      );
      setNodes(nextNodes);
      emit(nextNodes, edges, rankdir);
      setSelection({ kind: 'node', id, node });
    },
    [edges, emit, nodes, rankdir],
  );
  const onRenameNode = useCallback(
    (fromId: string, toId: string) => {
      const trimmed = toId.trim();
      if (trimmed === '' || trimmed === fromId) {
        return;
      }
      if (nodes.some((node) => node.id === trimmed)) {
        return;
      }
      const nextNodes = nodes.map((node) => (node.id === fromId ? { ...node, id: trimmed } : node));
      const nextEdges = edges.map((edge) => ({
        ...edge,
        source: edge.source === fromId ? trimmed : edge.source,
        target: edge.target === fromId ? trimmed : edge.target,
      }));
      const nextPrimary = primaryId === fromId ? trimmed : primaryId;
      if (nextPrimary !== primaryId) {
        setPrimaryId(nextPrimary);
      }
      setNodes(nextNodes);
      setEdges(nextEdges);
      emit(nextNodes, nextEdges, rankdir, nextPrimary);
      const renamed = nextNodes.find((node) => node.id === trimmed);
      if (renamed) {
        setSelection({ kind: 'node', id: trimmed, node: renamed.data.spec });
      }
    },
    [edges, emit, nodes, rankdir, primaryId],
  );
  const onChangeEdge = useCallback(
    (index: number, edge: Edge) => {
      const nextEdges = withFlowEdge(edges, index, edge);
      setEdges(nextEdges);
      emit(nodes, nextEdges, rankdir);
      const picked = edgeSelectionAt(nextEdges, nodes, index);
      if (picked) {
        setSelection({ kind: 'edge', ...picked });
      }
    },
    [edges, emit, nodes, rankdir],
  );
  const onSelectionChange = useCallback(
    ({ nodeIds, edgeIds }: { nodeIds: string[]; edgeIds: string[] }) => {
      if (nodeIds.length === 1) {
        const node = nodes.find((item) => item.id === nodeIds[0]);
        if (node) {
          setSelection({ kind: 'node', id: node.id, node: node.data.spec });
          setGuideOpen(false);
          return;
        }
      }
      const index = edges.findIndex((item) => item.id === edgeIds[0]);
      const picked = edgeIds.length === 1 ? edgeSelectionAt(edges, nodes, index) : undefined;
      if (picked) {
        setSelection({ kind: 'edge', ...picked });
        setGuideOpen(false);
        return;
      }
      setSelection(null);
    },
    [edges, nodes],
  );
  const onPrimaryChange = useCallback(
    (next: string | undefined) => {
      setPrimaryId(next);
      setNodes(nodes.map((node) => ({ ...node, data: { ...node.data, primary: next } })));
      emit(nodes, edges, rankdir, next);
    },
    [edges, emit, nodes, rankdir],
  );
  const buildDocument = useCallback(
    (): StudioGraphDocument => ({
      ...fromFlow(nodes, edges, rankdir),
      ...(primaryId !== undefined ? { primary: primaryId } : {}),
      ...(toolPolicy !== undefined ? { toolPolicy } : {}),
    }),
    [edges, nodes, primaryId, rankdir, toolPolicy],
  );
  const applyDocument = useCallback(
    (doc: StudioGraphDocument) => {
      const prepared = ensurePositions(doc);
      const flow = toFlow(prepared);
      setNodes(flow.nodes);
      setEdges(flow.edges);
      const dir = prepared.layout?.rankdir ?? 'TB';
      setRankdir(dir);
      setPrimaryId(prepared.primary);
      setToolPolicy(prepared.toolPolicy);
      setSelection(null);
      emit(flow.nodes, flow.edges, dir, prepared.primary, prepared.toolPolicy);
      requestAnimationFrame(() => {
        void fitView({ padding: 0.2, duration: 200 });
      });
    },
    [emit, fitView],
  );
  const selectionNodeId = selection?.kind === 'edge' ? selection.edge.from : selection?.id;
  const suggestionContext = suggestionContextFor(nodes, edges, selectionNodeId);
  return (
    <div className="relative min-h-0 w-full min-w-0 flex-1 overflow-hidden rounded-md border border-border">
      <EdgeActionsContext value={edgeActions}>
        <AgentGraphCanvas
          nodes={decoratedNodes}
          edges={drawnEdges}
          onNodesChange={replaceNodes}
          onEdgesChange={(next) => applyFlow(nodes, next)}
          onDropType={addNode}
          onSelectionChange={onSelectionChange}
        />
      </EdgeActionsContext>
      <div className="pointer-events-none absolute inset-0 z-10">
        <AgentGraphToolbar
          agentName={agentName}
          getDocument={buildDocument}
          onImported={applyDocument}
          onApplyTemplate={applyDocument}
          rankdir={rankdir}
          onRankdirChange={changeRankdir}
          onAutoLayout={autoLayout}
        />
        <AgentGraphPalette onAdd={addNode} />
        <div className="pointer-events-auto absolute top-2 right-2 bottom-2 z-10 flex w-72 flex-col overflow-hidden rounded-lg border border-border/80 bg-popover/95 shadow-md backdrop-blur-sm">
          <AgentGraphSidePanel
            selection={selection}
            issues={issues}
            fieldContext={{
              nodes: nodes.map((node) => ({ id: node.id, type: node.data.spec.type })),
              suggestions: (nodeType, field) =>
                suggestionsForField(nodeType, field, suggestionContext),
            }}
            onChangeNode={onChangeNode}
            onRenameNode={onRenameNode}
            onChangeEdge={onChangeEdge}
            primaryNodeId={primaryId}
            onPrimaryChange={onPrimaryChange}
            guideOpen={guideOpen}
            onGuideOpenChange={setGuideOpen}
            onSelectIssue={(issue) => focusIssue(issue, setSelection)}
          />
        </div>
      </div>
    </div>
  );
}
