import type { WorkflowNode, WorkflowRetry, WorkflowSpec } from '@harnesys/contracts';
import {
  NumberInspectorField,
  SelectInspectorField,
  TextInspectorField,
} from './workflow-inspector-fields';

type CommonPatch = Partial<
  Pick<WorkflowNode, 'label' | 'phase' | 'timeoutMs' | 'onError' | 'worktreePolicy' | 'retry'>
>;

export function updateCommon(node: WorkflowNode, patch: CommonPatch): WorkflowNode {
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

export function NodeLabelField({
  node,
  onChange,
}: {
  node: WorkflowNode;
  onChange: (node: WorkflowNode) => void;
}) {
  return (
    <TextInspectorField
      id="wf-node-label"
      label="Label"
      value={node.label ?? ''}
      placeholder={node.id}
      onChange={(value) => onChange({ ...node, label: value.length === 0 ? undefined : value })}
    />
  );
}

export function NodePhaseField({
  node,
  spec,
  onChange,
}: {
  node: WorkflowNode;
  spec: WorkflowSpec;
  onChange: (node: WorkflowNode) => void;
}) {
  const phaseItems = [
    { value: '', label: 'No phase' },
    ...spec.phases.map((phase) => ({ value: phase.id, label: phase.title })),
  ];
  return (
    <SelectInspectorField
      id="wf-node-phase"
      label="Phase"
      value={node.phase ?? ''}
      items={phaseItems}
      onChange={(value) => onChange({ ...node, phase: value.length === 0 ? undefined : value })}
    />
  );
}

export function NodeRetryFields({
  node,
  onChange,
}: {
  node: WorkflowNode;
  onChange: (node: WorkflowNode) => void;
}) {
  const retry = node.retry ?? { maxAttempts: 1, backoffMs: 0, backoffMultiplier: 1 };
  return (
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
  );
}

export function NodeOnErrorField({
  node,
  onChange,
}: {
  node: WorkflowNode;
  onChange: (node: WorkflowNode) => void;
}) {
  return (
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
  );
}

export function NodeWorktreePolicyField({
  node,
  onChange,
}: {
  node: WorkflowNode;
  onChange: (node: WorkflowNode) => void;
}) {
  return (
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
          worktreePolicy: value === 'keep' || value === 'cleanup-on-success' ? value : undefined,
        })
      }
    />
  );
}
