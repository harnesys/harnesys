import type { Edge, Node } from 'harnesys';
import { FieldGroup } from '@/shared/ui/field';
import { specByType } from '../model/agent-graph-catalog';
import { EDGE_WHEN_HELP, suggestionsForField } from '../model/agent-graph-help';
import type { GraphIssue } from '../model/agent-graph-issues';
import { ExprField } from './agent-graph-expr-field';
import type { GraphFieldContext } from './agent-graph-field-context';
import { GraphInput } from './agent-graph-input';
import { JsonNodeEditor } from './agent-graph-json-node-editor';
import { AgentGraphNodeFields } from './agent-graph-node-fields';
export type AgentGraphSelection =
  | {
      kind: 'node';
      id: string;
      node: Node;
    }
  | {
      kind: 'edge';
      index: number;
      sourceType: string | undefined;
      edge: Edge;
    }
  | null;
export interface AgentGraphInspectorProps {
  selection: AgentGraphSelection;
  issues: GraphIssue[];
  fieldContext: GraphFieldContext;
  onChangeNode: (id: string, node: Node) => void;
  onRenameNode: (fromId: string, toId: string) => void;
  onChangeEdge: (index: number, edge: Edge) => void;
  primaryNodeId?: string;
  onPrimaryChange?: (id: string | undefined) => void;
}
export function AgentGraphInspector({
  selection,
  issues,
  fieldContext,
  onChangeNode,
  onRenameNode,
  onChangeEdge,
  primaryNodeId,
  onPrimaryChange,
}: AgentGraphInspectorProps) {
  if (selection == null) {
    return (
      <p className="text-[11px] text-muted-foreground leading-snug">
        Select a node or edge on the canvas to edit it.
      </p>
    );
  }
  if (selection.kind === 'edge') {
    return (
      <EdgeFields
        edge={selection.edge}
        sourceType={selection.sourceType}
        fieldContext={fieldContext}
        issues={issues.filter((issue) => issue.edgeIndex === selection.index)}
        onChange={(edge) => onChangeEdge(selection.index, edge)}
      />
    );
  }
  const known = specByType(selection.node.type) !== undefined;
  return known ? (
    <AgentGraphNodeFields
      key={selection.id}
      id={selection.id}
      node={selection.node}
      onChangeId={(nextId) => onRenameNode(selection.id, nextId)}
      onChange={(next) => onChangeNode(selection.id, next)}
      primaryNodeId={primaryNodeId}
      onPrimaryChange={onPrimaryChange}
      ctx={fieldContext}
      issues={issues.filter((issue) => issue.nodeId === selection.id)}
    />
  ) : (
    <UnknownNodeFields
      id={selection.id}
      node={selection.node}
      onChange={(next) => onChangeNode(selection.id, next)}
      onRename={(nextId) => onRenameNode(selection.id, nextId)}
    />
  );
}
function UnknownNodeFields({
  id,
  node,
  onChange,
  onRename,
}: {
  id: string;
  node: Node;
  onChange: (node: Node) => void;
  onRename: (nextId: string) => void;
}) {
  return (
    <FieldGroup className="gap-2">
      <p className="text-[11px] text-amber-400 leading-snug">
        This node type is not known to Studio. Edit it as JSON.
      </p>
      <JsonNodeEditor node={node} onChange={onChange} />
      <GraphInput
        aria-label="Node id"
        value={id}
        className="font-mono"
        onChange={(event) => onRename(event.target.value)}
      />
    </FieldGroup>
  );
}
function EdgeFields({
  edge,
  sourceType,
  fieldContext,
  issues,
  onChange,
}: {
  edge: Edge;
  sourceType: string | undefined;
  fieldContext: GraphFieldContext;
  issues: GraphIssue[];
  onChange: (edge: Edge) => void;
}) {
  const label = specByType(sourceType ?? '')?.label.toLowerCase();
  return (
    <FieldGroup className="gap-2">
      <div>
        <p className="font-medium text-[12px] leading-4">Edge</p>
        <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
          {edge.from} → {edge.to}
        </p>
      </div>
      <ExprField
        id="graph-edge-when"
        label="Condition"
        value={edge.when ?? ''}
        placeholder={label ? `optional; runs when leaving ${label}` : 'optional'}
        help={EDGE_WHEN_HELP}
        suggestions={suggestionsForField(sourceType, 'when', {
          typesBefore: sourceType ? [sourceType] : [],
          typesInGraph: fieldContext.nodes.map((entry) => entry.type),
          inMapBody: false,
        })}
        issues={issues}
        onChange={(value) => {
          const when = value.trim();
          onChange(
            when ? { from: edge.from, to: edge.to, when } : { from: edge.from, to: edge.to },
          );
        }}
      />
    </FieldGroup>
  );
}
