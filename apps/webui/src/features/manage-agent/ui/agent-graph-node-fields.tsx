import type { Node, ToolCallBatch } from 'harnesys';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { specByType } from '../model/agent-graph-catalog';
import { fieldHelp, MESSAGES_PATH } from '../model/agent-graph-help';
import type { GraphIssue } from '../model/agent-graph-issues';
import { ConcurrencyField, concurrencyString } from './agent-graph-concurrency-field';
import { ControlNodeFields, isControlNode } from './agent-graph-control-fields';
import { ExprField } from './agent-graph-expr-field';
import type { GraphFieldContext } from './agent-graph-field-context';
import { GraphInput } from './agent-graph-input';
import { IssueList } from './agent-graph-issue-list';
import { JsonNodeEditor } from './agent-graph-json-node-editor';
import { NodeModelFields } from './agent-graph-node-model-fields';
import { RouteNodeFields } from './agent-graph-route-fields';

type FieldIssues = (field: string) => GraphIssue[];
const INLINE_ISSUE_TYPES = new Set(['core:end', 'llm:generate', 'tool:call', 'control:route']);
export interface AgentGraphNodeFieldsProps {
  id: string;
  node: Node;
  onChangeId: (nextId: string) => void;
  onChange: (node: Node) => void;
  primaryNodeId?: string;
  onPrimaryChange?: (id: string | undefined) => void;
  ctx: GraphFieldContext;
  issues: GraphIssue[];
}
export function AgentGraphNodeFields({
  id,
  node,
  onChangeId,
  onChange,
  primaryNodeId,
  onPrimaryChange,
  ctx,
  issues,
}: AgentGraphNodeFieldsProps) {
  const spec = specByType(node.type);
  const base = `graph.nodes.${id}.`;
  const fieldIssues: FieldIssues = (field) =>
    issues.filter((issue) => issue.path?.startsWith(`${base}${field}`));
  const generalIssues = issues.filter(
    (issue) => !INLINE_ISSUE_TYPES.has(node.type) || !issue.path?.startsWith(base),
  );
  return (
    <FieldGroup className="gap-3" data-testid="graph-node-fields">
      {spec ? (
        <div>
          <p className="font-medium text-[12px] leading-4">
            {spec.label}
            <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">{spec.type}</span>
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground leading-snug">
            {spec.description}
          </p>
        </div>
      ) : null}
      <IssueList issues={generalIssues} />
      <Field>
        <FieldLabel htmlFor="graph-node-id" className="text-[11px]">
          Node id
        </FieldLabel>
        <FieldDescription className="text-[10px] leading-snug">
          Name other nodes can refer to, for example as a Goto target.
        </FieldDescription>
        <GraphInput
          id="graph-node-id"
          value={id}
          onChange={(event) => onChangeId(event.target.value)}
          className="font-mono"
        />
      </Field>
      <NodeTypeFields
        id={id}
        node={node}
        onChange={onChange}
        primaryNodeId={primaryNodeId}
        onPrimaryChange={onPrimaryChange}
        ctx={ctx}
        fieldIssues={fieldIssues}
      />
    </FieldGroup>
  );
}
function NodeTypeFields({
  id,
  node,
  onChange,
  primaryNodeId,
  onPrimaryChange,
  ctx,
  fieldIssues,
}: {
  id: string;
  node: Node;
  onChange: (node: Node) => void;
  primaryNodeId?: string;
  onPrimaryChange?: (id: string | undefined) => void;
  ctx: GraphFieldContext;
  fieldIssues: FieldIssues;
}) {
  switch (node.type) {
    case 'core:start':
      return <p className="text-[11px] text-muted-foreground">Start has no settings.</p>;
    case 'core:end':
      return (
        <ExprField
          id="graph-end-output"
          label="Output"
          value={typeof node.output === 'string' ? node.output : ''}
          placeholder="optional"
          help={fieldHelp('core:end', 'output')}
          suggestions={ctx.suggestions('core:end', 'output')}
          issues={fieldIssues('output')}
          onChange={(value) =>
            onChange(value === '' ? { type: 'core:end' } : { type: 'core:end', output: value })
          }
        />
      );
    case 'llm:generate':
      return (
        <>
          <Field data-invalid={fieldIssues('prompt').length > 0 || undefined}>
            <FieldLabel htmlFor="graph-llm-prompt">Prompt</FieldLabel>
            <GraphInput
              id="graph-llm-prompt"
              value={node.prompt}
              aria-invalid={fieldIssues('prompt').length > 0 || undefined}
              onChange={(event) => onChange({ ...node, prompt: event.target.value })}
            />
            <FieldDescription className="text-[10px] leading-snug">
              {fieldHelp('llm:generate', 'prompt')}
            </FieldDescription>
            <IssueList issues={fieldIssues('prompt')} />
          </Field>
          <ExprField
            id="graph-llm-messages"
            label="Messages"
            value={typeof node.messages === 'string' ? node.messages : ''}
            placeholder={MESSAGES_PATH}
            help={fieldHelp('llm:generate', 'messages')}
            suggestions={ctx.suggestions('llm:generate', 'messages')}
            issues={fieldIssues('messages')}
            onChange={(value) => {
              const messages = value.trim();
              const { messages: current, ...rest } = node;
              onChange(messages ? { ...node, messages } : rest);
            }}
          />
          <Field>
            <FieldLabel htmlFor="graph-llm-tools">Tools</FieldLabel>
            <GraphInput
              id="graph-llm-tools"
              value={(node.tools ?? []).join(', ')}
              placeholder="empty = all tools"
              onChange={(event) => {
                const tools = event.target.value
                  .split(',')
                  .map((part) => part.trim())
                  .filter((part) => part.length > 0);
                const { tools: current, ...rest } = node;
                onChange(tools.length > 0 ? { ...node, tools } : rest);
              }}
            />
            <FieldDescription className="text-[10px] leading-snug">
              {fieldHelp('llm:generate', 'tools')}
            </FieldDescription>
          </Field>
          <NodeModelFields
            nodeId={id}
            node={node}
            onChange={onChange}
            primaryNodeId={primaryNodeId}
            onPrimaryChange={onPrimaryChange}
          />
        </>
      );
    case 'control:route':
      return (
        <>
          <RouteNodeFields node={node} onChange={onChange} fieldIssues={fieldIssues} />
          <NodeModelFields nodeId={id} node={node} onChange={onChange} />
        </>
      );
    case 'tool:call': {
      if (!isToolCallBatch(node)) {
        return <JsonNodeEditor node={node} onChange={onChange} />;
      }
      const batch = node;
      return (
        <>
          <ExprField
            id="graph-tool-calls"
            label="Calls"
            value={batch.calls}
            help={fieldHelp('tool:call', 'calls')}
            suggestions={ctx.suggestions('tool:call', 'calls')}
            issues={fieldIssues('calls')}
            onChange={(calls) =>
              onChange({ type: 'tool:call', calls, concurrency: batch.concurrency })
            }
          />
          <ConcurrencyField
            value={concurrencyString(batch.concurrency)}
            onChange={(concurrency) =>
              onChange({ type: 'tool:call', calls: batch.calls, concurrency })
            }
          />
          <FieldDescription className="text-[10px] leading-snug">
            {fieldHelp('tool:call', 'concurrency')}
          </FieldDescription>
        </>
      );
    }
    default:
      return isControlNode(node) ? (
        <ControlNodeFields node={node} onChange={onChange} ctx={ctx} />
      ) : (
        <JsonNodeEditor node={node} onChange={onChange} />
      );
  }
}
function isToolCallBatch(node: Node): node is ToolCallBatch {
  if (node.type !== 'tool:call') {
    return false;
  }
  return 'calls' in node && typeof node.calls === 'string';
}
