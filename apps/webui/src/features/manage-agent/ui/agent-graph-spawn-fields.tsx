import type { Node } from 'harnesys';
import { Field, FieldLabel } from '@/shared/ui/field';
import { GraphInput } from './agent-graph-input';

export type SpawnNode = Extract<Node, { type: 'control:spawn' }>;

export function SpawnNodeFields({
  node,
  onChange,
}: {
  node: SpawnNode;
  onChange: (node: Node) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor="graph-spawn-calls">Calls (expr)</FieldLabel>
      <GraphInput
        id="graph-spawn-calls"
        value={node.calls}
        onChange={(event) =>
          onChange({
            ...node,
            type: 'control:spawn',
            calls: event.target.value,
          })
        }
      />
    </Field>
  );
}
