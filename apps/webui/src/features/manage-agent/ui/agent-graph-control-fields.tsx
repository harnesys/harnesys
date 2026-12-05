import type { Node } from 'harnesys';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { fieldHelp } from '../model/agent-graph-help';
import {
  INTERRUPT_REASONS,
  inputAsText,
  isInterruptReason,
  parseInputField,
  safeJson,
  tryParseJsonSchema,
  tryParseObject,
} from './agent-graph-control-parse';
import { ExprField } from './agent-graph-expr-field';
import type { GraphFieldContext } from './agent-graph-field-context';
import { MapNodeFields } from './agent-graph-map-fields';
import { SpawnNodeFields } from './agent-graph-spawn-fields';
import { WaitNodeFields } from './agent-graph-wait-fields';

type ControlNode = Extract<
  Node,
  | { type: 'control:assign' }
  | { type: 'control:spawn' }
  | { type: 'control:handoff' }
  | { type: 'control:goto' }
  | { type: 'control:map' }
  | { type: 'control:yield' }
  | { type: 'control:wait' }
  | { type: 'control:interrupt' }
>;
export function isControlNode(node: Node): node is ControlNode {
  return node.type.startsWith('control:') && node.type !== 'control:route';
}
export function ControlNodeFields({
  node,
  onChange,
  ctx,
}: {
  node: ControlNode;
  onChange: (node: Node) => void;
  ctx: GraphFieldContext;
}) {
  switch (node.type) {
    case 'control:assign':
      return (
        <Field>
          <FieldLabel htmlFor="graph-assign-patch">Patch</FieldLabel>
          <FieldDescription className="text-[10px] leading-snug">
            {fieldHelp('control:assign', 'patch')}
          </FieldDescription>
          <Textarea
            id="graph-assign-patch"
            className="min-h-24 font-mono text-xs"
            value={safeJson(node.patch)}
            onChange={(event) => {
              const parsed = tryParseObject(event.target.value);
              if (parsed !== undefined) {
                onChange({ type: 'control:assign', patch: parsed });
              }
            }}
          />
        </Field>
      );
    case 'control:spawn':
      return <SpawnNodeFields node={node} onChange={onChange} ctx={ctx} />;
    case 'control:map':
      return <MapNodeFields node={node} onChange={onChange} ctx={ctx} />;
    case 'control:wait':
      return <WaitNodeFields node={node} onChange={onChange} ctx={ctx} />;
    case 'control:handoff':
      return (
        <>
          <ExprField
            id="graph-handoff-agent"
            label="Agent id"
            value={typeof node.agentId === 'string' ? node.agentId : String(node.agentId)}
            help={fieldHelp('control:handoff', 'agentId')}
            suggestions={ctx.suggestions('control:handoff', 'agentId')}
            onChange={(agentId) =>
              onChange({ type: 'control:handoff', agentId, input: node.input })
            }
          />
          <Field>
            <FieldLabel htmlFor="graph-handoff-input">Input</FieldLabel>
            <FieldDescription className="text-[10px] leading-snug">
              {fieldHelp('control:handoff', 'input')}
            </FieldDescription>
            <Textarea
              id="graph-handoff-input"
              className="min-h-20 font-mono text-xs"
              value={inputAsText(node.input)}
              onChange={(event) =>
                onChange({
                  type: 'control:handoff',
                  agentId: node.agentId,
                  input: parseInputField(event.target.value),
                })
              }
            />
          </Field>
        </>
      );
    case 'control:goto':
      return (
        <ExprField
          id="graph-goto-target"
          label="Target"
          value={typeof node.target === 'string' ? node.target : String(node.target)}
          placeholder="node id"
          help={fieldHelp('control:goto', 'target')}
          suggestions={ctx.suggestions('control:goto', 'target')}
          onChange={(target) => onChange({ type: 'control:goto', target })}
        />
      );
    case 'control:yield':
      return (
        <ExprField
          id="graph-yield-value"
          label="Value"
          value={typeof node.value === 'string' ? node.value : ''}
          placeholder="optional"
          help={fieldHelp('control:yield', 'value')}
          suggestions={ctx.suggestions('control:yield', 'value')}
          onChange={(value) =>
            value.trim()
              ? onChange({ type: 'control:yield', value })
              : onChange({ type: 'control:yield' })
          }
        />
      );
    case 'control:interrupt':
      return (
        <>
          <Field>
            <FieldLabel htmlFor="graph-interrupt-reason">Reason</FieldLabel>
            <FieldDescription className="text-[10px] leading-snug">
              {fieldHelp('control:interrupt', 'reason')}
            </FieldDescription>
            <Select
              value={node.reason}
              onValueChange={(value) => {
                if (value == null || !isInterruptReason(value)) {
                  return;
                }
                onChange({
                  type: 'control:interrupt',
                  reason: value,
                  resumeSchema: node.resumeSchema,
                });
              }}
            >
              <SelectTrigger id="graph-interrupt-reason" className="w-full" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INTERRUPT_REASONS.map((reason) => (
                  <SelectItem key={reason} value={reason}>
                    {reason}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="graph-interrupt-schema">Resume schema</FieldLabel>
            <FieldDescription className="text-[10px] leading-snug">
              {fieldHelp('control:interrupt', 'resumeSchema')}
            </FieldDescription>
            <Textarea
              id="graph-interrupt-schema"
              className="min-h-24 font-mono text-xs"
              value={safeJson(node.resumeSchema)}
              onChange={(event) => {
                const parsed = tryParseJsonSchema(event.target.value);
                if (parsed !== undefined) {
                  onChange({
                    type: 'control:interrupt',
                    reason: node.reason,
                    resumeSchema: parsed,
                  });
                }
              }}
            />
          </Field>
        </>
      );
  }
}
