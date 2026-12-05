import type { Node } from 'harnesys';
import { XIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { fieldHelp } from '../model/agent-graph-help';
import { ConcurrencyField, concurrencyString } from './agent-graph-concurrency-field';
import { ExprField } from './agent-graph-expr-field';
import type { GraphFieldContext } from './agent-graph-field-context';
import { GraphInput } from './agent-graph-input';

type MapNode = Extract<Node, { type: 'control:map' }>;
const FORBIDDEN_IN_BODY = new Set(['core:end', 'control:map', 'control:handoff']);
export function MapNodeFields({
  node,
  onChange,
  ctx,
}: {
  node: MapNode;
  onChange: (node: Node) => void;
  ctx: GraphFieldContext;
}) {
  const body = node.body;
  const bodyTypes = body.map((id) => ctx.nodes.find((entry) => entry.id === id)?.type);
  const candidates = ctx.nodes.filter(
    (entry) => !body.includes(entry.id) && !FORBIDDEN_IN_BODY.has(entry.type),
  );
  const hasYield = bodyTypes.includes('control:yield');
  const withBody = (next: string[]): MapNode => ({ ...node, type: 'control:map', body: next });
  return (
    <>
      <ExprField
        id="graph-map-items"
        label="Items"
        value={node.items}
        help={fieldHelp('control:map', 'items')}
        suggestions={ctx.suggestions('control:map', 'items')}
        onChange={(items) => onChange({ ...node, type: 'control:map', items })}
      />
      <Field>
        <FieldLabel>Body</FieldLabel>
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp('control:map', 'body')}
        </FieldDescription>
        <ul className="flex flex-col gap-1" data-testid="graph-map-body">
          {body.map((id, index) => (
            <li key={id} className="flex items-center gap-1">
              <span className="font-mono text-[11px]">
                {index + 1}. {id}
              </span>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                className="ml-auto"
                aria-label={`Remove ${id} from map body`}
                onClick={() => {
                  const next = body.filter((item) => item !== id);
                  onChange({
                    ...withBody(next),
                    enter: next.includes(node.enter) ? node.enter : (next[0] ?? ''),
                  });
                }}
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
        <Select
          value=""
          onValueChange={(id) => {
            if (id === null) {
              return;
            }
            if (candidates.some((entry) => entry.id === id)) {
              onChange({ ...withBody([...body, id]), enter: node.enter || id });
            }
          }}
        >
          <SelectTrigger className="w-full" size="sm" aria-label="Add node to map body">
            <SelectValue placeholder="Add a node to the body" />
          </SelectTrigger>
          <SelectContent>
            {candidates.map((entry) => (
              <SelectItem key={entry.id} value={entry.id}>
                {entry.id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!hasYield ? (
          <p className="text-[11px] text-amber-400 leading-snug">
            Add a Yield node last; each worker stops there.
          </p>
        ) : null}
      </Field>
      <Field>
        <FieldLabel htmlFor="graph-map-enter">Enter</FieldLabel>
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp('control:map', 'enter')}
        </FieldDescription>
        <Select
          value={node.enter}
          onValueChange={(enter) => {
            if (enter !== null) {
              onChange({ ...node, type: 'control:map', enter });
            }
          }}
        >
          <SelectTrigger id="graph-map-enter" className="w-full" size="sm">
            <SelectValue placeholder="First body node" />
          </SelectTrigger>
          <SelectContent>
            {body.map((id) => (
              <SelectItem key={id} value={id}>
                {id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <ConcurrencyField
        value={concurrencyString(node.concurrency)}
        onChange={(concurrency) => onChange({ ...node, type: 'control:map', concurrency })}
      />
      <Field>
        <FieldLabel htmlFor="graph-map-instruction">Instruction</FieldLabel>
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp('control:map', 'instruction')}
        </FieldDescription>
        <Textarea
          id="graph-map-instruction"
          className="min-h-20 font-mono text-xs"
          value={node.instruction ?? ''}
          onChange={(event) => {
            const raw = event.target.value;
            if (!raw.trim()) {
              const { instruction: _i, ...rest } = node;
              onChange({ ...rest, type: 'control:map' });
              return;
            }
            onChange({ ...node, type: 'control:map', instruction: raw });
          }}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="graph-map-maxtokens">Max tokens per item</FieldLabel>
        <GraphInput
          id="graph-map-maxtokens"
          inputMode="numeric"
          value={node.maxTokensPerItem !== undefined ? String(node.maxTokensPerItem) : ''}
          placeholder="optional"
          onChange={(event) => {
            const n = Number(event.target.value.trim());
            if (Number.isInteger(n) && n >= 1) {
              onChange({ ...node, type: 'control:map', maxTokensPerItem: n });
              return;
            }
            const { maxTokensPerItem: _m, ...rest } = node;
            onChange({ ...rest, type: 'control:map' });
          }}
        />
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp('control:map', 'maxTokensPerItem')}
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="graph-map-timeout">Timeout ms</FieldLabel>
        <GraphInput
          id="graph-map-timeout"
          inputMode="numeric"
          value={node.timeoutMs !== undefined ? String(node.timeoutMs) : ''}
          placeholder="optional"
          onChange={(event) => {
            const n = Number(event.target.value.trim());
            if (Number.isFinite(n) && n > 0) {
              onChange({ ...node, type: 'control:map', timeoutMs: n });
              return;
            }
            const { timeoutMs: _t, onTimeout: _o, ...rest } = node;
            onChange({ ...rest, type: 'control:map' });
          }}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="graph-map-ontimeout">On timeout</FieldLabel>
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp('control:map', 'onTimeout')}
        </FieldDescription>
        <Select
          value={node.onTimeout ?? 'fail'}
          onValueChange={(value) => {
            if (value !== 'fail' && value !== 'partial') {
              return;
            }
            onChange({ ...node, type: 'control:map', onTimeout: value });
          }}
        >
          <SelectTrigger id="graph-map-ontimeout" className="w-full" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="fail">fail</SelectItem>
            <SelectItem value="partial">partial</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </>
  );
}
