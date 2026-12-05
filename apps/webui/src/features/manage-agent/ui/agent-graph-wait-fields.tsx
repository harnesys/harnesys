import type { Node } from 'harnesys';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { fieldHelp } from '../model/agent-graph-help';
import { tryParseJsonSchema } from './agent-graph-control-parse';
import { ExprField } from './agent-graph-expr-field';
import type { GraphFieldContext } from './agent-graph-field-context';
import { GraphInput } from './agent-graph-input';

type WaitNode = Extract<Node, { type: 'control:wait' }>;
const HELP = 'control:wait';
export function WaitNodeFields({
  node,
  onChange,
  ctx,
}: {
  node: WaitNode;
  onChange: (node: Node) => void;
  ctx: GraphFieldContext;
}) {
  const sleeping = node.delayMs !== undefined || node.untilMs !== undefined;
  return (
    <>
      <Field>
        <FieldLabel htmlFor="graph-wait-delay">Delay ms</FieldLabel>
        <GraphInput
          id="graph-wait-delay"
          inputMode="numeric"
          value={node.delayMs !== undefined ? String(node.delayMs) : ''}
          placeholder="sleep for"
          onChange={(event) => {
            const n = Number(event.target.value.trim());
            if (Number.isFinite(n) && n >= 1) {
              const { untilMs: _u, timeoutMs: _t, onTimeout: _o, awaitKey: _a, ...rest } = node;
              onChange({ ...rest, type: 'control:wait', delayMs: n });
              return;
            }
            const { delayMs: _d, ...rest } = node;
            onChange({ ...rest, type: 'control:wait' });
          }}
        />
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp(HELP, 'delayMs')}
        </FieldDescription>
      </Field>
      <ExprField
        id="graph-wait-until"
        label="Until ms"
        value={typeof node.untilMs === 'string' ? node.untilMs : ''}
        placeholder="optional"
        help={fieldHelp(HELP, 'untilMs')}
        suggestions={ctx.suggestions(HELP, 'untilMs')}
        onChange={(value) => {
          if (!value.trim()) {
            const { untilMs: _u, ...rest } = node;
            onChange({ ...rest, type: 'control:wait' });
            return;
          }
          const { delayMs: _d, timeoutMs: _t, onTimeout: _o, awaitKey: _a, ...rest } = node;
          onChange({ ...rest, type: 'control:wait', untilMs: value });
        }}
      />
      <ExprField
        id="graph-wait-await"
        label="Await key"
        value={typeof node.awaitKey === 'string' ? node.awaitKey : ''}
        placeholder="state path of the signal"
        help={fieldHelp(HELP, 'awaitKey')}
        suggestions={ctx.suggestions(HELP, 'awaitKey')}
        onChange={(value) => {
          if (!value.trim()) {
            const { awaitKey: _a, ...rest } = node;
            onChange({ ...rest, type: 'control:wait' });
            return;
          }
          const { delayMs: _d, untilMs: _u, ...rest } = node;
          onChange({ ...rest, type: 'control:wait', awaitKey: value });
        }}
      />
      {node.awaitKey !== undefined && node.timeoutMs === undefined ? (
        <p className="text-[11px] text-amber-400 leading-snug">
          Await key needs Timeout ms, otherwise the run fails when it reaches this node.
        </p>
      ) : null}
      <Field>
        <FieldLabel htmlFor="graph-wait-timeout">Timeout ms</FieldLabel>
        <GraphInput
          id="graph-wait-timeout"
          inputMode="numeric"
          value={node.timeoutMs !== undefined ? String(node.timeoutMs) : ''}
          placeholder="optional"
          onChange={(event) => {
            const n = Number(event.target.value.trim());
            if (Number.isFinite(n) && n >= 1) {
              const { delayMs: _d, untilMs: _u, ...rest } = node;
              onChange({ ...rest, type: 'control:wait', timeoutMs: n });
              return;
            }
            const { timeoutMs: _t, onTimeout: _o, ...rest } = node;
            onChange({ ...rest, type: 'control:wait' });
          }}
        />
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp(HELP, 'timeoutMs')}
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="graph-wait-ontimeout">On timeout</FieldLabel>
        <Select
          value={node.onTimeout ?? 'fail'}
          onValueChange={(value) => {
            if (value !== 'fail' && value !== 'continue' && value !== 'interrupt') {
              return;
            }
            onChange({ ...node, type: 'control:wait', onTimeout: value });
          }}
        >
          <SelectTrigger id="graph-wait-ontimeout" className="w-full" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="fail">fail</SelectItem>
            <SelectItem value="continue">continue</SelectItem>
            <SelectItem value="interrupt">interrupt</SelectItem>
          </SelectContent>
        </Select>
        <FieldDescription className="text-[10px] leading-snug">
          fail ends the run, continue moves on, interrupt pauses for a person.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="graph-wait-schema">Resume schema</FieldLabel>
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp(HELP, 'resumeSchema')}
        </FieldDescription>
        <Textarea
          id="graph-wait-schema"
          className="min-h-20 font-mono text-xs"
          value={JSON.stringify(node.resumeSchema ?? { type: 'object' }, null, 2)}
          onChange={(event) => {
            const parsed = tryParseJsonSchema(event.target.value);
            if (parsed !== undefined) {
              const { delayMs: _d, untilMs: _u, ...rest } = node;
              onChange({ ...rest, type: 'control:wait', resumeSchema: parsed });
            }
          }}
        />
      </Field>
      {sleeping ? (
        <p className="text-[10px] text-muted-foreground leading-snug">
          Sleep mode: the run pauses for Delay or Until. Timeout is not allowed in this mode.
        </p>
      ) : null}
    </>
  );
}
