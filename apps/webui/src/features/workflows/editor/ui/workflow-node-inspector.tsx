import type { WorkflowNode, WorkflowRetry, WorkflowSpec } from '@harnesys/contracts';
import { Trash2Icon, XIcon } from 'lucide-react';
import type { WorkflowNodeIssue } from '@/features/workflows/common';
import { workflowNodeLabel } from '@/features/workflows/common';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import type { WorkflowAgentOption, WorkflowOption } from '../model/workflow-editor-types';
import { AgentFields } from './workflow-agent-fields';
import {
  BranchFields,
  ForeachFields,
  LoopFields,
  ParallelFields,
  SubflowFields,
} from './workflow-control-fields';
import { DecisionFields } from './workflow-decision-fields';
import {
  NumberInspectorField,
  SelectInspectorField,
  TextInspectorField,
} from './workflow-inspector-fields';
import { WorkflowNodeAppearanceLabel } from './workflow-node-appearance-label';
import {
  EndFields,
  FailFields,
  IssueOpFields,
  NoteFields,
  NotifyFields,
} from './workflow-output-fields';
import { HumanFields, ScriptFields, TransformFields, WaitFields } from './workflow-step-fields';

type CommonPatch = Partial<
  Pick<WorkflowNode, 'label' | 'phase' | 'timeoutMs' | 'onError' | 'worktreePolicy' | 'retry'>
>;

export interface WorkflowNodeInspectorProps {
  node: WorkflowNode;
  spec: WorkflowSpec;
  variables: readonly string[];
  agents: readonly WorkflowAgentOption[];
  workflowOptions: readonly WorkflowOption[];
  issues: readonly WorkflowNodeIssue[];
  orgId?: string;
  onChange: (node: WorkflowNode) => void;
  onDelete: () => void;
  onClose?: () => void;
}

function updateCommon(node: WorkflowNode, patch: CommonPatch): WorkflowNode {
  return { ...node, ...patch } as WorkflowNode;
}

function updateRetry(node: WorkflowNode, patch: Partial<WorkflowRetry>): WorkflowRetry {
  const current: WorkflowRetry = node.retry ?? {
    maxAttempts: 1,
    backoffMs: 0,
    backoffMultiplier: 1,
  };
  return { ...current, ...patch };
}

export function WorkflowNodeInspector({
  node,
  spec,
  variables,
  agents,
  workflowOptions,
  issues,
  orgId,
  onChange,
  onDelete,
  onClose,
}: WorkflowNodeInspectorProps) {
  const retry = node.retry ?? { maxAttempts: 1, backoffMs: 0, backoffMultiplier: 1 };
  const phaseItems = [
    { value: '', label: 'No phase' },
    ...spec.phases.map((phase) => ({ value: phase.id, label: phase.title })),
  ];
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-node-inspector">
      <div className="flex shrink-0 items-center gap-1.5 border-border border-b px-2.5 py-1.5">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-xs">{workflowNodeLabel(node)}</p>
          <p className="font-mono text-[10px] text-muted-foreground">
            {node.id} · <WorkflowNodeAppearanceLabel type={node.type} />
          </p>
        </div>
        {onClose === undefined ? null : (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Close inspector"
            onClick={onClose}
          >
            <XIcon />
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Delete node"
          className="text-muted-foreground hover:text-destructive"
          onClick={onDelete}
          data-testid="workflow-node-delete"
        >
          <Trash2Icon />
        </Button>
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2"
        data-testid="workflow-node-inspector-scroll"
      >
        <div className="flex flex-col gap-2.5">
          {issues.length > 0 ? (
            <div className="flex flex-col gap-0.5 rounded-md bg-destructive/10 px-2 py-1.5 text-[10px] text-destructive">
              {issues.map((issue, index) => (
                <span key={`${index}-${issue.message}`} className="break-words">
                  {issue.message}
                </span>
              ))}
            </div>
          ) : null}
          <TextInspectorField
            id="wf-node-label"
            label="Label"
            value={node.label ?? ''}
            placeholder={node.id}
            onChange={(value) =>
              onChange({ ...node, label: value.length === 0 ? undefined : value })
            }
          />
          <SelectInspectorField
            id="wf-node-phase"
            label="Phase"
            value={node.phase ?? ''}
            items={phaseItems}
            onChange={(value) =>
              onChange({ ...node, phase: value.length === 0 ? undefined : value })
            }
          />
          <div className="grid grid-cols-2 gap-2">
            <NumberInspectorField
              id="wf-node-timeout"
              label="Timeout (ms)"
              value={node.timeoutMs}
              min={1}
              step={1000}
              onChange={(value) => onChange({ ...node, timeoutMs: value })}
            />
            <NumberInspectorField
              id="wf-node-retry-attempts"
              label="Retry attempts"
              value={retry.maxAttempts}
              min={1}
              max={20}
              onChange={(value) =>
                onChange({ ...node, retry: updateRetry(node, { maxAttempts: value ?? 1 }) })
              }
            />
            <NumberInspectorField
              id="wf-node-retry-backoff"
              label="Backoff (ms)"
              value={retry.backoffMs}
              min={0}
              step={500}
              onChange={(value) =>
                onChange({ ...node, retry: updateRetry(node, { backoffMs: value ?? 0 }) })
              }
            />
            <NumberInspectorField
              id="wf-node-retry-multiplier"
              label="Backoff multiplier"
              value={retry.backoffMultiplier}
              min={1}
              max={10}
              step={0.5}
              onChange={(value) =>
                onChange({
                  ...node,
                  retry: updateRetry(node, { backoffMultiplier: value ?? 1 }),
                })
              }
            />
          </div>
          <SelectInspectorField
            id="wf-node-on-error"
            label="On error"
            value={node.onError ?? ''}
            items={[
              { value: '', label: 'Default' },
              { value: 'fail', label: 'Fail run' },
              { value: 'error-edge', label: 'Follow error edge' },
            ]}
            onChange={(value) =>
              onChange({
                ...node,
                onError: value === 'fail' || value === 'error-edge' ? value : undefined,
              })
            }
          />
          <SelectInspectorField
            id="wf-node-worktree-policy"
            label="Worktree policy"
            value={node.worktreePolicy ?? ''}
            items={[
              { value: '', label: 'Default (keep)' },
              { value: 'keep', label: 'Keep' },
              { value: 'cleanup-on-success', label: 'Cleanup on success' },
            ]}
            onChange={(value) =>
              onChange({
                ...node,
                worktreePolicy:
                  value === 'keep' || value === 'cleanup-on-success' ? value : undefined,
              })
            }
          />
          <div className={cn('flex flex-col gap-2.5 border-border/60 border-t pt-2.5')}>
            <TypeFields
              node={node}
              variables={variables}
              agents={agents}
              workflowOptions={workflowOptions}
              {...(orgId === undefined ? {} : { orgId })}
              onChange={onChange}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function TypeFields({
  node,
  variables,
  agents,
  workflowOptions,
  orgId,
  onChange,
}: {
  node: WorkflowNode;
  variables: readonly string[];
  agents: readonly WorkflowAgentOption[];
  workflowOptions: readonly WorkflowOption[];
  orgId?: string;
  onChange: (node: WorkflowNode) => void;
}) {
  switch (node.type) {
    case 'start':
      return (
        <p className="text-[11px] text-muted-foreground">
          Execution starts here. Connect the `out` handle to the first step.
        </p>
      );
    case 'end':
      return <EndFields node={node} onChange={onChange} />;
    case 'agent':
      return <AgentFields node={node} variables={variables} agents={agents} onChange={onChange} />;
    case 'decision':
      return (
        <DecisionFields
          node={node}
          {...(orgId === undefined ? {} : { orgId })}
          onChange={onChange}
        />
      );
    case 'script':
      return <ScriptFields node={node} onChange={onChange} />;
    case 'transform':
      return <TransformFields node={node} variables={variables} onChange={onChange} />;
    case 'branch':
      return <BranchFields node={node} variables={variables} onChange={onChange} />;
    case 'parallel':
      return <ParallelFields node={node} onChange={onChange} />;
    case 'foreach':
      return <ForeachFields node={node} variables={variables} onChange={onChange} />;
    case 'loop':
      return <LoopFields node={node} variables={variables} onChange={onChange} />;
    case 'subflow':
      return <SubflowFields node={node} workflowOptions={workflowOptions} onChange={onChange} />;
    case 'human':
      return <HumanFields node={node} variables={variables} onChange={onChange} />;
    case 'wait':
      return <WaitFields node={node} variables={variables} onChange={onChange} />;
    case 'issueOp':
      return <IssueOpFields node={node} onChange={onChange} />;
    case 'notify':
      return <NotifyFields node={node} onChange={onChange} />;
    case 'note':
      return <NoteFields node={node} onChange={onChange} />;
    case 'fail':
      return <FailFields node={node} onChange={onChange} />;
  }
}

export { updateCommon };
