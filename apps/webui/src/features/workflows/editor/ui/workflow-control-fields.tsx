import type {
  BranchNode,
  SubflowNode,
  WorkflowForeachNode,
  WorkflowLoopNode,
  WorkflowParallelNode,
} from '@harnesys/contracts';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useId } from 'react';
import { Button } from '@/shared/ui/button';
import { emptyWorkflowSubgraph } from '../model/workflow-catalog';
import type { WorkflowOption } from '../model/workflow-editor-types';
import { JsonInspectorField } from './workflow-inspector-data-fields';
import {
  ExpressionInspectorField,
  NumberInspectorField,
  SelectInspectorField,
  SwitchInspectorField,
  TextInspectorField,
} from './workflow-inspector-fields';
import { WorkspaceInspectorField } from './workflow-workspace-field';

const ERROR_MODE_ITEMS = [
  { value: 'fail-fast', label: 'Fail fast' },
  { value: 'collect-null', label: 'Collect nulls' },
  { value: 'collect-errors', label: 'Collect errors' },
] as const;

function nextBranchId(existing: readonly string[]): string {
  const taken = new Set(existing);
  let index = existing.length + 1;
  while (taken.has(`branch-${index}`)) {
    index += 1;
  }
  return `branch-${index}`;
}

export function BranchFields({
  node,
  variables,
  onChange,
}: {
  node: BranchNode;
  variables: readonly string[];
  onChange: (node: BranchNode) => void;
}) {
  const idPrefix = useId();
  return (
    <div className="flex flex-col gap-2.5">
      {node.cases.map((entry, index) => (
        <div key={entry.id} className="flex flex-col gap-1.5 rounded-md border p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-muted-foreground">case {index + 1}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove case ${entry.id}`}
              disabled={node.cases.length <= 1}
              onClick={() =>
                onChange({ ...node, cases: node.cases.filter((item) => item.id !== entry.id) })
              }
            >
              <Trash2Icon />
            </Button>
          </div>
          <TextInspectorField
            id={`${idPrefix}-case-id-${index}`}
            label="Id"
            value={entry.id}
            mono
            onChange={(value) =>
              onChange({
                ...node,
                cases: node.cases.map((item) =>
                  item.id === entry.id ? { ...item, id: value } : item,
                ),
              })
            }
          />
          <TextInspectorField
            id={`${idPrefix}-case-label-${index}`}
            label="Label"
            value={entry.label ?? ''}
            onChange={(value) =>
              onChange({
                ...node,
                cases: node.cases.map((item) =>
                  item.id === entry.id
                    ? {
                        ...item,
                        ...(value.trim().length === 0 ? { label: undefined } : { label: value }),
                      }
                    : item,
                ),
              })
            }
          />
          <ExpressionInspectorField
            id={`${idPrefix}-case-when-${index}`}
            label="When"
            value={entry.when}
            variables={variables}
            onChange={(value) =>
              onChange({
                ...node,
                cases: node.cases.map((item) =>
                  item.id === entry.id ? { ...item, when: value } : item,
                ),
              })
            }
          />
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="xs"
        className="w-fit"
        onClick={() => {
          const suffix = node.cases.length + 1;
          let id = `case-${suffix}`;
          const taken = new Set(node.cases.map((entry) => entry.id));
          while (taken.has(id)) {
            id = `${id}-x`;
          }
          onChange({ ...node, cases: [...node.cases, { id, when: 'true' }] });
        }}
      >
        <PlusIcon /> Add case
      </Button>
      <TextInspectorField
        id={`${idPrefix}-default-label`}
        label="Default label"
        value={node.default?.label ?? ''}
        onChange={(value) =>
          onChange({
            ...node,
            default: value.trim().length === 0 ? undefined : { label: value },
          })
        }
      />
    </div>
  );
}

export function ParallelFields({
  node,
  onChange,
}: {
  node: WorkflowParallelNode;
  onChange: (node: WorkflowParallelNode) => void;
}) {
  const idPrefix = useId();
  return (
    <div className="flex flex-col gap-2.5">
      {node.branches.map((branch, index) => (
        <div key={branch.id} className="flex items-end gap-1.5">
          <div className="min-w-0 flex-1">
            <TextInspectorField
              id={`${idPrefix}-branch-${index}`}
              label={`Branch ${index + 1} id`}
              value={branch.id}
              mono
              onChange={(value) =>
                onChange({
                  ...node,
                  branches: node.branches.map((item) =>
                    item.id === branch.id ? { ...item, id: value } : item,
                  ),
                })
              }
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="mb-1"
            aria-label={`Remove branch ${branch.id}`}
            disabled={node.branches.length <= 1}
            onClick={() =>
              onChange({
                ...node,
                branches: node.branches.filter((item) => item.id !== branch.id),
              })
            }
          >
            <Trash2Icon />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="xs"
        className="w-fit"
        onClick={() => {
          const id = nextBranchId(node.branches.map((branch) => branch.id));
          onChange({
            ...node,
            branches: [...node.branches, { id, graph: emptyWorkflowSubgraph() }],
          });
        }}
      >
        <PlusIcon /> Add branch
      </Button>
      <SelectInspectorField
        id={`${idPrefix}-error-mode`}
        label="Error mode"
        value={node.errorMode}
        items={[...ERROR_MODE_ITEMS]}
        onChange={(value) =>
          onChange({ ...node, errorMode: value as 'fail-fast' | 'collect-null' | 'collect-errors' })
        }
      />
      <p className="text-[10px] text-muted-foreground">
        Open a branch from the canvas to edit its graph.
      </p>
    </div>
  );
}

export function ForeachFields({
  node,
  variables,
  onChange,
}: {
  node: WorkflowForeachNode;
  variables: readonly string[];
  onChange: (node: WorkflowForeachNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <ExpressionInspectorField
        id="wf-node-foreach-items"
        label="Items expression"
        value={node.items}
        variables={variables}
        onChange={(value) => onChange({ ...node, items: value })}
      />
      <TextInspectorField
        id="wf-node-foreach-item-key"
        label="Item key"
        value={node.itemKey ?? ''}
        mono
        placeholder="optional stable key expression"
        onChange={(value) => onChange({ ...node, itemKey: value.length === 0 ? undefined : value })}
      />
      <TextInspectorField
        id="wf-node-foreach-concurrency"
        label="Concurrency"
        value={node.concurrency === undefined ? '' : String(node.concurrency)}
        placeholder="number or expression"
        onChange={(value) => {
          const trimmed = value.trim();
          if (trimmed.length === 0) {
            onChange({ ...node, concurrency: undefined });
            return;
          }
          const numeric = Number(trimmed);
          onChange({
            ...node,
            concurrency: Number.isInteger(numeric) && String(numeric) === trimmed ? numeric : value,
          });
        }}
      />
      <NumberInspectorField
        id="wf-node-foreach-max-items"
        label="Max items"
        value={node.maxItems}
        min={1}
        onChange={(value) => onChange({ ...node, maxItems: Math.max(1, value ?? node.maxItems) })}
      />
      <SelectInspectorField
        id="wf-node-foreach-error-mode"
        label="Error mode"
        value={node.errorMode}
        items={[...ERROR_MODE_ITEMS]}
        onChange={(value) =>
          onChange({ ...node, errorMode: value as 'fail-fast' | 'collect-null' | 'collect-errors' })
        }
      />
      <SwitchInspectorField
        label="Streaming items"
        checked={node.streaming}
        onCheckedChange={(checked) => onChange({ ...node, streaming: checked })}
      />
      <WorkspaceInspectorField
        value={node.workspace}
        onChange={(value) => onChange({ ...node, workspace: value })}
      />
      <p className="text-[10px] text-muted-foreground">
        Open the body from the canvas to edit steps inside the loop.
      </p>
    </div>
  );
}

export function LoopFields({
  node,
  variables,
  onChange,
}: {
  node: WorkflowLoopNode;
  variables: readonly string[];
  onChange: (node: WorkflowLoopNode) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <ExpressionInspectorField
        id="wf-node-loop-until"
        label="Until"
        value={node.until ?? ''}
        variables={variables}
        placeholder="stop when true"
        onChange={(value) => onChange({ ...node, until: value.length === 0 ? undefined : value })}
      />
      <ExpressionInspectorField
        id="wf-node-loop-while"
        label="While"
        value={node.while ?? ''}
        variables={variables}
        placeholder="continue while true"
        onChange={(value) => onChange({ ...node, while: value.length === 0 ? undefined : value })}
      />
      <NumberInspectorField
        id="wf-node-loop-max-iterations"
        label="Max iterations"
        value={node.maxIterations}
        min={1}
        max={1000}
        onChange={(value) => onChange({ ...node, maxIterations: Math.max(1, value ?? 1) })}
      />
      <SelectInspectorField
        id="wf-node-loop-error-mode"
        label="Error mode"
        value={node.errorMode}
        items={[...ERROR_MODE_ITEMS]}
        onChange={(value) =>
          onChange({ ...node, errorMode: value as 'fail-fast' | 'collect-null' | 'collect-errors' })
        }
      />
      <p className="text-[10px] text-muted-foreground">
        Open the body from the canvas to edit steps inside the loop.
      </p>
    </div>
  );
}

export function SubflowFields({
  node,
  workflowOptions,
  onChange,
}: {
  node: SubflowNode;
  workflowOptions: readonly WorkflowOption[];
  onChange: (node: SubflowNode) => void;
}) {
  const items = workflowOptions.some((option) => option.id === node.workflowId)
    ? workflowOptions.map((option) => ({ value: option.id, label: option.name }))
    : [
        ...workflowOptions.map((option) => ({ value: option.id, label: option.name })),
        { value: node.workflowId, label: `Unknown workflow ${node.workflowId.slice(0, 8)}…` },
      ];
  return (
    <div className="flex flex-col gap-2.5">
      <SelectInspectorField
        id="wf-node-subflow-workflow"
        label="Workflow"
        value={node.workflowId}
        items={items}
        onChange={(value) => onChange({ ...node, workflowId: value })}
      />
      <TextInspectorField
        id="wf-node-subflow-version"
        label="Version id"
        value={node.versionId ?? ''}
        mono
        placeholder="latest published when empty"
        onChange={(value) =>
          onChange({ ...node, versionId: value.length === 0 ? undefined : value })
        }
      />
      <JsonInspectorField
        id="wf-node-subflow-inputs"
        label="Inputs"
        value={node.inputs}
        onChange={(value) => onChange({ ...node, inputs: value as Record<string, unknown> })}
      />
    </div>
  );
}
