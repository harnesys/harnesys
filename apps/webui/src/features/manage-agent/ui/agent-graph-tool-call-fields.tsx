import type { Node, ToolCallBatch, ToolCallFixed } from 'harnesys';
import { PlusIcon, XIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Switch } from '@/shared/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import { fieldHelp } from '../model/agent-graph-help';
import type { GraphIssue } from '../model/agent-graph-issues';
import { firstCallableTool, type GraphAgentTools } from '../model/agent-graph-node-tools';
import {
  argRows,
  defaultApproval,
  isToolCallBatch,
  rowsToArgs,
  type ToolArgRow,
  type ToolCallApproval,
  type ToolCallMode,
  toToolCallBatch,
  toToolCallFixed,
  withApproval,
} from '../model/agent-graph-tool-call';
import { ConcurrencyField, concurrencyString } from './agent-graph-concurrency-field';
import { ExprField } from './agent-graph-expr-field';
import type { GraphFieldContext } from './agent-graph-field-context';
import { GraphInput } from './agent-graph-input';
import { IssueList } from './agent-graph-issue-list';
import { AgentToolPicker } from './agent-graph-tool-picker';
import { useGraphAgentToolsContext } from './use-graph-agent-tools';

const HELP = 'tool:call';

export function ToolCallNodeFields({
  node,
  onChange,
  ctx,
  fieldIssues,
}: {
  node: ToolCallBatch | ToolCallFixed;
  onChange: (node: Node) => void;
  ctx: GraphFieldContext;
  fieldIssues: (field: string) => GraphIssue[];
}) {
  const agent = useGraphAgentToolsContext();
  const batch = isToolCallBatch(node);
  const mode: ToolCallMode = batch ? 'batch' : 'fixed';
  const switchMode = (next: ToolCallMode) => {
    if (next === mode) {
      return;
    }
    onChange(batch ? toToolCallFixed(node, firstCallableTool(agent.tools)) : toToolCallBatch(node));
  };
  return (
    <>
      <Field>
        <FieldLabel>Mode</FieldLabel>
        <ToggleGroup
          variant="segment"
          size="sm"
          aria-label="Tool call mode"
          data-testid="graph-tool-call-mode"
          value={[mode]}
          onValueChange={(next) => {
            const item = next[0];
            if (item === 'batch' || item === 'fixed') {
              switchMode(item);
            }
          }}
        >
          <ToggleGroupItem value="batch">Calls from the model</ToggleGroupItem>
          <ToggleGroupItem value="fixed">Fixed tool call</ToggleGroupItem>
        </ToggleGroup>
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp(HELP, 'mode')}
        </FieldDescription>
      </Field>
      {batch ? (
        <BatchFields node={node} onChange={onChange} ctx={ctx} fieldIssues={fieldIssues} />
      ) : (
        <FixedFields node={node} onChange={onChange} ctx={ctx} fieldIssues={fieldIssues} />
      )}
    </>
  );
}

function BatchFields({
  node,
  onChange,
  ctx,
  fieldIssues,
}: {
  node: ToolCallBatch;
  onChange: (node: Node) => void;
  ctx: GraphFieldContext;
  fieldIssues: (field: string) => GraphIssue[];
}) {
  return (
    <>
      <ExprField
        id="graph-tool-calls"
        label="Calls"
        value={node.calls}
        help={fieldHelp(HELP, 'calls')}
        suggestions={ctx.suggestions(HELP, 'calls')}
        issues={fieldIssues('calls')}
        onChange={(calls) => onChange({ ...node, calls })}
      />
      <ConcurrencyField
        value={concurrencyString(node.concurrency)}
        onChange={(concurrency) => onChange({ ...node, concurrency })}
      />
      <FieldDescription className="text-[10px] leading-snug">
        {fieldHelp(HELP, 'concurrency')}
      </FieldDescription>
      <ApprovalFields node={node} onChange={onChange} />
    </>
  );
}

function ApprovalFields({
  node,
  onChange,
}: {
  node: ToolCallBatch;
  onChange: (node: Node) => void;
}) {
  const approval = node.approve;
  const setApproval = (next: ToolCallApproval | undefined) => onChange(withApproval(node, next));
  return (
    <FieldGroup className="gap-2">
      <Field>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor="graph-tool-approve">Ask before running</FieldLabel>
          <Switch
            id="graph-tool-approve"
            checked={approval !== undefined}
            onCheckedChange={(checked) => setApproval(checked ? defaultApproval() : undefined)}
          />
        </div>
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp(HELP, 'approve')}
        </FieldDescription>
      </Field>
      {approval ? (
        <>
          <Field>
            <FieldLabel>Tools to approve</FieldLabel>
            <AgentToolPicker
              testId="graph-tool-approve-tools"
              value={approval.tools ?? []}
              onChange={(tools) => setApproval({ ...approval, tools })}
            />
            <FieldDescription className="text-[10px] leading-snug">
              {fieldHelp(HELP, 'approve.tools')}
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="graph-tool-approve-reason">Reason</FieldLabel>
            <GraphInput
              id="graph-tool-approve-reason"
              value={approval.reason ?? ''}
              placeholder="Why a person must approve these calls"
              onChange={(event) => setApproval({ ...approval, reason: event.target.value })}
            />
            <FieldDescription className="text-[10px] leading-snug">
              {fieldHelp(HELP, 'approve.reason')}
            </FieldDescription>
          </Field>
        </>
      ) : null}
    </FieldGroup>
  );
}

function FixedFields({
  node,
  onChange,
  ctx,
  fieldIssues,
}: {
  node: ToolCallFixed;
  onChange: (node: Node) => void;
  ctx: GraphFieldContext;
  fieldIssues: (field: string) => GraphIssue[];
}) {
  const agent = useGraphAgentToolsContext();
  return (
    <>
      <FixedToolField node={node} agent={agent} onChange={onChange} />
      <ArgsField node={node} onChange={onChange} ctx={ctx} fieldIssues={fieldIssues} />
    </>
  );
}

function FixedToolField({
  node,
  agent,
  onChange,
}: {
  node: ToolCallFixed;
  agent: GraphAgentTools;
  onChange: (node: Node) => void;
}) {
  const fallback = agent.status === 'unsaved' || agent.status === 'unavailable';
  const listed = agent.tools.some((tool) => tool.name === node.name);
  return (
    <Field>
      <FieldLabel htmlFor="graph-tool-name">Tool</FieldLabel>
      {fallback ? (
        <GraphInput
          id="graph-tool-name"
          className="font-mono"
          value={node.name}
          placeholder="tool name"
          onChange={(event) => onChange({ ...node, name: event.target.value })}
        />
      ) : (
        <Select
          value={node.name}
          onValueChange={(value) => {
            if (value != null) {
              onChange({ ...node, name: value });
            }
          }}
        >
          <SelectTrigger id="graph-tool-name" className="w-full" size="sm">
            <SelectValue placeholder="Choose a tool" />
          </SelectTrigger>
          <SelectContent>
            {node.name !== '' && !listed ? (
              <SelectItem value={node.name}>{node.name} (not available to this agent)</SelectItem>
            ) : null}
            {agent.tools.map((tool) => (
              <SelectItem
                key={tool.name}
                value={tool.name}
                disabled={!tool.callable}
                title={tool.callable ? tool.description : (tool.unavailableReason ?? undefined)}
              >
                {tool.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <FieldDescription className="text-[10px] leading-snug">
        {fieldHelp(HELP, 'name')}
      </FieldDescription>
    </Field>
  );
}

function ArgsField({
  node,
  onChange,
  ctx,
  fieldIssues,
}: {
  node: ToolCallFixed;
  onChange: (node: Node) => void;
  ctx: GraphFieldContext;
  fieldIssues: (field: string) => GraphIssue[];
}) {
  const rows = argRows(node.args);
  const update = (next: ToolArgRow[]) => onChange({ ...node, args: rowsToArgs(next, node.args) });
  const patch = (index: number, patchRow: Partial<ToolArgRow>) =>
    update(rows.map((row, i) => (i === index ? { ...row, ...patchRow } : row)));
  return (
    <FieldGroup className="gap-1.5">
      <FieldLabel className="text-[11px]">Args</FieldLabel>
      <FieldDescription className="text-[10px] leading-snug">
        {fieldHelp(HELP, 'args')}
      </FieldDescription>
      {rows.map((row, index) => (
        <div key={index} className="flex flex-col gap-1 rounded-md border border-border/60 p-1.5">
          <div className="flex items-center gap-1">
            <GraphInput
              aria-label={`Arg ${index + 1} key`}
              className="font-mono text-[11px]"
              value={row.key}
              placeholder="key"
              onChange={(event) => patch(index, { key: event.target.value })}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-7 shrink-0"
              aria-label={`Remove arg ${row.key}`}
              onClick={() => update(rows.filter((_, i) => i !== index))}
            >
              <XIcon className="size-3.5" />
            </Button>
          </div>
          <ExprField
            id={`graph-tool-arg-${index}`}
            label="Value"
            value={row.value}
            suggestions={ctx.suggestions(HELP, 'args')}
            onChange={(value) => patch(index, { value })}
          />
        </div>
      ))}
      <IssueList issues={fieldIssues('args')} />
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="h-6 w-fit"
        onClick={() => update([...rows, { key: '', value: '' }])}
      >
        <PlusIcon /> Add argument
      </Button>
    </FieldGroup>
  );
}
