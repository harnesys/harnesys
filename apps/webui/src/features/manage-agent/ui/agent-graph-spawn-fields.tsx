import type { Node } from 'harnesys';
import { fieldHelp } from '../model/agent-graph-help';
import { ExprField } from './agent-graph-expr-field';
import type { GraphFieldContext } from './agent-graph-field-context';

type SpawnNode = Extract<Node, { type: 'control:spawn' }>;

export function SpawnNodeFields({
  node,
  onChange,
  ctx,
}: {
  node: SpawnNode;
  onChange: (node: Node) => void;
  ctx: GraphFieldContext;
}) {
  return (
    <ExprField
      id="graph-spawn-calls"
      label="Calls"
      value={node.calls}
      help={fieldHelp('control:spawn', 'calls')}
      suggestions={ctx.suggestions('control:spawn', 'calls')}
      onChange={(calls) => onChange({ ...node, type: 'control:spawn', calls })}
    />
  );
}
