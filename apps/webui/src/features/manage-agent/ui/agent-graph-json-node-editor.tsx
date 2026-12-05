import type { Node } from 'harnesys';
import { Field, FieldLabel } from '@/shared/ui/field';
import { Textarea } from '@/shared/ui/textarea';
import { safeJson } from './agent-graph-control-parse';

export function JsonNodeEditor({ node, onChange }: { node: Node; onChange: (node: Node) => void }) {
  return (
    <Field>
      <FieldLabel htmlFor="graph-node-json">Node (JSON)</FieldLabel>
      <Textarea
        id="graph-node-json"
        className="min-h-40 font-mono text-xs"
        value={safeJson(node)}
        onChange={(event) => {
          const parsed = tryParseNode(event.target.value);
          if (parsed !== undefined) {
            onChange(parsed);
          }
        }}
      />
    </Field>
  );
}
function tryParseNode(raw: string): Node | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      'type' in parsed &&
      typeof (
        parsed as {
          type: unknown;
        }
      ).type === 'string'
    ) {
      return parsed as Node;
    }
  } catch {
    return undefined;
  }
  return undefined;
}
